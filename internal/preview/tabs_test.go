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
	for _, tc := range []Tabs{{0, 1}, {65, 1}, {2, 0}, {32, 11}} {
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
