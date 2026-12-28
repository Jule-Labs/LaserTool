package geometry

import (
	"math"
	"testing"
)

func rectangle(x, y, w, h float64) Contour {
	return Contour{Closed: true, Rule: "evenodd", Points: []Point{{X: x, Y: y}, {X: x + w, Y: y}, {X: x + w, Y: y + h}, {X: x, Y: y + h}, {X: x, Y: y}}}
}
func TestReconstructAndExplicitRepair(t *testing.T) {
	lines := []Line{{Points: []Point{{X: 0, Y: 0}, {X: 10, Y: 0}}, Source: 0}, {Points: []Point{{X: 10, Y: 10}, {X: 10, Y: 0}}, Source: 1}, {Points: []Point{{X: 0, Y: 10}, {X: 10, Y: 10}}, Source: 2}, {Points: []Point{{X: 0, Y: .00005}, {X: 0, Y: 10}}, Source: 3}}
	a, e := Reconstruct(lines, 0)
	if e != nil || a.Open != 1 || len(a.Contours) != 1 {
		t.Fatal(e, a)
	}
	a, e = Reconstruct(lines, .001)
	if e != nil || a.Open != 0 || a.Repairs != 1 || !a.Contours[0].Closed {
		t.Fatal(e, a)
	}
	if math.Abs(Area(a.Contours[0].Points)) < 99.99 {
		t.Fatal(a)
	}
	lines = append(lines, Line{Points: []Point{{X: 10, Y: 0}, {X: 20, Y: 0}}, Source: 4})
	if _, e = Reconstruct(lines, .001); e == nil {
		t.Fatal("branch accepted")
	}
}

func TestExplicitRepairWeldsEndpointsWithoutAddingRetracedSlivers(t *testing.T) {
	lines := []Line{{Points: []Point{{X: 0, Y: 0}, {X: 10, Y: 0}}}, {Points: []Point{{X: 9.99995, Y: 0}, {X: 20, Y: 0}, {X: 20, Y: 10}, {X: 0, Y: 10}, {X: 0, Y: 0}}}}
	a, e := Reconstruct(lines, 0)
	if e != nil || a.Open != 1 {
		t.Fatal(e, a)
	}
	a, e = Reconstruct(lines, .001)
	if e != nil || a.Repairs != 1 || a.Open != 0 {
		t.Fatal(e, a)
	}
	if e = ValidateSimple(a.Contours); e != nil {
		t.Fatal(e)
	}
	if _, e = Offset(a.Contours, .3); e != nil {
		t.Fatal(e)
	}
	if lines[0].Points[1].X != 10 || lines[1].Points[0].X != 9.99995 {
		t.Fatal("source points mutated")
	}
	found := false
	for _, p := range a.Contours[0].Points {
		if math.Abs(p.X-9.999975) < 1e-10 && p.Y == 0 {
			found = true
		}
	}
	if !found {
		t.Fatal("join did not use bounded midpoint", a)
	}
}
func TestKerfHolesAndCollapse(t *testing.T) {
	cs := []Contour{rectangle(10, 10, 80, 80), rectangle(30, 30, 40, 40)}
	out, e := Offset(cs, .2)
	if e != nil {
		t.Fatal(e)
	}
	if math.Abs(math.Abs(Area(out[0].Points))-80.2*80.2) > 1e-6 || math.Abs(math.Abs(Area(out[1].Points))-39.8*39.8) > 1e-6 {
		t.Fatal(out)
	}
	if _, e = Offset([]Contour{rectangle(0, 0, 1, 1)}, -2); e == nil {
		t.Fatal("collapsed feature accepted")
	}
	if _, e = Offset([]Contour{rectangle(0, 0, 10, 10), rectangle(10.1, 0, 10, 10)}, .2); e == nil {
		t.Fatal("touching compensation accepted")
	}
}
func TestFillRulesAndHatchHoles(t *testing.T) {
	cs := []Contour{rectangle(0, 0, 100, 100), rectangle(30, 30, 40, 40)}
	even, e := Union(cs, "evenodd")
	if e != nil {
		t.Fatal(e)
	}
	nonzero, e := Union(cs, "nonzero")
	if e != nil {
		t.Fatal(e)
	}
	area := func(cs []Contour) float64 {
		a := 0.0
		for _, c := range cs {
			a += Area(c.Points)
		}
		return math.Abs(a)
	}
	if math.Abs(area(even)-8400) > 1e-6 || math.Abs(area(nonzero)-10000) > 1e-6 {
		t.Fatal(area(even), area(nonzero))
	}
	scans, e := Hatch(even, 1, 0, 2)
	if e != nil {
		t.Fatal(e)
	}
	total := 0.0
	for _, s := range scans {
		total += Distance(s.Start, s.End)
		if Distance(s.LeadIn, s.Start) != 2 {
			t.Fatal(s)
		}
	}
	if total != 8400 {
		t.Fatal(total)
	}
}
func TestInvalidContoursAreNotSilentlyRepaired(t *testing.T) {
	for _, cs := range [][]Contour{{{Closed: true, Points: []Point{{X: 0, Y: 0}, {X: 10, Y: 10}, {X: 0, Y: 10}, {X: 10, Y: 0}, {X: 0, Y: 0}}}}, {rectangle(0, 0, 10, 10), rectangle(5, 0, 10, 10)}, {{Points: []Point{{X: 0, Y: 0}, {X: 10, Y: 10}}}}} {
		if ValidateSimple(cs) == nil {
			t.Fatal("invalid accepted")
		}
	}
}

func TestAdjacentRetracingIsNotASimplePolygon(t *testing.T) {
	for _, points := range [][]Point{
		{{X: 0, Y: 0}, {X: 10, Y: 0}, {X: 5, Y: 0}, {X: 5, Y: 10}, {X: 0, Y: 10}, {X: 0, Y: 0}},
		{{X: 0, Y: 0}, {X: 10, Y: 0}, {X: 0, Y: 0}, {X: 0, Y: 10}, {X: -10, Y: 10}, {X: 0, Y: 0}},
	} {
		if e := ValidateSimple([]Contour{{Points: points, Closed: true}}); e == nil {
			t.Fatal("retraced contour accepted", points)
		}
	}
}
