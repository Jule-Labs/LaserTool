package grbl

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

// All targets are reviewed machine positions in mm. Never accept G-code.
type motionRequest struct {
	Mode     string      `json:"mode"`
	Start    []float64   `json:"start"`
	Points   [][]float64 `json:"points"`
	Feed     int         `json:"feed"`
	Isolated bool        `json:"isolated"`
}

func withinBed(p []float64) bool {
	return len(p) == 2 && p[0] >= 0 && p[0] <= 400 && p[1] >= 0 && p[1] <= 415
}
func distanceXY(a, b []float64) float64 { return math.Hypot(a[0]-b[0], a[1]-b[1]) }
func (m motionRequest) validate() error {
	if !m.Isolated || !withinBed(m.Start) || m.Feed < 60 || m.Feed > 3000 {
		return errors.New("check isolation, starting position and speed (60–3000 mm/min)")
	}
	switch m.Mode {
	case "home":
		if len(m.Points) != 0 {
			return errors.New("unexpected home path")
		}
		return nil
	case "step", "hold", "goto":
		if len(m.Points) != 1 {
			return errors.New("expected one target")
		}
	case "frame", "trace", "dry", "buffered", "stream":
	default:
		return errors.New("unknown motion type")
	}
	if len(m.Points) < 1 || len(m.Points) > 50000 {
		return errors.New("expected 1–50000 targets")
	}
	last := m.Start
	length := 0.0
	for _, p := range m.Points {
		if !withinBed(p) {
			return errors.New("outside 400 × 415 mm travel")
		}
		d := distanceXY(last, p)
		if m.Mode == "hold" && d > float64(m.Feed)/300+0.001 {
			return errors.New("hold increment too long")
		}
		if m.Mode == "step" && d > 100.001 {
			return errors.New("step exceeds 100 mm")
		}
		length += d
		last = p
	}
	if length > 100000 {
		return errors.New("route exceeds 100 m")
	}
	return nil
}
func decodeMotion(line string) (motionRequest, error) {
	var m motionRequest
	dec := json.NewDecoder(strings.NewReader(line))
	dec.DisallowUnknownFields()
	if !json.Valid([]byte(line)) || dec.Decode(&m) != nil {
		return m, errors.New("invalid motion request")
	}
	return m, m.validate()
}

func (s *usbSession) motion(m motionRequest) error {
	if err := m.validate(); err != nil {
		return err
	}
	initial, err := s.status()
	if err != nil {
		return err
	}
	if !s.eligible(initial) || distanceXY(initial.Position[:2], m.Start) > 0.001 {
		return errors.New("head moved since review. Inspect again")
	}
	ok, err := s.inspect()
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("Falcon checks failed")
	}
	before, err := s.status()
	if err != nil {
		return err
	}
	if !s.eligible(before) || before.Position != initial.Position {
		return errors.New("machine state changed")
	}
	if m.Mode == "stream" {
		return s.stream(m, before)
	}
	if m.Mode == "buffered" {
		return s.buffered(m, before)
	}
	if m.Mode == "home" {
		if !s.homingEnabled {
			return errors.New("controller homing is disabled")
		}
		fmt.Fprintln(s.output, "NOTE Homing. Use the physical stop if needed. Disconnect cannot stop homing.")
		if _, err = s.exchange("$H\n"); err != nil {
			return err
		}
		after, err := s.status()
		if err != nil {
			return err
		}
		if !stationary(after) || !withinBed(after.Position[:2]) || after.Position[0] > 2 || after.Position[1] > 2 {
			return errors.New("unexpected home position. Check reference")
		}
		fmt.Fprintln(s.output, "NOTE Homed. Inspect again before jogging.")
		return nil
	}
	for i, p := range m.Points {
		if i > 0 {
			fresh, err := s.status()
			if err != nil {
				return err
			}
			if !s.eligible(fresh) || fresh.Position != before.Position {
				return errors.New("state changed between segments")
			}
			before = fresh
		}
		before, err = s.moveXY(before, p, m.Feed)
		if err != nil {
			return err
		}
		fmt.Fprintln(s.output, "PROGRESS", i+1, len(m.Points))
	}
	fmt.Fprintln(s.output, "NOTE Motion complete. Target position and Idle confirmed.")
	return nil
}

func (s *usbSession) moveXY(before Event, p []float64, feed int) (Event, error) {
	command := "$J=G91 G21"
	d := distanceXY(before.Position[:2], p)
	if d < 0.006 {
		return before, nil
	}
	for i, axis := range []string{"X", "Y"} {
		delta := math.Round((p[i]-before.Position[i])*1000) / 1000
		if delta != 0 {
			command += " " + axis + strconv.FormatFloat(delta, 'f', -1, 64)
		}
	}
	s.moving = true
	if _, err := s.exchange(command + " F" + strconv.Itoa(feed) + "\n"); err != nil {
		return Event{}, err
	}
	deadline := time.Now().Add(4*time.Second + time.Duration(d*60/float64(feed)*float64(time.Second)))
	for time.Now().Before(deadline) {
		select {
		case <-s.cancel:
			return Event{}, errors.New("jog cancelled")
		case <-time.After(100 * time.Millisecond):
		}
		after, err := s.status()
		if err != nil {
			return Event{}, err
		}
		if !s.accessoryOK() || !after.HasPosition || !strings.Contains(after.Raw, "|MPos:") || strings.Contains(after.Raw, "|WPos:") || !withinBed(after.Position[:2]) || after.Position[2] != before.Position[2] || strings.Count(after.Raw, "|FS:") != 1 || !zeroPower.MatchString(after.Raw) {
			return Event{}, errors.New("unexpected power, accessory or position report")
		}
		if after.State == "Jog" {
			continue
		}
		if !stationary(after) || distanceXY(after.Position[:2], p) > 0.03 {
			return Event{}, errors.New("unexpected final position or state")
		}
		s.moving = false
		return after, nil
	}
	return Event{}, errors.New("jog timeout")
}
