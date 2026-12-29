package preview

import (
	"encoding/json"
	"fmt"
	"lasertool/internal/artwork"
	"math"
	"os"
	"strings"
	"testing"
)

func testQuadrant(clockwise bool) []artwork.Point {
	points := []artwork.Point{}
	for k := 0; k <= 24; k++ {
		a := math.Pi * float64(k) / 48
		if clockwise {
			a = -a
		}
		points = append(points, artwork.Point{X: 50 + 10*math.Cos(a), Y: 50 + 10*math.Sin(a)})
	}
	return points
}

func TestArcWords(t *testing.T) {
	for _, rel := range []bool{false, true} {
		for _, cw := range []bool{false, true} {
			op := request().Layout.Layers[0].Operation
			p := Path{Kind: "line", Powered: true, Operation: op, Points: testQuadrant(cw)}
			plan := Result{Paths: []Path{p}, RehearsalAllowed: true}
			if rel {
				plan.Placement = Placement{Mode: "relative", X: 60, Y: 50}
			}
			text, r, e := EncodeArcs(plan)
			if e != nil || r.Arcs != 1 || r.Replaced != 24 {
				t.Fatal(e, r, text)
			}
			code, y := "G3", 60
			if cw {
				code, y = "G2", 40
			}
			x := 50
			if rel {
				x -= 60
				y -= 50
			}
			if !strings.Contains(text, fmt.Sprintf("%s X%d Y%d I-10 J0 F1000\n", code, x, y)) {
				t.Fatal(text)
			}
			straight, _ := Encode(plan)
			if strings.Count(straight, "G1 ") != 24 {
				t.Fatal(straight)
			}
			plan.StockOutline = []artwork.Point{{X: 1, Y: 1}}
			_, r, e = EncodeArcs(plan)
			if e != nil || !r.StockFallback || r.Arcs != 0 {
				t.Fatal(r, e)
			}
		}
	}
}
func TestArcRefusals(t *testing.T) {
	ps := testQuadrant(false)
	if _, ok := fitArc([]artwork.Point{ps[0], ps[4], ps[8], ps[12], ps[16], ps[20], ps[24]}); ok {
		t.Fatal("large gaps between points on a perfect circle")
	}
	ps[10].X += .2
	if _, ok := fitArc(ps); ok {
		t.Fatal("off-circle point")
	}
	ps = testQuadrant(false)
	ps[8], ps[9] = ps[9], ps[8]
	if _, ok := fitArc(ps); ok {
		t.Fatal("backtracking")
	}
	if _, ok := nextArc([]artwork.Point{{}, {X: 1}, {X: 2}, {X: 3}, {X: 4}, {X: 5}}); ok {
		t.Fatal("straight")
	}
	p := Path{Kind: "line", Operation: request().Layout.Layers[0].Operation, Points: testQuadrant(true)}
	p.Operation.Kind = "fill"
	plan := Result{Paths: []Path{p, {Kind: "travel", Points: p.Points, TravelFeed: 500, Sweep: true, Cooling: &Cooling{Seconds: 3}}}, RehearsalAllowed: true}
	text, r, e := EncodeArcs(plan)
	if r.Arcs != 0 || e != nil || !strings.Contains(text, "G4 P3\n") || strings.Count(text, "G1 ") != 48 {
		t.Fatal(e, r, text)
	}
	plan.RehearsalAllowed = false
	if _, _, e = EncodeArcs(plan); e == nil {
		t.Fatal("preflight bypass")
	}
}

