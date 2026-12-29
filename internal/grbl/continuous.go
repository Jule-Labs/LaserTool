package grbl

import (
	"errors"
	"fmt"
	"strings"
	"time"
)

// RX credit and planner credit are independent. An ok frees bytes, never
// motion. Do not trust the CV50's reported 65535 free RX bytes as capacity.
const contourRX = 112

func (s *usbSession) writeBurst(wire string, n int) error {
	if n < 1 || n > 6 || len(wire) > contourRX || strings.Count(wire, "\n") != n || len(s.parser.buffer) != 0 {
		return errors.New("invalid contour burst")
	}
	if err := s.send(wire); err != nil {
		return err
	}
	var buf [512]byte
	deadline := time.Now().Add(2 * time.Second)
	for n > 0 {
		select {
		case <-s.cancel:
			return errors.New("engraving cancelled")
		default:
		}
		if time.Now().After(deadline) {
			return errors.New("contour acknowledgement timeout")
		}
		count, err := s.port.Read(buf[:])
		if err != nil {
			return err
		}
		if count == 0 {
			time.Sleep(time.Millisecond)
			continue
		}
		events, err := s.parser.Feed(buf[:count])
		if err != nil {
			return err
		}
		for _, e := range events {
			if e.Kind != "ack" || n == 0 {
				return fmt.Errorf("unexpected contour response: %s", e.Raw)
			}
			n--
		}
	}
	if len(s.parser.buffer) != 0 {
		return errors.New("partial reply at contour boundary")
	}
	return nil
}

// Always specify G53 (non-modal) and G1. The first moving block of each
// stroke or resumed section establishes feed, spindle mode and power together.
func contourBursts(g burnGroup, first bool, send func(string, int) error) error {
	var batch strings.Builder
	count := 0
	for i, p := range g.path {
		line := fmt.Sprintf("G53 G1 X%.3f Y%.3f\n", p.end[0], p.end[1])
		if i == 0 && first {
			line = g.lines[0]
		}
		if batch.Len()+len(line) > contourRX {
			if err := send(batch.String(), count); err != nil {
				return err
			}
			batch.Reset()
			count = 0
		}
		batch.WriteString(line)
		count++
	}
	return send(batch.String(), count)
}

type contourStream struct {
	s   *usbSession
	job *preparedJob
	// base is the last verified position or last completely passed group.
	base                                           [2]float64
	pending                                        []*burnGroup
	active                                         bool
	deadline                                       time.Time
	refills, gaps, bursts, lines, peakBytes, stops int
	started                                        time.Time
}

func (c *contourStream) publish() {
	fmt.Fprintln(c.s.output, "FLOW", c.refills, c.gaps, c.bursts, c.lines, c.peakBytes, c.stops, time.Since(c.started).Milliseconds())
}
func (c *contourStream) progress(n int) {
	if n > 0 && n < len(c.job.Points) {
		fmt.Fprintln(c.s.output, "PROGRESS", n, len(c.job.Points))
	}
}
func (c *contourStream) observe() (Event, error) {
	e, err := c.s.status()
	if err != nil {
		return e, err
	}
	limit := 0
	if len(c.pending) > 0 && c.pending[0].mark {
		limit = c.job.Power * 10
	}
	if _, err = c.s.checkReport(e, c.job.z, limit); err != nil {
		return e, err
	}
	if len(c.pending) == 0 {
		if !stationary(e) || distanceXY(c.base[:], e.Position[:2]) > .001 {
			return e, errors.New("unexpected movement at contour stop")
		}
		return e, nil
	}
	if time.Now().After(c.deadline) {
		return e, errors.New("contour motion stalled")
	}
	last := c.pending[len(c.pending)-1]
	if stationary(e) {
		if distanceXY(last.end[:], e.Position[:2]) > .03 {
			return e, errors.New("contour endpoint mismatch")
		}
		c.base = [2]float64{e.Position[0], e.Position[1]}
		c.pending = nil
		c.progress(last.completed)
		return e, nil
	}
	// For self-intersections take the earliest plausible segment. Never
	// retire queued work just because the controller acknowledged it.
	var path [12]jogWindow
	n := 0
	for _, g := range c.pending {
		n += copy(path[n:], g.path)
	}
	passedCount, err := passed(c.base, path[:n], e.Position[:2])
	if err != nil {
		return e, err
	}
	if len(c.pending) == 2 && passedCount >= len(c.pending[0].path) {
		c.base = c.pending[0].end
		c.progress(c.pending[0].completed)
		c.pending = c.pending[1:]
		c.deadline = time.Now().Add(3 * time.Second)
	}
	return e, nil
}

