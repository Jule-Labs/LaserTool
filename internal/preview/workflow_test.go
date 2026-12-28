package preview

import (
	"math"
	"strings"
	"testing"
)

func TestCombinedStagesAirAndStock(t *testing.T) {
	q := ringRequest()
	op := &q.Layout.Layers[0].Operation
	op.Kind = "fill-line"
	op.OutlineSpeed = ptr(500.0)
	op.OutlinePower = ptr(5.0)
	op.OutlinePasses = 2
	op.Interval = 2
	op.AirAssist = true
	for _, order := range []string{"fill-first", "outline-first"} {
		op.Order = order
		p, e := Build(q)
		if e != nil || !p.RehearsalAllowed {
			t.Fatal(e, p.Diagnostics)
		}
		first := ""
		for _, path := range p.Paths {
			if path.Powered {
				first = path.Kind
				break
			}
		}
		if order == "fill-first" && first != "fill" || order == "outline-first" && first != "line" {
			t.Fatal(order, first)
		}
		code, e := Encode(p)
		if e != nil || !strings.Contains(code, "M8\n") || !strings.Contains(code, "M9\n") {
			t.Fatal(e, code)
		}
		if _, e = decode(code); e != nil {
			t.Fatal(e)
		}
	}
	q.Layout.Stock = &Stock{Enabled: true, Width: 5, Height: 5}
	p, e := Build(q)
	if e != nil || p.RehearsalAllowed || !has(p, "outside-stock") {
		t.Fatal(e, p.Diagnostics)
	}
}
func TestSVGSourcePaintsUnionVersusExplicitHole(t *testing.T) {
	q := ringRequest()
	q.Sources[0].Text = `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M10 10H90V90H10Z"/><path d="M30 30V70H70V30Z"/></svg>`
	q.Layout.Layers[0].Operation.Kind = "fill"
	q.Layout.Layers[0].Operation.Interval = 1
	for _, rule := range []string{"source", "evenodd"} {
		q.Layout.Layers[0].Operation.FillRule = rule
		p, e := Build(q)
		if e != nil || !p.RehearsalAllowed {
			t.Fatal(e, p.Diagnostics)
		}
		crosses := false
		for _, line := range p.Paths {
			if line.Kind == "fill" {
				a, b := line.Points[0], line.Points[1]
				if a.Y > 40 && a.Y < 60 && a.X < 50 && b.X > 50 {
					crosses = true
				}
			}
		}
		if crosses != (rule == "source") {
			t.Fatal(rule, crosses)
		}
	}
}
func TestCurrentPositionMovesUseAnchorDeltasAndNoParking(t *testing.T) {
	q := ringRequest()
	q.Layout.Placement = Placement{Mode: "relative", Anchor: "bottom-left", X: 10, Y: 10}
	p, e := Build(q)
	if e != nil {
		t.Fatal(e)
	}
	code, e := Encode(p)
	if e != nil {
		t.Fatal(e)
	}
	moves, e := decode(code)
	if e != nil {
		t.Fatal(e)
	}
	expected := []struct{ x, y float64 }{}
	for i, path := range p.Paths {
		if i == 0 {
			first := path.Points[0]
			if math.Hypot(first.X-10, first.Y-10) > 1e-8 {
				expected = append(expected, struct{ x, y float64 }{first.X, first.Y})
			}
		}
		for _, point := range path.Points[1:] {
			expected = append(expected, struct{ x, y float64 }{point.X, point.Y})
		}
	}
	if len(moves) != len(expected) {
		t.Fatal(len(moves), len(expected))
	}
	for i, m := range moves {
		if math.Hypot(m.x+10-expected[i].x, m.y+10-expected[i].y) > 0.000001 {
			t.Fatal(i, m, expected[i])
		}
	}
}
func TestFractionalCurvesEncodeExactlyOneMovePerPlannedSegment(t *testing.T) {
	q := ringRequest()
	q.Sources[0].Text = `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><circle cx="33.333333333" cy="33.333333333" r="12.3456789"/><circle cx="66.666666666" cy="66.666666666" r="9.87654321"/></svg>`
	q.Layout.Placement = Placement{Mode: "relative", Anchor: "bottom-left", X: 10, Y: 10}
	q.Layout.Layers[0].Operation.Kind = "score"
	p, e := Build(q)
	if e != nil || !p.RehearsalAllowed {
		t.Fatal(e, p.Diagnostics)
	}
	code, e := Encode(p)
	if e != nil {
		t.Fatal(e)
	}
	moves, e := decode(code)
	if e != nil {
		t.Fatal(e)
	}
	count := 0
	for _, path := range p.Paths {
		for _, point := range path.Points[1:] {
			if count >= len(moves) {
				t.Fatal("missing move")
			}
			m := moves[count]
			count++
			if math.Hypot(m.x+10-point.X, m.y+10-point.Y) > 0.000001 {
				t.Fatal("output differs from immutable path", count, m, point)
			}
		}
	}
	if count != len(moves) {
		t.Fatal("unplanned redundant move", count, len(moves))
	}
}