func TestMoonfoxArcRoundTrip(t *testing.T) {
	var req Request
	data, e := os.ReadFile("../grbl/testdata/moonfox.json")
	if e != nil {
		t.Fatal(e)
	}
	if e = json.Unmarshal(data, &req); e != nil {
		t.Fatal(e)
	}
	svg, e := os.ReadFile("../../examples/Moonfox.svg")
	if e != nil {
		t.Fatal(e)
	}
	req.Sources[0].Text = string(svg)
	for _, mode := range []string{"bed", "relative"} {
		req.Layout.Placement.Mode = mode
		if mode == "relative" {
			req.Layout.Placement.X = 150
			req.Layout.Placement.Y = 150
		}
		plan, e := Build(req)
		if e != nil {
			t.Fatal(e)
		}
		linear, e := Encode(plan)
		if e != nil {
			t.Fatal(e, plan.Diagnostics)
		}
		fitted, report, e := EncodeArcs(plan)
		if e != nil || report.Arcs < 10 || len(fitted) >= len(linear)/2 {
			t.Fatal(report, e)
		}
		t.Log(mode, len(linear), len(fitted), report)
		// Read the two programs independently. Match every process boundary and
		// compare samples of each emitted arc with the original sequence of moves.
		decode := func(text string) ([]string, []artwork.Point) {
			x, y := 0., 0.
			if mode == "relative" {
				x, y = 150, 150
			}
			var blocks []string
			var points []artwork.Point
			for _, l := range strings.Split(text, "\n") {
				if l == "" || strings.HasPrefix(l, "(") {
					continue
				}
				var a, b float64
				var g int
				if n, _ := fmt.Sscanf(l, "G%d X%f Y%f", &g, &a, &b); n == 3 {
					if mode == "relative" {
						x += a
						y += b
					} else {
						x, y = a, b
					}
				}
				blocks = append(blocks, l)
				points = append(points, artwork.Point{X: x, Y: y})
			}
			return blocks, points
		}
		straight, ps := decode(linear)
		blocks, ends := decode(fitted)
		k := 0
		for h, l := range blocks {
			if k >= len(ps) {
				t.Fatal(l)
			}
			var i, j, x, y, f float64
			var g int
			if n, _ := fmt.Sscanf(l, "G%d X%f Y%f I%f J%f F%f", &g, &x, &y, &i, &j, &f); n != 6 {
				if l != straight[k] {
					t.Fatal(l, straight[k])
				}
				k++
				continue
			}
			if (g != 2 && g != 3) || f != 2400 {
				t.Fatal(l)
			}
			cx, cy := ps[k-1].X+i, ps[k-1].Y+j
			r := math.Hypot(i, j)
			end := ends[h]
			if math.Abs(math.Hypot(end.X-cx, end.Y-cy)-r) > .000004 {
				t.Fatal(l)
			}
			start := k - 1
			for ; k < len(ps); k++ {
				if !strings.HasPrefix(straight[k], "G1 ") {
					t.Fatal(l, straight[k])
				}
				if math.Hypot(ps[k].X-end.X, ps[k].Y-end.Y) < 1e-6 {
					break
				}
			}
			if k == len(ps) {
				t.Fatal("missing endpoint")
			}
			a := math.Atan2(-j, -i)
			sweep := math.Remainder(math.Atan2(end.Y-cy, end.X-cx)-a, 2*math.Pi)
			if (sweep < 0) != (g == 2) || math.Abs(sweep) > math.Pi/2+.00001 {
				t.Fatal(l, sweep)
			}
			for u := 0; u <= 200; u++ {
				theta := a + sweep*float64(u)/200
				qx, qy := cx+r*math.Cos(theta), cy+r*math.Sin(theta)
				best := math.Inf(1)
				for z := start; z < k; z++ {
					dx, dy := ps[z+1].X-ps[z].X, ps[z+1].Y-ps[z].Y
					rx, ry := qx-ps[z].X, qy-ps[z].Y
					frac := min(1., max(0., (rx*dx+ry*dy)/(dx*dx+dy*dy)))
					best = min(best, math.Hypot(rx-frac*dx, ry-frac*dy))
				}
				if best > .015 {
					t.Fatal(l, best)
				}
			}
			k++
		}
		if k != len(ps) {
			t.Fatal("lost lines")
		}
	}
}

func TestClosedCirclePassesAndCorner(t *testing.T) {
	op := request().Layout.Layers[0].Operation
	ps := make([]artwork.Point, 97)
	for k := range ps {
		a := 2 * math.Pi * float64(k) / 96
		ps[k] = artwork.Point{X: 50 + 10*math.Cos(a), Y: 50 + 10*math.Sin(a)}
	}
	p := Path{Kind: "line", Operation: op, Closed: true, Points: ps, Powered: true}
	plan := Result{Paths: []Path{p, p}, RehearsalAllowed: true}
	text, r, e := EncodeArcs(plan)
	if e != nil || r.Arcs != 8 || r.Replaced != 192 || strings.Count(text, "M4 S100\n") != 2 || strings.Count(text, "G3 X60 Y50 ") != 2 {
		t.Fatal(e, r, text)
	}
	// The final vertical stroke must remain a straight move after the arc.
	p.Points = append(testQuadrant(false), artwork.Point{X: 50, Y: 65})
	p.Closed = false
	p.Powered = false
	p.Operation.Power = ptr(0.)
	plan.Paths = []Path{p}
	text, r, e = EncodeArcs(plan)
	if e != nil || r.Arcs != 1 || strings.Contains(text, "\nM4 ") || !strings.Contains(text, "G1 X50 Y65 F1000\n") {
		t.Fatal(e, r, text)
	}
}
