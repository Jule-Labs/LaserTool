package grbl

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"os"
	"strings"
	"testing"
	"time"
)

// Model a controller with independent RX and planner queues. Acks arrive
// when parsed. Position advances only on a status tick or spindle barrier.
type plannerPort struct {
	emptyReads int
	burnPort
	queue                                           []point
	armed                                           bool
	feed, power, maxQueue, maxRX, barriers, on, off int
	maxDist                                         float64
	marked                                          []point
	faultStream                                     string
	split                                           int
	cancelFn                                        func()
}
type point [2]float64

func (p *plannerPort) WriteString(cmd string) (int, error) { return p.Write([]byte(cmd)) }
func (p *plannerPort) Write(data []byte) (int, error) {
	cmd := string(data)
	if cmd == "?" && len(p.queue) > 0 {
		if p.faultStream == "empty" && p.armed {
			end := p.queue[len(p.queue)-1]
			p.x, p.y = end[0], end[1]
			p.queue = nil
			return p.burnPort.Write(data)
		}
		if p.faultStream == "idle" {
			p.queue = nil
			return p.burnPort.Write(data)
		}
		// Report halfway through the fourth block, leaving some lookahead.
		for i := 0; i < 3 && len(p.queue) > 1; i++ {
			p.x = p.queue[0][0]
			p.y = p.queue[0][1]
			p.queue = p.queue[1:]
		}
		p.x = (p.x + p.queue[0][0]) / 2
		p.y = (p.y + p.queue[0][1]) / 2
		if len(p.queue) == 1 && distanceXY([]float64{p.x, p.y}, p.queue[0][:]) < .001 {
			p.x = p.queue[0][0]
			p.y = p.queue[0][1]
			p.queue = nil
			return p.burnPort.Write(data)
		}
		x, power, flags := p.x, p.power, "|Ov:100,100,100|A:S"
		if p.armed {
			switch p.faultStream {
			case "offpath":
				x += 30
			case "power":
				power++
			case "pin":
				flags += "|Pn:X"
			case "override":
				flags = "|Ov:100,100,95|A:S"
			case "reboot":
				p.Buffer.WriteString("Grbl 1.1f\r\n")
				return 1, nil
			}
		}
		fmt.Fprintf(&p.Buffer, "<Run|MPos:%.3f,%.3f,0|FS:%d,%d%s>\r\n", x, p.y, p.feed, power, flags)
		return 1, nil
	}
	if cmd == "M5 S0\n" {
		if p.faultStream == "barrier" && p.armed {
			return 0, io.ErrUnexpectedEOF
		}
		if len(p.queue) > 0 {
			end := p.queue[len(p.queue)-1]
			p.x, p.y = end[0], end[1]
		}
		if p.armed {
			p.off++
		}
		p.queue = nil
		p.armed = false
		p.power = 0
		p.barriers++
		if p.faultStream == "endpoint" && p.off > 0 {
			p.x += .1
		}
	}
	if !strings.HasPrefix(cmd, "G53 ") {
		return p.burnPort.Write(data)
	}
	p.maxRX = max(p.maxRX, len(data))
	if len(data) > 112 || p.Len() != 0 {
		return 0, fmt.Errorf("RX credit exceeded")
	}
	for _, line := range strings.Split(strings.TrimSuffix(cmd, "\n"), "\n") {
		var x, y float64
		var f, m, s int
		if n, _ := fmt.Sscanf(line, "G53 G1 X%f Y%f F%d M%d S%d", &x, &y, &f, &m, &s); n == 5 {
			if len(p.queue) > 0 {
				return 0, fmt.Errorf("mode change while moving")
			}
			if m == 4 && s == 100 && f == 2400 {
				p.on++
				p.armed = true
			} else if m != 5 || s != 0 || f != 1800 {
				return 0, fmt.Errorf("wrong mode: %s", line)
			}
			p.power = s
			p.feed = f
		} else if line != fmt.Sprintf("G53 G1 X%.3f Y%.3f", x, y) || p.feed == 0 {
			return 0, fmt.Errorf("bad move: %s", line)
		}
		dest := point{x, y}
		if p.armed {
			p.marked = append(p.marked, dest)
		}
		p.queue = append(p.queue, dest)
		p.maxQueue = max(p.maxQueue, len(p.queue))
		prev := point{p.x, p.y}
		total := 0.
		for _, q := range p.queue {
			total += distanceXY(prev[:], q[:])
			prev = q
		}
		p.maxDist = math.Max(p.maxDist, total)
		if p.armed && p.cancelFn != nil {
			p.cancelFn()
			p.cancelFn = nil
		}
		p.Buffer.WriteString("ok\r\n")
	}
	if p.armed {
		switch p.faultStream {
		case "extra":
			p.Buffer.WriteString("ok\n")
		case "partial":
			p.Buffer.WriteString("o")
		case "error":
			p.Buffer.WriteString("error:20\n")
		case "alarm":
			p.Buffer.WriteString("ALARM:1\n")
		case "delayed":
			p.emptyReads = 3
		case "missing":
			p.Buffer.Reset()
		case "short":
			return len(data) - 1, nil
		case "lost":
			return 0, io.ErrUnexpectedEOF
		}
	}
	return len(data), nil
}
func (p *plannerPort) Read(b []byte) (int, error) {
	if p.emptyReads > 0 {
		p.emptyReads--
		return 0, nil
	}
	if p.split > 0 {
		b = b[:min(len(b), p.split)]
	}
	return p.burnPort.Read(b)
}

