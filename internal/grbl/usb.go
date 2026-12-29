package grbl

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
	"sync/atomic"
	"time"
)

// USB accepts a closed command vocabulary. The lab and job stream never own this port.
type usbSession struct {
	powerProfile, resumed, restoreModes            bool
	drain                                          func() error
	checkpoint                                     func(int) error
	port                                           io.ReadWriter
	parser                                         Parser
	output                                         io.Writer
	cancel                                         <-chan struct{}
	moving, homingEnabled                          bool
	accessoryKnown, spindle, loneS, confirmedBuild bool
}

func (s *usbSession) send(command string) error {
	select {
	case <-s.cancel:
		return errors.New("session stopped")
	default:
	}
	n, err := io.WriteString(s.port, command)
	if err != nil {
		return err
	}
	if n != len(command) {
		return io.ErrShortWrite
	}
	return nil
}

func (s *usbSession) exchange(command string) ([]Event, error) {
	if command != "" {
		if err := s.send(command); err != nil {
			return nil, err
		}
	}
	var events []Event
	var data [1024]byte
	deadline := time.Now().Add(2 * time.Second)
	if command == "$H\n" {
		deadline = time.Now().Add(90 * time.Second)
	}
	for time.Now().Before(deadline) {
		select {
		case <-s.cancel:
			return nil, errors.New("session stopped")
		default:
		}
		n, err := s.port.Read(data[:])
		if err != nil {
			return nil, err
		}
		if n == 0 {
			time.Sleep(time.Millisecond)
			continue
		}
		batch, err := s.parser.Feed(data[:n])
		if err != nil {
			return nil, err
		}
		done := false
		for _, e := range batch {
			fmt.Fprintln(s.output, "RX", e.Raw)
			if command == "" {
				continue
			}
			if done || e.Kind == "alarm" || e.Kind == "error" || e.Kind == "startup" || strings.Contains(e.Raw, "system start-up") {
				return nil, fmt.Errorf("unexpected response: %s", e.Raw)
			}
			if e.Kind == "ack" || e.Kind == "status" {
				if (command == "?") != (e.Kind == "status") {
					return nil, errors.New("response out of sequence")
				}
				done = true
			}
			events = append(events, e)
			if len(events) > 256 {
				return nil, errors.New("excess controller data")
			}
		}
		if done {
			if len(s.parser.buffer) != 0 || (command == "?" && len(events) != 1) {
				return nil, errors.New("unexpected partial or additional reply")
			}
			return events, nil
		}
	}
	if command == "" {
		return nil, nil
	}
	return nil, errors.New("controller timeout")
}

func (s *usbSession) status() (Event, error) {
	lines, err := s.exchange("?")
	if err != nil {
		return Event{}, err
	}
	e := lines[len(lines)-1]
	s.observeAccessories(e)
	return e, nil
}

// A missing A field between override refreshes says nothing about spindle state.
const falcon305 = "[software versions: CV50-MASTER-Release V3.0.5 20231129-1110]"

var overrideReport = regexp.MustCompile(`^Ov:[0-9]+,[0-9]+,[0-9]+$`)

func (s *usbSession) observeAccessories(e Event) {
	refresh, active, onlyS := false, false, false
	count := 0
	for _, f := range strings.Split(strings.TrimSuffix(e.Raw, ">"), "|") {
		if overrideReport.MatchString(f) {
			refresh = true
		}
		if strings.HasPrefix(f, "A:") {
			count++
			active = active || strings.ContainsAny(f[2:], "SC")
			onlyS = f == "A:S"
		}
	}
	if refresh || active {
		s.accessoryKnown = refresh
		s.spindle = active
		s.loneS = refresh && count == 1 && onlyS
	}
}

// Only the observed build and exact accessory field qualify. Missing reports
// retain the last observation. Never extend the exception to A:C or mixed flags.
func (s *usbSession) accessoryOK() bool {
	return s.accessoryKnown && (!s.spindle || (s.loneS && s.confirmedBuild))
}

func modalOff(line string) bool {
	off, zero := false, false
	for _, word := range strings.Fields(strings.TrimSuffix(strings.TrimPrefix(line, "[GC:"), "]")) {
		if strings.HasPrefix(word, "S") {
			if zero || (word != "S0" && word != "S0.000") {
				return false
			}
			zero = true
		}
		switch word {
		case "M3", "M4", "M03", "M04":
			return false
		case "M5":
			if off {
				return false
			}
			off = true
		}
	}
	return off && zero
}

