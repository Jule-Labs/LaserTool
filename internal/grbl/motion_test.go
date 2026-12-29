package grbl

import (
	"fmt"
	"io"
	"strings"
	"testing"
)

func TestMotionGuard(t *testing.T) {
	start := []float64{10, 10}
	for _, m := range []motionRequest{
		{"hold", start, [][]float64{{12, 10}}, 300, true},
		{"goto", start, [][]float64{{12, 10}}, 300, false},
		{"step", start, [][]float64{{111, 10}}, 300, true},
		{"trace", start, [][]float64{{12, 10}, {401, 10}}, 300, true},
		{"dry", start, [][]float64{{12, 10}, {4, -1}}, 300, true},
		{"frame", start, [][]float64{{12, 10}, {4, 416}}, 300, true},
		{"home", start, [][]float64{{10, 10}}, 300, true},
		{"goto", start, [][]float64{{10, 10}}, 3100, true},
	} {
		p := &testUSB{}
		s := usbSession{port: p, output: io.Discard}
		if s.motion(m) == nil || len(p.writes) > 0 {
			t.Fatal(m, p.writes)
		}
	}
	if _, err := decodeMotion(`{"mode":"home","start":[10,10],"feed":300,"isolated":true,"command":"G0"}`); err == nil {
		t.Fatal("unexpected command accepted")
	}
}
func TestMotionRectangle(t *testing.T) {
	p := &testUSB{}
	x, y := 0.025, 0.025
	p.transform = func(cmd, result string) string {
		if cmd == "?" {
			return fmt.Sprintf("<Idle|MPos:%.3f,%.3f,0.000|FS:0,0|Ov:100,100,100>\n", x, y)
		}
		if strings.HasPrefix(cmd, "$J=") {
			switch cmd {
			case "$J=G91 G21 X100 F1200\n":
				x += 100
			case "$J=G91 G21 Y50 F1200\n":
				y += 50
			case "$J=G91 G21 X-100 F1200\n":
				x -= 100
			case "$J=G91 G21 Y-50 F1200\n":
				y -= 50
			default:
				t.Fatal(cmd)
			}
			return "ok\n"
		}
		return result
	}
	var output strings.Builder
	s := usbSession{port: p, output: &output}
	m := motionRequest{"frame", []float64{x, y}, [][]float64{{100.025, y}, {100.025, 50.025}, {x, 50.025}, {x, y}}, 1200, true}
	if err := s.motion(m); err != nil || !strings.Contains(output.String(), "PROGRESS 4 4") {
		t.Fatal(err, output.String())
	}
}
func TestCancelInFlight(t *testing.T) {
	stop := make(chan struct{})
	p := &testUSB{transform: func(cmd, result string) string {
		if strings.HasPrefix(cmd, "$J=") {
			close(stop)
		}
		return result
	}}
	s := usbSession{port: p, output: io.Discard, cancel: stop}
	err := s.motion(motionRequest{"dry", []float64{0.025, 0.025}, [][]float64{{1.025, 0.025}, {2.025, 0.025}}, 300, true})
	if err == nil || !s.moving || strings.Count(strings.Join(p.writes, ""), "$J=") != 1 {
		t.Fatal(err, p.writes)
	}
}