func contourTrial(t testing.TB) (*preparedJob, *plannerPort, *usbSession, *bytes.Buffer) {
	t.Helper()
	r := engraving{Start: []float64{10, 10}, Points: [][]float64{{12, 10}}, Travel: []bool{true}, Power: 10, Feed: 2400, Delivery: "contour"}
	for i := 1; i <= 38; i++ {
		r.Points = append(r.Points, []float64{12 + float64(i)/4, 10 + math.Round(600*math.Sin(float64(i)/5))/1000})
		r.Travel = append(r.Travel, false)
	}
	r.Points = append(r.Points, r.Start)
	r.Travel = append(r.Travel, true)
	raw, _ := json.Marshal(r)
	job, err := prepareJob(string(raw), 9)
	if err != nil {
		t.Fatal(err)
	}
	job.expiry = time.Now().Add(time.Minute)
	port := &plannerPort{burnPort: burnPort{x: 10, y: 10}}
	output := &bytes.Buffer{}
	session := &usbSession{port: port, output: output, checkpoint: func(i int) error { return nil }}
	return job, port, session, output
}
func TestContinuousCurve(t *testing.T) {
	for _, split := range []int{0, 1, 3, 7} {
		job, p, s, out := contourTrial(t)
		p.split = split
		if err := s.engrave(job); err != nil {
			t.Fatalf("%v\n%s", err, out)
		}
		if p.maxQueue > 12 || p.maxQueue <= 6 || p.maxRX > 112 || p.maxDist > 10 || p.resets != 0 || p.barriers != 3 || p.off != 1 || p.on != 1 || len(p.marked) != 38 || p.x != 10 || p.y != 10 || p.armed || !strings.Contains(out.String(), "PROGRESS 40 40") {
			t.Fatal(p.maxQueue, p.maxDist, p.maxRX, p.barriers, out)
		}
		for i, v := range p.marked {
			if distanceXY(v[:], job.Points[i+1]) > 1e-8 {
				t.Fatal("geometry changed", i)
			}
		}
	}
}
func TestContourFaults(t *testing.T) {
	for _, fault := range []string{"error", "short", "extra", "alarm", "partial", "power", "offpath", "pin", "override", "reboot", "lost", "barrier", "endpoint", "cancel", "idle"} {
		t.Run(fault, func(t *testing.T) {
			job, p, s, out := contourTrial(t)
			p.faultStream = fault
			if fault == "cancel" {
				ch := make(chan struct{})
				s.cancel = ch
				p.cancelFn = func() { close(ch) }
			}
			if err := s.engrave(job); err == nil || p.resets != 1 || strings.Contains(out.String(), "PROGRESS 40 40") || p.on > 1 {
				t.Fatal(err, p.resets, p.on, out)
			}
		})
	}
}
func TestContourPause(t *testing.T) {
	for _, shift := range []bool{false, true} {
		job, p, s, _ := contourTrial(t)
		s.checkpoint = func(i int) error {
			if i == 4 {
				if !p.armed || len(p.queue) == 0 {
					t.Fatal("test requires pending motion")
				}
				if err := s.drain(); err != nil {
					return err
				}
				if p.armed || len(p.queue) > 0 {
					t.Fatal("pause did not drain")
				}
				if shift {
					p.x += 1
				}
				s.resumed = true
				s.restoreModes = true
			}
			return nil
		}
		err := s.engrave(job)
		if shift {
			if err == nil || p.on != 1 {
				t.Fatal("unexpected restart", err, p.on)
			}
		} else if err != nil || p.on != 2 || p.off != 2 || len(p.marked) != 38 || p.armed {
			t.Fatal("resume", err, p.on, p.off)
		}
	}
}
func TestContourRejectsBadDelivery(t *testing.T) {
	if _, err := prepareJob(strings.Replace(star, "{", `{"delivery":"raw",`, 1), 1); err == nil {
		t.Fatal("unsafe mode")
	}
}

