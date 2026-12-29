package grbl

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// No arbitrary machine text. Flags describe the move INTO each absolute point.
type engraving struct {
	Start       []float64
	Points      [][]float64
	Travel      []bool
	Feed, Power int
	Delivery    string
}
type burnGroup struct {
	lines       []string
	path        []jogWindow
	end         [2]float64
	completed   int
	mark        bool
	startStroke bool
}
type preparedJob struct {
	engraving
	groups []burnGroup
	expiry time.Time
	id     int
	z      float64
}

func prepareJob(raw string, id int) (*preparedJob, error) {
	var p engraving
	dec := json.NewDecoder(strings.NewReader(raw))
	dec.DisallowUnknownFields()
	if !json.Valid([]byte(raw)) || dec.Decode(&p) != nil || !withinBed(p.Start) || len(p.Points) < 3 || len(p.Points) > 10000 || len(p.Travel) != len(p.Points) || !p.Travel[0] || !p.Travel[len(p.Travel)-1] || p.Feed < 2400 || p.Feed > 6000 || p.Power < 1 || p.Power > 10 {
		return nil, errors.New("invalid line engraving, travel or settings")
	}
	job := &preparedJob{engraving: p, id: id}
	limit, maxLines := 9.99, 12
	switch p.Delivery {
	case "contour":
		// Two overlapping windows. Rounding allowance keeps the combined
		// commanded length below 10 mm even after splitting at 1 micron.
		limit, maxLines = 4.98, 6
	case "":
	default:
		return nil, errors.New("unknown engraving delivery")
	}
	last := p.Start
	total, marked := 0., 0.
	var length float64
	for i, pt := range p.Points {
		if !withinBed(pt) || math.Abs(math.Round(pt[0]*1000)-pt[0]*1000) > 1e-6 || math.Abs(math.Round(pt[1]*1000)-pt[1]*1000) > 1e-6 {
			return nil, errors.New("invalid machine coordinate")
		}
		d := distanceXY(last, pt)
		total += d
		mark := !p.Travel[i]
		if mark {
			if d < 0.025 {
				return nil, errors.New("engraving segment below machine resolution")
			}
			marked += d
		}
		if total > 10000 || marked > 3000 {
			return nil, errors.New("engraving exceeds trial distance limits")
		}
		parts := int(math.Ceil(d / limit))
		for k := 1; k <= parts; k++ {
			var dest [2]float64
			for j := range dest {
				dest[j] = math.Round((last[j]+(pt[j]-last[j])*float64(k)/float64(parts))*1000) / 1000
			}
			n := len(job.groups)
			startStroke := mark && k == 1 && i > 0 && p.Travel[i-1]
			if startStroke || n == 0 || job.groups[n-1].mark != mark || len(job.groups[n-1].lines) >= maxLines || length+d/float64(parts) > limit {
				job.groups = append(job.groups, burnGroup{startStroke: startStroke, mark: mark, completed: i})
				length = 0
			}
			g := &job.groups[len(job.groups)-1]
			length += d / float64(parts)
			mode, feed := "M5 S0", 1800
			if mark {
				mode = fmt.Sprintf("M4 S%d", p.Power*10)
				feed = p.Feed
			}
			g.lines = append(g.lines, fmt.Sprintf("G53 G1 X%.3f Y%.3f F%d %s\n", dest[0], dest[1], feed, mode))
			g.end = dest
			if p.Delivery == "contour" {
				g.path = append(g.path, jogWindow{end: dest})
			}
			if k == parts {
				g.completed = i + 1
			}
		}
		last = pt
	}
	if marked == 0 || distanceXY(last, p.Start) > 1e-8 {
		return nil, errors.New("expected engraving and laser-off return to start")
	}
	job.groups[len(job.groups)-1].completed = len(p.Points)
	return job, nil
}

var feedPower = regexp.MustCompile(`^FS:([0-9]+),([0-9]+)$`)

// CV50-MASTER V3.0.5 20231129-1110 returns constant 1 at 0x42053030
// to the accessory formatter at 0x4200e09d. Only this build with the full
// inspected power profile may report the fixed S alongside default overrides.
func (s *usbSession) fixedAccessory() bool {
	return s.confirmedBuild && s.homingEnabled && s.powerProfile
}

func (s *usbSession) checkReport(e Event, z float64, limit int) (bool, error) {
	if !e.HasPosition || strings.Count(e.Raw, "|MPos:") != 1 || strings.Contains(e.Raw, "|WPos:") || !withinBed(e.Position[:2]) || e.Position[2] != z || strings.Count(e.Raw, "|FS:") != 1 || strings.Count(e.Raw, "|Ov:") > 1 || strings.Count(e.Raw, "|A:") > 1 {
		return false, errors.New("invalid machine state")
	}
	override := false
	for _, f := range strings.Split(strings.TrimSuffix(e.Raw, ">"), "|") {
		switch {
		case strings.HasPrefix(f, "Ov:"):
			if f != "Ov:100,100,100" {
				return false, errors.New("restore 100% overrides before engraving")
			}
			override = true
		case strings.HasPrefix(f, "Pn:"):
			return false, errors.New("controller input active")
		case strings.HasPrefix(f, "A:"):
			if f == "A:S" {
				if !s.fixedAccessory() || strings.Count(e.Raw, "|Ov:") != 1 {
					return false, errors.New("Engraving locked. A:S requires the verified CV50 20231129-1110 engraving profile and default overrides.")
				}
				continue
			}
			if f != "A:" && !(limit > 0 && e.State == "Run" && f == "A:C") {
				return false, fmt.Errorf("engraving locked: unexpected accessory %s", f)
			}
		case strings.HasPrefix(f, "FS:"):
			m := feedPower.FindStringSubmatch(f)
			if m == nil {
				return false, errors.New("malformed feed or power")
			}
			pow, err := strconv.Atoi(m[2])
			if err != nil || pow > limit {
				return false, errors.New("unexpected controller power")
			}
		}
	}
	if e.State != "Run" && !stationary(e) {
		return false, errors.New("expected Run or stopped Idle")
	}
	return override, nil
}

