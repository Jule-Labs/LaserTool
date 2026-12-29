package preview

import (
	"math"
	"strings"
	"testing"
)

func TestNestedRuns(t *testing.T) {
	q := request()
	q.Layout.Layers[0].Operation.Kind = "score"
	q.Layout.Layers[0].Operation.Passes = 2
	b := q.Layout.Layers[0]
	b.ID = "b"
	b.Operation.Passes = 1
	g := q.Layout.Groups[0]
	g.ID = "b"
	g.LayerID = b.ID
	g.DY = 20
	q.Layout.Layers = append(q.Layout.Layers, b)
	q.Layout.Groups = append(q.Layout.Groups, g)
	q.Layout.Layers[0].Repeat = &Repeat{0, 3, 1.25, true}
	q.Layout.Repeat = &Repeat{0, 2, 65, false}
	r, e := Build(q)
	if e != nil {
		t.Fatal(e)
	}
	var order string
	for i, p := range r.Paths {
		if i > 0 {
			prev := r.Paths[i-1].Points
			if distance(prev[len(prev)-1], p.Points[0]) > 1e-8 {
				t.Fatal("missing connector")
			}
		}
		if p.Kind != "travel" {
			order += p.LayerID
		}
	}
	if order != strings.Repeat(strings.Repeat("cut", 6)+"b", 2) || r.Stats.CoolingSeconds != 70 || r.Stats.Traversals != 14 || r.Stats.LengthMM != 280 || math.Abs(r.Stats.EstimatedMinutes-(.28+r.Stats.TravelMM/3000+70./60)) > 1e-7 {
		t.Fatal(order, r.Stats)
	}
	code, e := Encode(r)
	if e != nil {
		t.Fatal(e, r.Diagnostics)
	}
	if strings.Count(code, "M5 S0\nM8\nG4 P1.25\nM9\n") != 4 || strings.Count(code, "M5 S0\nM9\nG4 P60\nG4 P5\n") != 1 || r.Paths[len(r.Paths)-1].Cooling != nil {
		t.Fatal(code)
	}
}
func TestRepeatLimits(t *testing.T) {
	q := request()
	for _, v := range []Repeat{{0, 0, 0, false}, {0, 101, 1, false}, {0, 2, -1, false}, {0, 2, 3601, false}, {0, 2, 0, true}, {0, 2, .00001, false}} {
		q.Layout.Repeat = &v
		if _, e := Build(q); e == nil {
			t.Fatal(v)
		}
	}
	q.Layout.Repeat = &Repeat{0, 100, 10, false}
	q.Layout.Layers[0].Repeat = q.Layout.Repeat
	q.Layout.Layers[0].Operation.Passes = 3
	if _, e := Build(q); e == nil || !strings.Contains(e.Error(), "20,000") {
		t.Fatal(e)
	}
}
func TestRepeatRelative(t *testing.T) {
	q := request()
	q.Layout.Placement = Placement{Mode: "relative", Anchor: "bottom-left", X: 60, Y: 60}
	q.Layout.Repeat = &Repeat{0, 2, 3, true}
	r, e := Build(q)
	if e != nil {
		t.Fatal(e)
	}
	code, e := Encode(r)
	if e != nil || strings.Count(code, "G1 X20 Y0") != 2 || strings.Count(code, "G0 X-20 Y0") != 1 {
		t.Fatal(e, code)
	}
}
func TestAirSweep(t *testing.T) {
	for _, seconds := range []float64{0, 2} {
		q := request()
		q.Layout.Layers[0].Repeat = &Repeat{Sweep: 600, Count: 2, Air: true, Seconds: seconds}
		r, e := Build(q)
		if e != nil {
			t.Fatal(e)
		}
		if len(r.Paths) != 3 || !r.Paths[1].Sweep || r.Paths[1].Powered || r.Stats.SweepSeconds != 2 || r.Stats.CoolingSeconds != seconds {
			t.Fatal(r.Paths, r.Stats)
		}
		code, e := Encode(r)
		if e != nil || !strings.Contains(code, "M5 S0\nM8\nM5 S0\nG1 X10 Y20 F600\nM5 S0\n") || strings.Count(code, "M4 S100") != 2 || strings.Contains(code, "G4 P0") {
			t.Fatal(e, code)
		}
	}
}
