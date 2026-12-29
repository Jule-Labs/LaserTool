package grbl

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"math"
	"strings"
	"testing"
	"time"
)

func rectangleRequest() motionRequest {
	return motionRequest{"buffered", []float64{10, 10}, [][]float64{{110, 10}, {110, 60}, {10, 60}, {10, 10}}, 600, true}
}
func TestBoundedWindows(t *testing.T) {
	for _, feed := range []int{60, 600, 3000} {
		m := rectangleRequest()
		m.Feed = feed
		windows, err := jogWindows(m)
		if err != nil {
			t.Fatal(err)
		}
		last := m.Start
		for i, w := range windows {
			if len(w.wire) > 120 || w.n > 3 || i == 0 && w.n != 1 {
				t.Fatal(w)
			}
			for _, line := range strings.Split(strings.TrimSpace(w.wire), "\n") {
				var x, y float64
				var f int
				if n, e := fmt.Sscanf(line, "$J=G53 G90 G21 X%f Y%f F%d", &x, &y, &f); n != 3 || e != nil || f != feed || strings.ContainsAny(line, "M!~") {
					t.Fatal(line)
				}
				p := []float64{x, y}
				if distanceXY(last, p) > math.Min(4, float64(feed)/180) {
					t.Fatal(last, p)
				}
				last = p
			}
		}
		if windows[len(windows)-1].completed != 4 || distanceXY(last, m.Start) > 0.001 {
			t.Fatal(windows)
		}
	}
}

type bufferedPort struct {
	bytes.Buffer
	x, y      float64
	windows   int
	fault     string
	cancelled bool
}

func (p *bufferedPort) Write(data []byte) (int, error) {
	cmd := string(data)
	switch cmd {
	case "?":
		state := "Idle"
		power := 0
		if p.windows > 0 {
			switch p.fault {
			case "position":
				p.x += 0.1
			case "power":
				power = 10
			case "door":
				state = "Door:1"
			}
		}
		fmt.Fprintf(&p.Buffer, "<%s|MPos:%.3f,%.3f,0.000|FS:0,%d|Ov:100,100,100|A:S>\r\n", state, p.x, p.y, power)
	case "$I\n":
		p.Buffer.WriteString(falcon305 + "\r\nok\r\n")
	case "$$\n":
		p.Buffer.WriteString("$13=0\n$22=1\n$32=1\n$130=400.000\n$131=415.000\nok\n")
	case "$G\n":
		p.Buffer.WriteString("[GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0.000]\nok\n")
	case "\x85":
		p.cancelled = true
	default:
		p.windows++
		if p.fault == "short" {
			return 2, nil
		}
		for _, line := range strings.Split(strings.TrimSpace(cmd), "\n") {
			var feed int
			if n, err := fmt.Sscanf(line, "$J=G53 G90 G21 X%f Y%f F%d", &p.x, &p.y, &feed); n != 3 || err != nil {
				return 0, fmt.Errorf("unexpected TX %q", cmd)
			}
			switch p.fault {
			case "error":
				p.Buffer.WriteString("error:20\n")
			case "extra":
				p.Buffer.WriteString("ok\nok\n")
			case "missing":
			case "startup":
				p.Buffer.WriteString("Grbl 1.1f\n")
			default:
				p.Buffer.WriteString("ok\r\n")
			}
		}
	}
	return len(data), nil
}

// Avoid bytes.Buffer.WriteString bypassing the serial port emulation.
func (p *bufferedPort) WriteString(line string) (int, error) { return p.Write([]byte(line)) }
func (p *bufferedPort) Read(b []byte) (int, error) {
	if p.Len() == 0 {
		return 0, nil
	}
	if p.fault == "split" {
		b = b[:1]
	}
	return p.Buffer.Read(b)
}
func TestBufferedFaultStops(t *testing.T) {
	for _, fault := range []string{"split", "short", "error", "extra", "missing", "startup", "door", "position", "power"} {
		t.Run(fault, func(t *testing.T) {
			p := &bufferedPort{x: 10, y: 10, fault: fault}
			var out strings.Builder
			s := usbSession{port: p, output: &out, confirmedBuild: true, checkpoint: func(int) error { return nil }}
			m := rectangleRequest()
			m.Points = [][]float64{{20, 10}}
			err := s.motion(m)
			if fault == "split" {
				if err != nil || p.windows != 2 || s.moving || !strings.Contains(out.String(), "PROGRESS 1 1") {
					t.Fatal(err, out.String())
				}
			} else if err == nil || p.windows != 1 || !s.moving {
				t.Fatal(fault, err, p.windows)
			}
		})
	}
}
func TestWorkerCheckpoint(t *testing.T) {
	p := &bufferedPort{x: 10, y: 10}
	in, cmd := io.Pipe()
	out, reply := io.Pipe()
	defer cmd.Close()
	defer out.Close()
	result := make(chan error, 1)
	go func() { err := RunUSB(p, in, reply); reply.Close(); in.Close(); result <- err }()
	scan := bufio.NewScanner(out)
	for _, pair := range [][2]string{
		{"READY false", "inspect"},
		{"READY true", `{"mode":"buffered","isolated":true,"feed":600,"start":[10,10],"points":[[30,10]]}`},
		{"CHECKPOINT 1", "pause 1"},
		{"PAUSED 1", "resume 1"},
		{"CHECKPOINT 2", "next 2"},
		{"READY true", "stop"},
	} {
		for scan.Scan() && scan.Text() != pair[0] {
		}
		if scan.Text() != pair[0] {
			t.Fatalf("expected %q, got %q", pair[0], scan.Text())
		}
		if pair[0] == "PAUSED 1" {
			time.Sleep(150 * time.Millisecond)
			if p.windows != 1 {
				t.Fatal("moved during pause")
			}
		}
		if _, err := fmt.Fprintln(cmd, pair[1]); err != nil {
			t.Fatal(err)
		}
	}
	if err := <-result; err != nil || p.windows != 3 || p.x != 30 || p.cancelled {
		t.Fatal(err, p.windows, p.x)
	}
}

func TestWorkerInterruptions(t *testing.T) {
	for _, fault := range []string{"stale", "paused", "disconnect", "timeout"} {
		t.Run(fault, func(t *testing.T) {
			p := &bufferedPort{x: 10, y: 10}
			in, cmd := io.Pipe()
			out, reply := io.Pipe()
			defer cmd.Close()
			defer out.Close()
			result := make(chan error, 1)
			go func() { err := RunUSB(p, in, reply); reply.Close(); in.Close(); result <- err }()
			scan := bufio.NewScanner(out)
			for scan.Scan() {
				switch scan.Text() {
				case "READY false":
					fmt.Fprintln(cmd, "inspect")
				case "READY true":
					fmt.Fprintln(cmd, `{"mode":"buffered","isolated":true,"feed":600,"start":[10,10],"points":[[30,10]]}`)
				case "CHECKPOINT 1":
					switch fault {
					case "stale":
						fmt.Fprintln(cmd, "next 2")
					case "paused":
						fmt.Fprintln(cmd, "pause 1")
					}
				case "PAUSED 1":
					fmt.Fprintln(cmd, "stop")
				}
				if fault == "disconnect" && strings.HasPrefix(scan.Text(), "BUFFER ") {
					cmd.Close()
				}
			}
			if err := <-result; err == nil || p.windows != 1 || p.cancelled != (fault == "disconnect") {
				t.Fatal(err, p.windows, p.cancelled)
			}
		})
	}
}
