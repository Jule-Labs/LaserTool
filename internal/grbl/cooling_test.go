package grbl

import (
	"strings"
	"testing"
)

func TestCoolingInLab(t *testing.T) {
	for _, bad := range []string{"G4 P-1", "G4 PNaN", "G4 P61", "G4 X1", "G4 P0", "M4 S100\nG4 P1\nM5 S0"} {
		if _, _, e := compileRehearsal(strings.Split(bad, "\n"), [2]float64{}); e == nil {
			t.Fatal(bad)
		}
	}
	l := virtualJob(t, "M5 S0\nM8\nG4 P4.25\nM9\nM5 S0\n")
	for i := 0; i < 20; i++ {
		l.Action("tick", "", "")
	}
	r := l.Sender.Rehearsal
	if !r.Air || r.Power != 0 || r.Duration != 4.25 || r.Position != [2]float64{10, 10} || r.Seconds <= 0 || r.Seconds >= 4.25 {
		t.Fatal(r)
	}
	for i := 0; i < 50; i++ {
		l.Action("tick", "", "")
	}
	if r.Air || r.Seconds != 4.25 {
		t.Fatal(r)
	}
}
