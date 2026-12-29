package grbl

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

// Acknowledge immediately, but advance only on every third position sample.
type lagPort struct {
	bufferedPort
	queue         []float64
	samples, peak int
	completed     float64
	faultAt       int
}

func (p *lagPort) WriteString(cmd string) (int, error) { return p.Write([]byte(cmd)) }
func (p *lagPort) Write(b []byte) (int, error) {
	cmd := string(b)
	if cmd == "?" && len(p.queue) > 0 {
		p.samples++
		if p.samples%3 == 0 {
			p.completed = p.queue[0]
			p.queue = p.queue[1:]
		}
		state := "Jog"
		if len(p.queue) == 0 {
			state = "Idle"
		}
		x := p.completed
		if len(p.queue) > 0 {
			x += (p.queue[0] - x) * float64(p.samples%3) / 3
		}
		if p.windows == p.faultAt {
			x += 25
		}
		fmt.Fprintf(&p.Buffer, "<%s|MPos:%.3f,10,0|FS:0,0|Ov:100,100,100|A:S>\r\n", state, x)
		return len(b), nil
	}
	if strings.HasPrefix(cmd, "$J=") {
		if strings.Count(cmd, "\n") != 1 {
			return 0, fmt.Errorf("more than one line")
		}
		time.Sleep(4 * time.Millisecond)
		n, err := p.bufferedPort.Write(b)
		p.queue = append(p.queue, p.x)
		p.peak = max(p.peak, len(p.queue))
		return n, err
	}
	return p.bufferedPort.Write(b)
}
func TestStreamRolling(t *testing.T) {
	for _, test := range []string{"normal", "pause", "offpath", "lost desktop", "changed during pause"} {
		t.Run(test, func(t *testing.T) {
			p := &lagPort{bufferedPort: bufferedPort{x: 10, y: 10, fault: "split"}, completed: 10, faultAt: -1}
			if test == "offpath" {
				p.faultAt = 3
			}
			var log strings.Builder
			s := usbSession{port: p, output: &log, confirmedBuild: true}
			s.checkpoint = func(i int) error {
				if i == 1 && len(p.queue) != 0 {
					t.Fatal("first jog not checked")
				}
				if i == 3 {
					if test == "lost desktop" {
						return fmt.Errorf("expired")
					}
					if test == "pause" || test == "changed during pause" {
						if err := s.drain(); err != nil {
							return err
						}
						if s.moving || len(p.queue) > 0 {
							t.Fatal("paused before stop")
						}
						if test == "changed during pause" {
							p.x++
						}
					}
				}
				return nil
			}
			m := rectangleRequest()
			m.Mode = "stream"
			m.Points = [][]float64{{40, 10}}
			err := s.motion(m)
			if p.peak > 3 {
				t.Fatal("overfilled", p.peak)
			}
			if test == "normal" || test == "pause" {
				if err != nil || p.peak != 3 || p.completed != 40 || s.moving || !strings.Contains(log.String(), "PROGRESS 1 1") {
					t.Fatal(err, p.peak, p.completed, log.String())
				}
			} else if err == nil || p.windows != 3 || strings.Contains(log.String(), "PROGRESS 1 1") {
				t.Fatal(err, p.windows)
			}
		})
	}
}
func TestStreamOverlapping(t *testing.T) {
	q := []jogWindow{{end: [2]float64{4, 0}}, {end: [2]float64{0, 0}}, {end: [2]float64{0, 3}}}
	for _, c := range []struct {
		x, y float64
		n    int
	}{{2, 0, 0}, {0, 0, 0}, {0, 1, 2}} {
		if n, err := passed([2]float64{}, q, []float64{c.x, c.y}); err != nil || n != c.n {
			t.Fatal(c, n, err)
		}
	}
}
