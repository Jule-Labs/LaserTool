package grbl

import (
	"math"
	"strings"
	"testing"
)

func virtualJob(t *testing.T, code string) *Lab {
	t.Helper()
	l := NewLab()
	for _, a := range []string{"connect", "load", "start"} {
		if _, err := l.Action(a, "test", code); err != nil {
			t.Fatal(err)
		}
	}
	return l
}

const longMove = "M5 S0\nM8\nM4 S250\nG1 X110 Y10 F600\nM5 S0\nM9\nM5 S0\n"

func TestVirtualExecutionBehindAcks(t *testing.T) {
	l := virtualJob(t, longMove)
	tick := func() Snapshot {
		s, e := l.Action("tick", "", "")
		if e != nil {
			t.Fatal(e)
		}
		return s
	}
	s := tick()
	if s.Sent == 0 || s.Acknowledged != 0 {
		t.Fatal(s)
	}
	for range 4 {
		s = tick()
	}
	r := s.Rehearsal
	if s.State != "Finishing" || r.Executed >= s.Total || r.Power != 25 || !r.Air || r.Position[0] != 14 {
		t.Fatal(s, r)
	}
	l.Action("pause", "", "")
	s = tick()
	pos := s.Rehearsal.Position
	for range 45 {
		s = tick()
	}
	if s.State != "Paused" || s.Rehearsal.Position != pos || s.Rehearsal.Power != 0 {
		t.Fatal(s)
	}
	l.Action("resume", "", "")
	for range 110 {
		s = tick()
	}
	r = s.Rehearsal
	if s.State != "Complete (virtual)" || r.Executed != s.Total || r.Position != [2]float64{110, 10} || r.Air || r.Power != 0 || math.Abs(r.Seconds-10) > 1e-6 {
		t.Fatal(s, r)
	}
}
func TestVirtualInterruptions(t *testing.T) {
	for _, a := range []string{"abort", "reset", "alarm", "error", "disconnect", "stall"} {
		l := virtualJob(t, longMove)
		for range 5 {
			l.Action("tick", "", "")
		}
		s, _ := l.Action(a, "", "")
		pos := s.Rehearsal.Position
		for range 50 {
			s, _ = l.Action("tick", "", "")
		}
		if s.Rehearsal.Position != pos || s.Rehearsal.Power != 0 || s.Rehearsal.Air || s.Rehearsal.Queued != 0 || l.Sender.Active() {
			t.Fatal(a, s)
		}
		if _, err := l.Action("resume", "", ""); err == nil {
			t.Fatal(a)
		}
	}
}
func TestVirtualBackpressure(t *testing.T) {
	l := virtualJob(t, "M5 S0\nG1 X110 F600\n"+strings.Repeat("G1 X111 F600\n", 45)+"M5 S0\n")
	full := false
	for range 150 {
		s, _ := l.Action("tick", "", "")
		if s.OutstandingBytes > s.Capacity || s.Rehearsal.Queued > plannerSlots {
			t.Fatal(s)
		}
		full = full || s.Rehearsal.Queued == plannerSlots
	}
	if !full || l.Sender.State != "Complete (virtual)" {
		t.Fatal(l.Sender.State)
	}
}
func TestVirtualPreflight(t *testing.T) {
	for _, code := range []string{"M4 S1001", "M8", "G1 X-1 F100", "G1 X5 F0", "M4 S10\nG0 X20", "G1 XNaN F5", "M3 S10", "G91\nG1 X3 F100"} {
		_, _, err := compileRehearsal(strings.Split(code+"\nM5 S0", "\n"), [2]float64{399, 20})
		if err == nil {
			t.Fatal(code)
		}
	}
}

func TestDeclaredRelativeStart(t *testing.T) {
	l := NewLab()
	l.Action("connect", "", "")
	origin := [2]float64{250, 200}
	code := "M5 S0\nG91\nG1 X-3 Y4 F600\nG90\nM5 S0\n"
	s, err := l.Request("load", "relative", code, nil, &origin)
	if err != nil || s.Rehearsal.Position != origin {
		t.Fatal(s, err)
	}
	l.Action("start", "", "")
	for range 20 {
		s, _ = l.Action("tick", "", "")
	}
	if s.State != "Complete (virtual)" || s.Rehearsal.Position != [2]float64{247, 204} {
		t.Fatal(s)
	}
}