func (s *usbSession) eligible(e Event) bool {
	if !stationary(e) {
		fmt.Fprintln(s.output, "NOTE Jog locked. Requires Idle, machine coordinates and zero feed and power.")
		return false
	}
	if !s.accessoryKnown {
		fmt.Fprintln(s.output, "NOTE Jog locked. Waiting for an Ov report. Checks resume automatically.")
		return false
	}
	if !s.accessoryOK() {
		fmt.Fprintln(s.output, "NOTE Jog locked. Controller accessory report indicates spindle enabled, even if power reads zero.")
		return false
	}
	return true
}

var zeroPower = regexp.MustCompile(`[|]FS:[0-9]+,0[|>]`)

func stationary(e Event) bool {
	return e.State == "Idle" && e.HasPosition && strings.Count(e.Raw, "|MPos:") == 1 && !strings.Contains(e.Raw, "|WPos:") && strings.Contains(strings.TrimSuffix(e.Raw, ">")+"|", "|FS:0,0|") && strings.Count(e.Raw, "|FS:") == 1
}
func (s *usbSession) inspect() (bool, error) {
	s.confirmedBuild = false
	exact := false
	identities, modal := 0, 0
	flags := map[string]bool{}
	seen := map[string]bool{}
	clean := true
	s.powerProfile = false
	for _, q := range []string{"$I\n", "$$\n", "$G\n"} {
		lines, err := s.exchange(q)
		if err != nil {
			return false, err
		}
		for _, e := range lines {
			if q == "$$\n" && strings.HasPrefix(e.Raw, "$") {
				key, _, _ := strings.Cut(e.Raw, "=")
				if seen[key] {
					clean = false
				}
				seen[key] = true
				flags[e.Raw] = true
			}
			if q == "$I\n" && strings.HasPrefix(e.Raw, "[software versions: CV50-MASTER-") {
				identities++
				exact = e.Raw == falcon305
				flags["falcon"] = true
			}
			if q == "$G\n" && strings.HasPrefix(e.Raw, "[GC:") {
				modal++
				flags["off"] = modalOff(e.Raw)
				flags["coolantOff"] = strings.Contains(e.Raw, " M9 ")
			}
		}
	}
	if identities != 1 || modal != 1 {
		fmt.Fprintln(s.output, "NOTE Jog locked. Missing or conflicting firmware or modal report.")
		return false, nil
	}
	for _, key := range []string{"falcon", "off", "$13=0", "$32=1", "$130=400.000", "$131=415.000"} {
		if !flags[key] {
			fmt.Fprintln(s.output, "NOTE Jog locked. Missing Falcon check", key)
			return false, nil
		}
	}
	s.homingEnabled = flags["$22=1"]
	s.powerProfile = clean && flags["coolantOff"] && flags["$21=1"] && (flags["$30=1000.000"] || flags["$30=1000"]) && (flags["$31=0.000"] || flags["$31=0"])
	s.confirmedBuild = exact
	return true, nil
}

