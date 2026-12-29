package preview

import (
	"math"
	"strings"
	"testing"
)

func TestTabsRemainOffAcrossRuns(t *testing.T) {
	for _, reverse := range []bool{false, true} {
		q := ringRequest()
		l := &q.Layout.Layers[0]
		l.Operation.ReverseCut = reverse
		l.Operation.Kerf = .2
		l.Operation.Passes = 2
		l.Operation.Tabs = &Tabs{Count: 4, Width: 1}
		l.Repeat = &Repeat{Count: 2, Seconds: 3, Air: true, Sweep: 600}
		q.Layout.Repeat = &Repeat{Count: 2, Seconds: 4}
		r, e := Build(q)
		if e != nil || !r.RehearsalAllowed {
			t.Fatal(e, r.Diagnostics)
		}
		tabs, holes, waits := 0, 0, 0
		for i, p := range r.Paths {
			if p.Cooling != nil {
				waits++
			}
			if p.Closed && p.Kind == "line" && p.SourceIndex == 1 {
				holes++
			}
			if !p.Tab {
				continue
			}
			tabs++
			if p.SourceIndex != 0 || p.Kind != "travel" || p.Powered || p.Closed || p.Sweep || p.TravelFeed != 1000 ||
				len(p.Points) != 2 || math.Abs(distance(p.Points[0], p.Points[1])-1) > 1e-8 || p.Points[0] != r.Paths[i-1].Points[len(r.Paths[i-1].Points)-1] || p.Points[1] != r.Paths[i+1].Points[0] {
				t.Fatal(p)
			}
		}
		if tabs != 32 || holes != 8 || waits != 3 {
			t.Fatal(tabs, holes, waits)
		}
		text, e := Encode(r)
		if e != nil || strings.Count(text, "M5 S0\nG1 ") < tabs {
			t.Fatal(e, text)
		}
	}
}
func TestTabsRejectInvalid(t *testing.T) {
	for _, tc := range []Tabs{{Count: 0, Width: 1}, {Count: 65, Width: 1}, {Count: 2, Width: 0}, {Count: 32, Width: 11}} {
		q := ringRequest()
		q.Layout.Layers[0].Operation.Tabs = &tc
		if r, e := Build(q); e == nil && r.RehearsalAllowed {
			t.Fatal(tc)
		}
	}
	q := request()
	q.Layout.Layers[0].Operation.Tabs = &Tabs{Count: 2, Width: 1}
	if r, e := Build(q); e == nil && r.RehearsalAllowed {
		t.Fatal("open tab path")
	}
}

func TestManualGapPositions(t *testing.T) {
	for _, reverse := range []bool{false, true} {
		q := ringRequest()
		op := &q.Layout.Layers[0].Operation
		op.ReverseCut = reverse
		op.Passes = 2
		op.Tabs = &Tabs{Count: 2, Width: 1, Positions: []float64{10, 60}}
		r, e := Build(q)
		if e != nil || !r.RehearsalAllowed {
			t.Fatal(e, r.Diagnostics)
		}
		var along float64
		gaps := 0
		for _, p := range r.Paths {
			if p.Hole || p.Kind == "travel" && !p.Tab {
				continue
			}
			if p.Tab {
				if math.Abs(along+.5-([]float64{32, 192, 352, 512})[gaps]) > 1e-6 || p.Powered {
					t.Fatal(along, p)
				}
				gaps++
			}
			for j := 1; j < len(p.Points); j++ {
				along += distance(p.Points[j-1], p.Points[j])
			}
		}
		if gaps != 4 {
			t.Fatal(gaps)
		}
		for _, bad := range [][]float64{{25, 60}, {.01, 60}, {45, 45.1}, {60, 55}, {0, 100}, {10}} {
			op.Tabs.Positions = bad
			if x, err := Build(q); err == nil && x.RehearsalAllowed {
				t.Fatal("unsafe placement accepted", bad)
			}
		}
	}
}
