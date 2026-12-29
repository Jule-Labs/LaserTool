package grbl

import (
	"bufio"
	"fmt"
	"io"
	"strings"
	"testing"
)

type testUSB struct {
	writes               []string
	transform            func(string, string) string
	reply, replace, with string
}

func (p *testUSB) Write(b []byte) (int, error) {
	cmd := string(b)
	p.writes = append(p.writes, cmd)
	p.reply = map[string]string{"?": "<Idle|MPos:0.025,0.025,0.000|FS:0,0|Ov:100,100,100>\r\n", "$I\n": "[software versions: CV50-MASTER-Release V3.0.5]\nok\n", "$$\n": "$13=0\n$32=1\n$130=400.000\n$131=415.000\nok\n", "$G\n": "[GC:G0 G54 G17 G21 G90 M5 M9 T0 F0 S0]\nok\n", "$J=G91 G21 X1 F300\n": "ok\n"}[cmd]
	if len(p.writes) > 6 {
		p.reply = strings.Replace(p.reply, "0.025", "1.025", 1)
	}
	if p.replace != "" {
		p.reply = strings.ReplaceAll(p.reply, p.replace, p.with)
	}
	if p.transform != nil {
		p.reply = p.transform(cmd, p.reply)
	}
	return len(b), nil
}
func (p *testUSB) Read(b []byte) (int, error) {
	if p.reply == "" {
		return 0, io.EOF
	}
	n := copy(b[:7], p.reply)
	p.reply = p.reply[n:]
	return n, nil
}
func TestUSBJog(t *testing.T) {
	for _, tc := range []struct{ action, from, to string }{
		{"X1", "", ""}, {"X-1", "", ""}, {"X1\nM3", "", ""}, {"X1", "|Ov:100,100,100", ""}, {"X1", ">", "|A:FS>"}, {"X1", "M5", "M4"}, {"X1", "S0", "S10"}, {"X1", "FS:0,0", "FS:0,1"}, {"X1", "Idle", "Run"}, {"X1", "MPos", "WPos"}, {"X1", "$32=1", "$32=0"}, {"X1", "CV50", "unknown"}, {"X1", "ok", "error:1"}, {"X1", "$13=0", "$13=1"}, {"X1", "415.000", "450.000"},
	} {
		p := &testUSB{replace: tc.from, with: tc.to}
		s := usbSession{port: p, output: io.Discard}
		target := []float64{1.025, 0.025}
		if tc.action == "X-1" {
			target[0] = -0.975
		}
		mode := "step"
		if strings.Contains(tc.action, "\n") {
			mode = tc.action
		}
		err := s.motion(motionRequest{mode, []float64{0.025, 0.025}, [][]float64{target}, 300, true})
		got := strings.Join(p.writes, "")
		if tc.action == "X1" && tc.from == "" {
			if err != nil || got != "?$I\n$$\n$G\n?$J=G91 G21 X1 F300\n?" {
				t.Fatalf("%v %q", err, got)
			}
		} else if err == nil || strings.Contains(got, "$J") || strings.Contains(got, "M3") {
			t.Fatalf("%v: %q", tc, got)
		}
	}
}

func TestIntermittentAccessory(t *testing.T) {
	s := usbSession{output: io.Discard}
	for i, suffix := range []string{"|Ov:100,100,100|A:S", "", "|Ov:100,100,100"} {
		e, err := parseLine("<Idle|MPos:0.025,0.025,0.000|FS:0,0" + suffix + ">")
		if err != nil {
			t.Fatal(err)
		}
		s.observeAccessories(e)
		if s.eligible(e) != (i == 2) {
			t.Fatal(suffix)
		}
	}
}

func TestFalconAccessoryException(t *testing.T) {
	for _, tc := range []struct {
		flag, from, to string
		allowed        bool
	}{
		{"S", "", "", true}, {"S", "S0]", "S0.000]", true}, {"S", "1110", "1111", false},
		{"S", "M5", "M4", false}, {"S", "M5", "M3 M5", false}, {"S", "S0]", "S0 S1]", false},
		{"S", "S0]", "S1]", false}, {"C", "", "", false}, {"SC", "", "", false}, {"FS", "", "", false},
		{"S", "FS:0,0", "FS:0,1", false}, {"S", "$32=1", "$32=0", false},
	} {
		p := &testUSB{transform: func(cmd, result string) string {
			result = strings.ReplaceAll(result, "[software versions: CV50-MASTER-Release V3.0.5]", falcon305)
			result = strings.ReplaceAll(result, ">", "|A:"+tc.flag+">")
			if tc.from != "" {
				result = strings.ReplaceAll(result, tc.from, tc.to)
			}
			return result
		}}
		s := usbSession{port: p, output: io.Discard, confirmedBuild: true}
		err := s.motion(motionRequest{"step", []float64{0.025, 0.025}, [][]float64{{1.025, 0.025}}, 300, true})
		if (err == nil) != tc.allowed || strings.Contains(strings.Join(p.writes, ""), "$J") != tc.allowed {
			t.Errorf("%+v %v %q", tc, err, p.writes)
		}
	}
}

type delayedUSB struct {
	testUSB
	polls int
}

func (p *delayedUSB) Read(b []byte) (int, error) {
	if p.reply == "" {
		return 0, nil
	}
	return p.testUSB.Read(b)
}
func (p *delayedUSB) Write(b []byte) (int, error) {
	n, err := p.testUSB.Write(b)
	if string(b) == "?" {
		p.polls++
		if p.polls < 4 {
			p.reply = strings.ReplaceAll(p.reply, "|Ov:100,100,100", "")
		} else {
			p.reply = strings.ReplaceAll(p.reply, ">", "|A:S>")
		}
	}
	return n, err
}
func TestInspectBeforeOverride(t *testing.T) {
	port := &delayedUSB{testUSB: testUSB{replace: "V3.0.5]", with: "V3.0.5 20231129-1110]"}}
	in, cmd := io.Pipe()
	out, reply := io.Pipe()
	defer cmd.Close()
	defer out.Close()
	go func() { err := RunUSB(port, in, reply); reply.CloseWithError(err); in.Close() }()
	scan := bufio.NewScanner(out)
	for i, action := range []string{"inspect", "status", "status", "stop"} {
		for scan.Scan() && !strings.HasPrefix(scan.Text(), "READY ") {
		}
		if scan.Err() != nil || scan.Text() != fmt.Sprint("READY ", i == 3) {
			t.Fatalf("%d %v %q", i, scan.Err(), scan.Text())
		}
		if _, err := fmt.Fprintln(cmd, action); err != nil {
			t.Fatal(err)
		}
	}
}
