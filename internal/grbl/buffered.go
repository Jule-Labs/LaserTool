package grbl

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

// A window contains only absolute machine-coordinate jogs. Bound travel as
// well as bytes: firmware can acknowledge a line before the head reaches it.
const (
	windowBytes         = 120
	windowLines         = 3
	maxBufferedSegments = 60000
)

type jogWindow struct {
	wire         string
	n, completed int
	end          [2]float64
}

func jogWindows(m motionRequest) ([]jogWindow, error) {
	if err := m.validate(); err != nil {
		return nil, err
	}
	if m.Mode != "buffered" && m.Mode != "stream" {
		return nil, errors.New("expected buffered route")
	}
	var windows []jogWindow
	var w jogWindow
	last := m.Start
	count := 0
	// About 1/3 s per command, capped at 4 mm. Leave rounding headroom.
	limit := math.Min(4, float64(m.Feed)/180) - 0.003
	for i, p := range m.Points {
		d := distanceXY(last, p)
		if d == 0 {
			last = p
			continue
		}
		parts := int(math.Ceil(d / limit))
		if count+parts > maxBufferedSegments {
			return nil, errors.New("too many buffered segments. Shorten this route")
		}
		for k := 1; k <= parts; k++ {
			var xy [2]float64
			for j := range xy {
				xy[j] = math.Round(1000*(last[j]+(p[j]-last[j])*float64(k)/float64(parts))) / 1000
			}
			line := fmt.Sprintf("$J=G53 G90 G21 X%.3f Y%.3f F%d\n", xy[0], xy[1], m.Feed)
			if len(line) > 79 || !withinBed(xy[:]) {
				return nil, errors.New("invalid buffered endpoint")
			}
			if (m.Mode == "stream" && w.n > 0) || w.n >= windowLines || len(w.wire)+len(line) > windowBytes {
				windows = append(windows, w)
				w = jogWindow{completed: i}
			}
			w.wire += line
			w.n++
			w.end = xy
			if k == parts {
				w.completed = i + 1
			}
			count++
			// Verify the first standalone endpoint before trying multiple lines.
			if count == 1 {
				windows = append(windows, w)
				w = jogWindow{completed: w.completed}
			}
		}
		last = p
	}
	if w.n > 0 {
		windows = append(windows, w)
	}
	if len(windows) == 0 {
		return nil, errors.New("no motion in route")
	}
	windows[len(windows)-1].completed = len(m.Points)
	return windows, nil
}

// Account for each independent acknowledgement, even if a driver splits
// one line across reads or delivers the whole window in a single read.
func (s *usbSession) acceptWindow(w jogWindow) error {
	s.moving = true
	if err := s.send(w.wire); err != nil {
		return err
	}
	var buf [1024]byte
	deadline := time.Now().Add(2 * time.Second)
	accepted := 0
	for time.Now().Before(deadline) {
		select {
		case <-s.cancel:
			return errors.New("buffered jog cancelled")
		default:
		}
		n, err := s.port.Read(buf[:])
		if err != nil {
			return err
		}
		if n == 0 {
			time.Sleep(5 * time.Millisecond)
			continue
		}
		events, err := s.parser.Feed(buf[:n])
		if err != nil {
			return err
		}
		for _, e := range events {
			if e.Kind != "ack" || accepted >= w.n {
				return fmt.Errorf("unexpected buffered response: %s", e.Raw)
			}
			accepted++
		}
		if accepted == w.n {
			if len(s.parser.buffer) != 0 {
				return errors.New("unexpected partial reply after window")
			}
			return nil
		}
	}
	return fmt.Errorf("buffer timeout after %d of %d acknowledgements", accepted, w.n)
}

func (s *usbSession) finishWindow(w jogWindow, z float64) (Event, error) {
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		select {
		case <-s.cancel:
			return Event{}, errors.New("buffered jog cancelled")
		case <-time.After(100 * time.Millisecond):
		}
		e, err := s.status()
		if err != nil {
			return Event{}, err
		}
		if !s.validJogReport(e, z) {
			return Event{}, errors.New("invalid position, accessory or power during buffered motion")
		}
		if e.State == "Jog" {
			continue
		}
		if !stationary(e) || distanceXY(e.Position[:2], w.end[:]) > 0.03 {
			return Event{}, errors.New("buffered endpoint or state mismatch")
		}
		s.moving = false
		return e, nil
	}
	return Event{}, errors.New("timed out waiting for Idle")
}

func (s *usbSession) buffered(m motionRequest, before Event) error {
	if s.checkpoint == nil {
		return errors.New("buffered motion requires a desktop checkpoint")
	}
	if !s.confirmedBuild || !s.homingEnabled {
		return errors.New("buffered test requires the inspected Falcon 3.0.5 build with homing enabled")
	}
	windows, err := jogWindows(m)
	if err != nil {
		return err
	}
	for i, w := range windows {
		if i > 0 {
			// A hung or closed renderer must never launch the remaining route.
			if err := s.checkpoint(i); err != nil {
				return err
			}
			fresh, err := s.status()
			if err != nil {
				return err
			}
			if !s.eligible(fresh) || fresh.Position != before.Position {
				return errors.New("machine changed at checkpoint")
			}
		}
		if err := s.acceptWindow(w); err != nil {
			return err
		}
		fmt.Fprintln(s.output, "BUFFER", i+1, len(windows), w.n, len(w.wire))
		before, err = s.finishWindow(w, before.Position[2])
		if err != nil {
			return err
		}
		fmt.Fprintln(s.output, "PROGRESS", w.completed, len(m.Points))
	}
	fmt.Fprintln(s.output, "NOTE Buffered run complete. Final position and Idle confirmed.")
	return nil
}

func (s *usbSession) validJogReport(e Event, z float64) bool {
	return s.accessoryOK() && e.HasPosition && strings.Count(e.Raw, "|MPos:") == 1 &&
		!strings.Contains(e.Raw, "|WPos:") && withinBed(e.Position[:2]) && e.Position[2] == z &&
		strings.Count(e.Raw, "|FS:") == 1 && zeroPower.MatchString(e.Raw)
}