// Send the spindle-off barrier before any travel, pause, or completion.
// The controller must report stopped at the exact reviewed endpoint.
func (c *contourStream) drain() error {
	if !c.active {
		return nil
	}
	target := c.base
	if len(c.pending) > 0 {
		target = c.pending[len(c.pending)-1].end
	}
	if _, err := c.observe(); err != nil {
		return err
	}
	if err := c.s.burnCommand("M5 S0\n"); err != nil {
		return err
	}
	for {
		e, err := c.s.status()
		if err != nil {
			return err
		}
		if _, err = c.s.checkReport(e, c.job.z, 0); err != nil {
			return err
		}
		if stationary(e) {
			if distanceXY(target[:], e.Position[:2]) > .03 {
				return errors.New("position mismatch after contour stop")
			}
			if len(c.pending) > 0 {
				c.progress(c.pending[len(c.pending)-1].completed)
			}
			c.base = [2]float64{e.Position[0], e.Position[1]}
			c.pending = nil
			c.active = false
			c.stops++
			c.publish()
			return nil
		}
		if time.Now().After(c.deadline) {
			return errors.New("contour output-off timeout")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func (s *usbSession) contours(p *preparedJob) (err error) {
	c := &contourStream{s: s, job: p, base: [2]float64{p.Start[0], p.Start[1]}, started: time.Now()}
	s.drain = c.drain
	defer func() {
		s.drain = nil
		if err != nil && c.active {
			_, _ = s.port.Write([]byte{0x18})
			err = fmt.Errorf("%w. Reset attempted. Use physical stop, check output and re-home", err)
		}
	}()
	for i := range p.groups {
		g := &p.groups[i]
		if err = s.checkpoint(i + 1); err != nil {
			return err
		}
		if s.resumed {
			s.resumed = false
			if err = s.burnReady(c.base[:], p.z); err != nil {
				return err
			}
		}
		for {
			if _, err = c.observe(); err != nil {
				return err
			}
			if len(c.pending) < 2 {
				break
			}
			// Keep the host responsive without spinning on a full planner.
			time.Sleep(8 * time.Millisecond)
		}
		first := !c.active
		if !first && g.mark {
			if len(c.pending) == 0 {
				c.gaps++
			} else {
				c.refills++
			}
		}
		c.active = true
		if i == 0 || s.restoreModes {
			s.restoreModes = false
			if err = s.burnCommand("G21 G90 G94 G17 M5 S0\n"); err != nil {
				return err
			}
		}
		if err = contourBursts(*g, first || len(c.pending) == 0, func(wire string, n int) error {
			if e := s.writeBurst(wire, n); e != nil {
				return e
			}
			c.lines += n
			c.bursts++
			if len(wire) > c.peakBytes {
				c.peakBytes = len(wire)
			}
			return nil
		}); err != nil {
			return err
		}
		if len(c.pending) == 0 {
			c.deadline = time.Now().Add(3 * time.Second)
		}
		c.pending = append(c.pending, g)
		if i+1 == len(p.groups) || p.groups[i+1].mark != g.mark || p.groups[i+1].startStroke {
			if err = c.drain(); err != nil {
				return err
			}
		} else if i%5 == 0 {
			c.publish()
		}
	}
	if err = s.burnReady(c.base[:], p.z); err != nil {
		return err
	}
	fmt.Fprintln(s.output, "PROGRESS", len(p.Points), len(p.Points))
	fmt.Fprintln(s.output, "NOTE Engraving complete. Idle, M5, S0 and return position verified.")
	return nil
}