func TestMoonfoxReplay(t *testing.T) {
	file := os.Getenv("LT_MOONFOX_TEST")
	if file == "" {
		t.Skip("run node scripts/engraving-benchmark.mjs")
	}
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	job, err := prepareJob(string(raw), 1)
	if err != nil {
		t.Fatal(err)
	}
	job.expiry = time.Now().Add(time.Minute)
	legacy, err := prepareJob(strings.Replace(string(raw), `"delivery":"contour"`, `"delivery":""`, 1), 1)
	if err != nil {
		t.Fatal(err)
	}
	oldMarks := 0
	for _, g := range legacy.groups {
		if g.mark {
			oldMarks++
		}
	}
	_, p, s, _ := contourTrial(t)
	p.x, p.y = job.Start[0], job.Start[1]
	p.split = 3
	if err = s.engrave(job); err != nil {
		t.Fatal(err)
	}
	j := 0
	for i, v := range job.Points {
		if job.Travel[i] {
			continue
		}
		for j < len(p.marked) && distanceXY(v, p.marked[j][:]) > 1e-8 {
			j++
		}
		if j == len(p.marked) {
			t.Fatal("missing marked endpoint", i)
		}
		j++
	}
	t.Logf("verified groups: %d marked stops, %d total. Contours: %d marked stops, %d total, %d blocks peak, %.3f mm peak, %d bytes peak", oldMarks, len(legacy.groups), p.off, p.barriers, p.maxQueue, p.maxDist, p.maxRX)
	if p.maxQueue > 12 || p.maxDist > 10 || p.maxRX > 112 || p.off != 16 || p.armed || p.resets != 0 || p.x != job.Start[0] || p.y != job.Start[1] || oldMarks <= p.off {
		t.Fatal("unexpected replay result")
	}
}

func TestContourTouchingStrokes(t *testing.T) {
	raw := `{"delivery":"contour","start":[10,10],"points":[[12,10],[13,10],[13,10],[14,10],[10,10]],"travel":[true,false,true,false,true],"feed":2400,"power":10}`
	job, err := prepareJob(raw, 1)
	if err != nil {
		t.Fatal(err)
	}
	job.expiry = time.Now().Add(time.Minute)
	_, p, s, _ := contourTrial(t)
	if err = s.engrave(job); err != nil || p.off != 2 || p.on != 2 {
		t.Fatal("merged strokes", err, p.off)
	}
}

func TestContourLatency(t *testing.T) {
	for _, mode := range []string{"delayed", "empty", "missing"} {
		t.Run(mode, func(t *testing.T) {
			job, p, s, out := contourTrial(t)
			p.faultStream = mode
			p.split = 1
			err := s.engrave(job)
			if mode == "missing" {
				if err == nil || !strings.Contains(err.Error(), "acknowledgement timeout") || p.resets != 1 || p.on != 1 || len(p.marked) > 6 {
					t.Fatal("missing reply", err)
				}
				return
			}
			if err != nil || len(p.marked) != 38 || p.resets > 0 {
				t.Fatal(mode, err)
			}
			var moving, gaps int
			for _, line := range strings.Split(out.String(), "\n") {
				if strings.HasPrefix(line, "FLOW ") {
					fmt.Sscanf(line, "FLOW %d %d", &moving, &gaps)
				}
			}
			if mode == "empty" && (moving != 0 || gaps != 6) || mode == "delayed" && (moving != 6 || gaps != 0) {
				t.Fatal(mode, moving, gaps)
			}
		})
	}
}