// Only the read-only review may recover from a failed precondition.
// Transport failures and errors during execution still terminate the session.
type reviewBlock struct{ error }

func (s *usbSession) reviewJob(raw string, id int) (*preparedJob, error) {
	p, err := prepareJob(raw, id)
	if err != nil {
		return nil, reviewBlock{err}
	}
	e, err := s.status()
	if err != nil {
		return nil, err
	}
	if !stationary(e) || distanceXY(e.Position[:2], p.Start) > 0.001 {
		return nil, reviewBlock{errors.New("review position changed")}
	}
	p.z = e.Position[2]
	if _, err = s.checkReport(e, p.z, 0); err != nil {
		return nil, reviewBlock{err}
	}
	if err = s.burnReady(p.Start, p.z); err != nil {
		return nil, err
	}
	return p, nil
}

func (s *usbSession) burnReady(pos []float64, z float64) error {
	ok, err := s.inspect()
	if err != nil {
		return err
	}
	if !ok || !s.fixedAccessory() {
		return reviewBlock{errors.New("requires CV50 3.0.5, homing, hard limits, $30=1000, $31=0, $32=1, M5 S0 and M9")}
	}
	for i := 0; i < 35; i++ {
		e, err := s.status()
		if err != nil {
			return err
		}
		fresh, err := s.checkReport(e, z, 0)
		if err != nil {
			return reviewBlock{err}
		}
		if !stationary(e) || distanceXY(e.Position[:2], pos) > 0.001 {
			return reviewBlock{errors.New("machine moved since review")}
		}
		if fresh {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return reviewBlock{errors.New("missing fresh overrides and accessory status")}
}

func (s *usbSession) burnCommand(cmd string) error {
	events, err := s.exchange(cmd)
	if err != nil {
		return err
	}
	if len(events) != 1 || events[0].Kind != "ack" || len(s.parser.buffer) != 0 {
		return errors.New("unexpected engraving reply")
	}
	return nil
}
func (s *usbSession) engrave(p *preparedJob) (err error) {
	if s.checkpoint == nil || p == nil || time.Now().After(p.expiry) {
		return errors.New("engraving review expired")
	}
	if err = s.burnReady(p.Start, p.z); err != nil {
		return err
	}
	if time.Now().After(p.expiry) {
		return errors.New("review expired during inspection")
	}
	if p.Delivery == "contour" {
		return s.contours(p)
	}
	// Ctrl-X is a best effort abort. Never retry a move after uncertain delivery.
	active := false
	defer func() {
		if err != nil && active {
			_, _ = s.port.Write([]byte{0x18})
			err = fmt.Errorf("%w. Reset attempted. Use physical stop, check output and re-home", err)
		}
	}()
	current := p.Start
	for i, g := range p.groups {
		if err = s.checkpoint(i + 1); err != nil {
			return err
		}
		if s.resumed {
			s.resumed = false
			if err = s.burnReady(current, p.z); err != nil {
				return err
			}
		}
		e, eerr := s.status()
		if eerr != nil {
			return eerr
		}
		if _, err = s.checkReport(e, p.z, 0); err != nil {
			return err
		}
		if !stationary(e) || distanceXY(current, e.Position[:2]) > 0.001 {
			return errors.New("unexpected movement before group")
		}
		active = true
		if i == 0 || s.restoreModes {
			s.restoreModes = false
			if err = s.burnCommand("G21 G90 G94 G17 M5 S0\n"); err != nil {
				return err
			}
		}
		for _, line := range g.lines {
			if err = s.burnCommand(line); err != nil {
				return err
			}
		}
		limit := 0
		if g.mark {
			limit = p.Power * 10
		}
		e, err = s.status()
		if err != nil {
			return err
		}
		if _, err = s.checkReport(e, p.z, limit); err != nil {
			return err
		}
		if err = s.burnCommand("M5 S0\n"); err != nil {
			return err
		}
		until := time.Now().Add(2 * time.Second)
		for {
			if time.Now().After(until) {
				return errors.New("output-off timeout")
			}
			e, err = s.status()
			if err != nil {
				return err
			}
			if _, err = s.checkReport(e, p.z, 0); err != nil {
				return err
			}
			if stationary(e) {
				break
			}
			time.Sleep(50 * time.Millisecond)
		}
		if distanceXY(g.end[:], e.Position[:2]) > 0.03 {
			return errors.New("engraving endpoint mismatch")
		}
		current = e.Position[:2]
		active = false
		if i+1 < len(p.groups) {
			fmt.Fprintln(s.output, "PROGRESS", g.completed, len(p.Points))
		}
	}
	if err = s.burnReady(current, p.z); err != nil {
		return err
	}
	fmt.Fprintln(s.output, "PROGRESS", len(p.Points), len(p.Points))
	fmt.Fprintln(s.output, "NOTE Engraving complete. Idle, M5, S0 and return position verified.")
	return nil
}