func RunUSB(port io.ReadWriter, input io.Reader, output io.Writer) error {
	actions := make(chan string, 1)
	var accepting atomic.Bool
	stop := make(chan struct{})
	finished := make(chan struct{})
	defer close(finished)
	go func() {
		defer close(stop)
		scanner := bufio.NewScanner(input)
		scanner.Buffer(make([]byte, 4096), 3<<20)
		for scanner.Scan() {
			if scanner.Text() == "stop" || !accepting.CompareAndSwap(true, false) {
				return
			}
			select {
			case actions <- scanner.Text():
			case <-finished:
				return
			default:
				return
			}
		}
	}()
	s := usbSession{port: port, output: output, cancel: stop}
	s.checkpoint = func(index int) error {
		wait := func(kind string, limit time.Duration) (string, error) {
			accepting.Store(true)
			fmt.Fprintln(output, kind, index)
			select {
			case <-stop:
				return "", errors.New("buffered run stopped")
			case <-time.After(limit):
				return "", errors.New("checkpoint expired. Review again")
			case action := <-actions:
				return action, nil
			}
		}
		s.resumed = false
		action, err := wait("CHECKPOINT", 3*time.Second)
		if err != nil {
			return err
		}
		if action == fmt.Sprint("next ", index) {
			return nil
		}
		if action != fmt.Sprint("pause ", index) {
			return errors.New("unexpected checkpoint reply")
		}
		if s.drain != nil {
			if err := s.drain(); err != nil {
				return err
			}
		}
		action, err = wait("PAUSED", 2*time.Minute)
		if err != nil {
			return err
		}
		if action != fmt.Sprint("resume ", index) {
			return errors.New("unexpected resume")
		}
		s.resumed = true
		s.restoreModes = true
		ok, err := s.inspect()
		if err != nil {
			return err
		}
		if !ok || !s.confirmedBuild || !s.homingEnabled {
			return errors.New("inspection failed after pause")
		}
		return nil
	}
	defer func() {
		if s.moving {
			_, _ = port.Write([]byte{0x85})
		}
	}()
	if _, err := s.exchange(""); err != nil {
		return err
	}
	if _, err := s.status(); err != nil {
		return err
	}
	var job *preparedJob
	seq := 0
	verified, waiting := false, false
	for {
		if verified && s.spindle && s.fixedAccessory() {
			fmt.Fprintln(output, "PROFILE CV50 20231129-1110 · A:S fixed by firmware · No optical feedback")
		} else if verified && s.spindle {
			fmt.Fprintln(output, "PROFILE CV50 V3.0.5 · A:S exception · M5 and S0 confirmed")
		} else {
			fmt.Fprintln(output, "PROFILE")
		}
		accepting.Store(true)
		fmt.Fprintln(output, "READY", verified)
		select {
		case <-stop:
			return nil
		case action := <-actions:
			switch action {
			case "status":
				e, err := s.status()
				if err != nil {
					return err
				}
				if job != nil {
					_, bad := s.checkReport(e, job.z, 0)
					if bad != nil || !stationary(e) || distanceXY(e.Position[:2], job.Start) > 0.001 || time.Now().After(job.expiry) {
						job = nil
						fmt.Fprintln(output, "DISARM State changed or review expired. Review again.")
					}
				}
				if waiting && (!stationary(e) || s.accessoryKnown) {
					waiting = false
					verified = s.eligible(e)
					if verified {
						fmt.Fprintln(output, "NOTE Inspection complete. Confirm clearance before motion.")
					}
				} else if verified {
					verified = s.eligible(e)
				}
			case "inspect":
				job = nil
				e, err := s.status()
				if err != nil {
					return err
				}
				if e.State != "Idle" {
					verified, waiting = false, false
					fmt.Fprintln(output, "NOTE Wait for Idle before inspection.")
					continue
				}
				ok, err := s.inspect()
				if err != nil {
					return err
				}
				waiting = ok && stationary(e) && !s.accessoryKnown
				verified = ok && s.eligible(e)
			default:
				if !verified {
					return errors.New("inspect before jogging")
				}
				previous := job
				job = nil
				if strings.HasPrefix(action, "review ") {
					seq++
					p, err := s.reviewJob(strings.TrimPrefix(action, "review "), seq)
					if err != nil {
						var blocked reviewBlock
						if !errors.As(err, &blocked) {
							return err
						}
						verified = verified && s.confirmedBuild && s.accessoryOK()
						fmt.Fprintln(output, "BLOCKED", blocked.Error())
						continue
					}
					p.expiry = time.Now().Add(60 * time.Second)
					job = p
					if p.Delivery == "contour" {
						fmt.Fprintln(output, "REVIEWED", p.id, p.Power, p.Feed, len(p.groups), "contour")
					} else {
						fmt.Fprintln(output, "REVIEWED", p.id, p.Power, p.Feed, len(p.groups))
					}
					continue
				}
				if previous != nil && action == fmt.Sprint("engrave ", previous.id) {
					if err := s.engrave(previous); err != nil {
						return err
					}
					verified = false
					continue
				}
				m, err := decodeMotion(action)
				if err != nil {
					return err
				}
				if m.Mode == "home" {
					verified = false
				}
				if err := s.motion(m); err != nil {
					return err
				}
			}
		}
	}
}
