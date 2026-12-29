package grbl

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"
)

const star = `{"start":[10,10],"points":[[12,10],[18,10],[10,10]],"travel":[true,false,true],"feed":2400,"power":10}`

type burnPort struct {
	bytes.Buffer
	x, y          float64
	fault         string
	commands      []string
	marks, resets int
}

func (p *burnPort) WriteString(s string) (int, error) { return p.Write([]byte(s)) }
func (p *burnPort) Write(data []byte) (int, error) {
	cmd := string(data)
	p.commands = append(p.commands, cmd)
	reply := "ok\r\n"
	switch cmd {
	case "?":
		state, fs, flags := "Idle", "0,0", ""
		if p.fault != "normal" {
			flags = "|A:S"
		}
		if p.fault == "mixed" {
			flags = "|A:SF"
		}
		if p.fault == "duplicate" {
			flags = "|A:S|A:S"
		}
		if p.fault == "override" {
			flags = "|A:S|Ov:100,100,100"
		}
		if p.marks > 0 {
			switch p.fault {
			case "power":
				state = "Run"
				fs = "2400,101"
			case "shift":
				p.x += .1
			case "door":
				state = "Door:1"
			case "restart":
				reply = "Grbl 1.1f\r\n"
				p.Buffer.WriteString(reply)
				return len(data), nil
			}
		}
		reply = fmt.Sprintf("<%s|MPos:%.3f,%.3f,0|FS:%s|Ov:100,100,100%s>\r\n", state, p.x, p.y, fs, flags)
		if p.fault == "missingOv" {
			reply = strings.Replace(reply, "|Ov:100,100,100", "", 1)
		}
		if p.fault == "changedOv" {
			reply = strings.Replace(reply, "|Ov:100,100,100", "|Ov:100,100,110", 1)
		}
	case "$I\n":
		reply = falcon305 + "\n" + reply
		if p.fault == "build" {
			reply = strings.Replace(reply, "1110", "1111", 1)
		}
	case "$$\n":
		reply = "$13=0\n$21=1\n$22=1\n$30=1000.000\n$31=0.000\n$32=1\n$130=400.000\n$131=415.000\n" + reply
		if p.fault == "scale" {
			reply = strings.Replace(reply, "1000", "255", 1)
		}
	case "$G\n":
		reply = "[GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0.000]\n" + reply
		if p.fault == "modal" {
			reply = strings.Replace(reply, "M5", "M4", 1)
		}
		if p.fault == "speed" {
			reply = strings.Replace(reply, "S0.000", "S1.000", 1)
		}
	case "\x18":
		p.resets++
		return 1, nil
	case "M5 S0\n", "G21 G90 G94 G17 M5 S0\n":
	default:
		var f, m, s int
		if n, err := fmt.Sscanf(cmd, "G53 G1 X%f Y%f F%d M%d S%d", &p.x, &p.y, &f, &m, &s); err != nil || n != 5 {
			return 0, fmt.Errorf("unexpected command %q", cmd)
		}
		if m == 4 && s == 100 && f == 2400 {
			p.marks++
			if p.fault == "error" {
				reply = "error:20\n"
			}
			if p.fault == "lost" {
				return 0, io.ErrUnexpectedEOF
			}
		} else if m != 5 || s != 0 || f != 1800 {
			return 0, fmt.Errorf("unexpected settings")
		}
	}
	p.Buffer.WriteString(reply)
	return len(data), nil
}
func TestPowerTrial(t *testing.T) {
	for _, fault := range []string{"normal", "fixed", "scale", "build", "mixed", "duplicate", "override", "missingOv", "changedOv", "modal", "speed", "power", "shift", "door", "restart", "error", "lost", "expired", "cancel"} {
		t.Run(fault, func(t *testing.T) {
			p := &burnPort{x: 10, y: 10, fault: fault}
			job, err := prepareJob(star, 1)
			if err != nil {
				t.Fatal(err)
			}
			job.expiry = time.Now().Add(time.Minute)
			if fault == "expired" {
				job.expiry = time.Now().Add(-1)
			}
			var o strings.Builder
			s := usbSession{port: p, output: &o, checkpoint: func(i int) error {
				if i == 2 && fault == "cancel" {
					return io.EOF
				}
				return nil
			}}
			err = s.engrave(job)
			switch fault {
			case "normal", "fixed":
				if err != nil || p.marks != 1 || p.resets != 0 || p.x != 10 || !strings.Contains(o.String(), "PROGRESS 3 3") {
					t.Fatal(err, p.commands)
				}
			case "scale", "build", "mixed", "duplicate", "override", "missingOv", "changedOv", "modal", "speed", "expired", "cancel":
				if err == nil || p.marks != 0 {
					t.Fatal(err, p.commands)
				}
			default:
				if err == nil || p.marks != 1 || p.resets != 1 || p.commands[len(p.commands)-1] != "\x18" || strings.Contains(o.String(), "PROGRESS 3 3") {
					t.Fatal(err, p.commands)
				}
			}
		})
	}
}
func TestRejectPowerJob(t *testing.T) {
	for _, r := range [][2]string{{"2400", "600"}, {":10}", ":11}"}, {"12,10", "401,10"}, {"true,false", "false,true"}, {"[18,10]", "[12,10]"}, {"[10,10]]", "[99,99]]"}, {"{", `{"cmd":"raw",`}} {
		if _, err := prepareJob(strings.Replace(star, r[0], r[1], 1), 1); err == nil {
			t.Fatal(r)
		}
	}
}
func TestWorkerPowerReview(t *testing.T) {
	p := &burnPort{x: 10, y: 10}
	in, cmd := io.Pipe()
	out, reply := io.Pipe()
	defer cmd.Close()
	defer out.Close()
	result := make(chan error, 1)
	go func() { err := RunUSB(p, in, reply); reply.Close(); in.Close(); result <- err }()
	scan := bufio.NewScanner(out)
	for _, pair := range [][2]string{
		{"READY false", "inspect"}, {"READY true", "review " + star}, {"REVIEWED 1 10 2400 3", ""}, {"READY true", "status"}, {"READY true", "engrave 1"},
		{"CHECKPOINT 1", "next 1"}, {"CHECKPOINT 2", "pause 2"}, {"PAUSED 2", "resume 2"}, {"CHECKPOINT 3", "next 3"}, {"READY false", "stop"},
	} {
		for scan.Scan() && scan.Text() != pair[0] {
		}
		if scan.Text() != pair[0] {
			t.Fatalf("expected %q, got %q", pair[0], scan.Text())
		}
		if pair[1] != "" {
			fmt.Fprintln(cmd, pair[1])
		}
	}
	if err := <-result; err != nil || p.marks != 1 || p.resets != 0 {
		t.Fatal(err, p.commands)
	}
}
func (p *burnPort) Read(b []byte) (int, error) {
	if p.Len() == 0 {
		return 0, nil
	}
	return p.Buffer.Read(b)
}
func TestBlockedReviewKeepsConnection(t *testing.T) {
	p := &burnPort{fault: "scale", x: 10, y: 10}
	in, cmd := io.Pipe()
	out, reply := io.Pipe()
	defer cmd.Close()
	defer out.Close()
	result := make(chan error, 1)
	go func() { err := RunUSB(p, in, reply); reply.Close(); in.Close(); result <- err }()
	scan := bufio.NewScanner(out)
	for _, pair := range [][2]string{
		{"READY false", "inspect"}, {"READY true", "review " + star}, {"BLOCKED Engraving locked. A:S requires the verified CV50 20231129-1110 engraving profile and default overrides.", ""}, {"READY true", "status"}, {"READY true", "stop"},
	} {
		for scan.Scan() && scan.Text() != pair[0] {
			if strings.HasPrefix(scan.Text(), "REVIEWED") {
				t.Fatal(scan.Text())
			}
		}
		if scan.Text() != pair[0] {
			t.Fatalf("expected %q, got %q", pair[0], scan.Text())
		}
		if pair[1] != "" {
			fmt.Fprintln(cmd, pair[1])
		}
	}
	if err := <-result; err != nil || p.marks != 0 || p.resets != 0 {
		t.Fatal(err, p.commands)
	}
}
