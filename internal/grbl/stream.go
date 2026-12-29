package grbl

import (
	"errors"
	"fmt"
	"math"
	"time"
)

// Retire only endpoints behind every plausible location on the pending
// polyline. An overlapping return leg can delay refill until Idle.
func passed(start [2]float64, pending []jogWindow, pos []float64) (int, error) {
	for i, w := range pending {
		x, y := w.end[0]-start[0], w.end[1]-start[1]
		t := 0.0
		if d := x*x + y*y; d > 0 {
			t = math.Min(1, math.Max(0, ((pos[0]-start[0])*x+(pos[1]-start[1])*y)/d))
		}
		if math.Hypot(pos[0]-start[0]-x*t, pos[1]-start[1]-y*t) <= 0.08 {
			return i, nil
		}
		start = w.end
	}
	return 0, errors.New("reported position outside the pending path")
}

func (s *usbSession) stream(m motionRequest, before Event) error {
	if s.checkpoint == nil || !s.confirmedBuild || !s.homingEnabled {
		return errors.New("continuous motion requires desktop checkpoints and the inspected Falcon 3.0.5 with homing enabled")
	}
	lines, err := jogWindows(m)
	if err != nil {
		return err
	}
	z := before.Position[2]
	start := [2]float64{before.Position[0], before.Position[1]}
	pending := []jogWindow{}
	var deadline time.Time
	refills := 0
	retire := func(n int) {
		if n == 0 {
			return
		}
		w := pending[n-1]
		start = w.end
		pending = pending[n:]
		deadline = time.Now().Add(5 * time.Second)
		fmt.Fprintln(s.output, "PROGRESS", w.completed, len(m.Points))
	}
	observe := func() error {
		e, err := s.status()
		if err != nil {
			return err
		}
		if !s.validJogReport(e, z) {
			return errors.New("continuous motion position, accessory or power check failed")
		}
		if len(pending) == 0 {
			if !stationary(e) || e.Position != before.Position {
				return errors.New("machine changed at stop")
			}
			return nil
		}
		if time.Now().After(deadline) {
			return errors.New("continuous motion stalled")
		}
		if stationary(e) && distanceXY(e.Position[:2], pending[len(pending)-1].end[:]) <= 0.03 {
			before = e
			retire(len(pending))
			s.moving = false
			return nil
		}
		if e.State != "Jog" {
			return errors.New("unexpected state or continuous endpoint mismatch")
		}
		n, err := passed(start, pending, e.Position[:2])
		if err != nil {
			return err
		}
		retire(n)
		return nil
	}
	poll := func() error {
		select {
		case <-s.cancel:
			return errors.New("continuous motion cancelled")
		case <-time.After(80 * time.Millisecond):
			return observe()
		}
	}
	s.drain = func() error {
		for len(pending) > 0 {
			if err := poll(); err != nil {
				return err
			}
		}
		return nil
	}
	defer func() { s.drain = nil }()
	for i, w := range lines {
		if i > 0 {
			for len(pending) >= windowLines {
				if err := poll(); err != nil {
					return err
				}
			}
			if err := s.checkpoint(i); err != nil {
				return err
			}
			if err := observe(); err != nil {
				return err
			}
		}
		if len(pending) > 0 {
			refills++
		}
		if len(pending) == 0 {
			deadline = time.Now().Add(5 * time.Second)
		}
		if err := s.acceptWindow(w); err != nil {
			return err
		}
		pending = append(pending, w)
		fmt.Fprintln(s.output, "STREAM", i+1, len(lines), len(pending))
		if i == 0 {
			if err := s.drain(); err != nil {
				return err
			}
		}
	}
	if err := s.drain(); err != nil {
		return err
	}
	fmt.Fprintf(s.output, "NOTE Idle and final position confirmed. %d jogs, %d sent following a Jog report.\n", len(lines), refills)
	return nil
}
