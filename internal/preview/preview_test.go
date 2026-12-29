package preview

import (
	"encoding/json"
	"lasertool/internal/artwork"
	"math"
	"os"
	"strings"
	"testing"
)

const source = "0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n10\n20\n20\n11\n30\n21\n20\n0\nENDSEC\n0\nEOF\n"

func ptr[T any](v T) *T   { return &v }
func item(index int) Item { return Item{Index: index, Matrix: []float64{1, 0, 0, 1}} }
func request() Request {
	return Request{Source: source, Layout: Project{Version: 3, Layers: []Layer{{ID: "cut", Name: "Cut", Color: "#8ed6b0", Visible: ptr(true), Locked: ptr(false), Include: ptr(true), Operation: Operation{Kind: "cut", Speed: ptr(1000.0), Power: ptr(10.0), Passes: 1, FillRule: "source", Interval: .1}}}, Groups: []Group{{ID: "part", Name: "Part", LayerID: "cut", Items: []Item{item(0)}}}}}
}
func has(r Result, code string) bool {
	for _, d := range r.Diagnostics {
		if d.Code == code {
			return true
		}
	}
	return false
}
func TestSourceTransformsAndIdentity(t *testing.T) {
	q := request()
	q.Layout.Groups[0].Items[0] = Item{Index: 0, DX: 60, Matrix: []float64{0, 1, -1, 0}}
	r, e := Build(q)
	if e != nil {
		t.Fatal(e)
	}
	if r.HardwareEnabled || r.ExecutionAllowed || !r.RehearsalAllowed {
		t.Fatal(r)
	}
	p := r.Paths[0].Points
	if p[0].X != 40 || p[0].Y != 10 || p[1].X != 40 || p[1].Y != 30 || r.Stats.LengthMM != 20 {
		t.Fatal(p, r.Stats)
	}
	again, _ := Build(q)
	if again.ID != r.ID {
		t.Fatal("unstable identity")
	}
	q.Layout.Layers[0].Operation.Power = ptr(11.0)
	changed, _ := Build(q)
	if changed.ID == r.ID {
		t.Fatal("settings did not invalidate identity")
	}
}
func TestInclusionIndependentOfVisibilityAndLocks(t *testing.T) {
	q := request()
	q.Layout.Layers[0].Visible = ptr(false)
	q.Layout.Layers[0].Locked = ptr(true)
	r, e := Build(q)
	if e != nil || len(r.Paths) != 1 || !has(r, "hidden-included") {
		t.Fatal(r, e)
	}
	q.Layout.Layers[0].Include = ptr(false)
	r, e = Build(q)
	if e != nil || len(r.Paths) != 0 || r.RehearsalAllowed || !has(r, "empty") {
		t.Fatal(r, e)
	}
}
func TestValidationAndDiagnostics(t *testing.T) {
	q := request()
	q.Layout.Layers[0].Operation.Kind = "unassigned"
	q.Layout.Layers[0].Operation.Speed = nil
	q.Layout.Layers[0].Operation.Power = nil
	q.Layout.Groups[0].DX = 500
	r, e := Build(q)
	if e != nil || r.RehearsalAllowed || !has(r, "unassigned") || !has(r, "missing-settings") || !has(r, "outside-bed") || !has(r, "open-endpoints") {
		t.Fatal(r, e)
	}
	for _, mutate := range []func(*Request){func(q *Request) { q.Layout.Groups[0].Items[0].Index = 2 }, func(q *Request) { q.Layout.Groups[0].Items[0].Matrix = nil }, func(q *Request) { q.Layout.Groups[0].DX = math.Inf(1) }, func(q *Request) { q.Layout.Layers[0].Include = nil }, func(q *Request) { q.Layout.Layers[0].Operation.Passes = 101 }, func(q *Request) { q.Layout.Layers[0].Operation.Power = ptr(101.0) }} {
		q = request()
		mutate(&q)
		if _, e = Build(q); e == nil {
			t.Fatal("invalid request accepted")
		}
	}
}
func TestPassesOrderAndDuplicateExposure(t *testing.T) {
	q := request()
	q.Layout.Layers[0].Operation.Passes = 2
	q.Layout.Groups = append(q.Layout.Groups, Group{ID: "copy", Name: "Copy", LayerID: "cut", Items: []Item{item(0)}})
	r, e := Build(q)
	if e != nil || r.Stats.Traversals != 4 || r.Stats.Outlines != 2 || r.Stats.LengthMM != 80 || !has(r, "duplicate-outlines") {
		t.Fatal(r, e)
	}
	if r.Paths[0].Pass != 1 || r.Paths[2].Pass != 2 || r.Paths[4].GroupID != "copy" {
		t.Fatal("wrong sequence")
	}
}
func TestPreviewBudgetRejectsWholeResult(t *testing.T) {
	q := request()
	q.Layout.Groups[0].Items = make([]Item, 10000)
	for i := range q.Layout.Groups[0].Items {
		q.Layout.Groups[0].Items[i] = item(0)
	}
	q.Layout.Layers[0].Operation.Passes = 100
	r, e := Build(q)
	if e == nil || !strings.Contains(e.Error(), "preview exceeds") || len(r.Paths) != 0 {
		t.Fatal("partial or unbounded preview", e)
	}
}
func TestPanelRetainsGapUntilRepair(t *testing.T) {
	b, e := os.ReadFile("../../tests/fixtures/artwork/panels.dxf")
	if e != nil {
		t.Fatal(e)
	}
	q := request()
	q.Source = string(b)
	q.Layout.Groups[0].Items = nil
	for i := 0; i < 30; i++ {
		q.Layout.Groups[0].Items = append(q.Layout.Groups[0].Items, item(i))
	}
	r, e := Build(q)
	if e != nil || r.Stats.Outlines != 30 || !has(r, "open-endpoints") {
		t.Fatal(e, r.Stats, r.Diagnostics)
	}
	encoded, e := json.Marshal(r)
	if e != nil || len(encoded) < 1000 {
		t.Fatal(e)
	}
	q.Layout.Groups[0].RepairTolerance = .001
	r, e = Build(q)
	if e != nil || !has(r, "explicit-repair") || has(r, "open-endpoints") {
		t.Fatal(e, r.Diagnostics)
	}
}

func TestPanelCompensatedCutAfterExplicitRepair(t *testing.T) {
	b, e := os.ReadFile("../../tests/fixtures/artwork/panels.dxf")
	if e != nil {
		t.Fatal(e)
	}
	doc, e := artwork.ParseAssets([]artwork.Asset{{Name: "panels.dxf", Format: "dxf", Text: string(b)}})
	if e != nil {
		t.Fatal(e)
	}
	q := request()
	q.Source = string(b)
	g := &q.Layout.Groups[0]
	g.Items = nil
	minX, minY := math.Inf(1), math.Inf(1)
	for _, i := range []int{24, 25, 26, 27, 28, 29} {
		g.Items = append(g.Items, item(i))
		for _, p := range doc.Paths[i].Points {
			minX = math.Min(minX, p.X)
			minY = math.Min(minY, p.Y)
		}
	}
	g.DX = 10 - minX
	g.DY = 10 - minY
	q.Layout.Layers[0].Operation.Kerf = .3
	before, e := Build(q)
	if e != nil || before.RehearsalAllowed || !has(before, "open-endpoints") {
		t.Fatal(e, before.Diagnostics)
	}
	g.RepairTolerance = .001
	after, e := Build(q)
	if e != nil || !after.RehearsalAllowed || !has(after, "explicit-repair") || has(after, "kerf") || after.ID == before.ID {
		t.Fatal(e, after.Diagnostics)
	}
	if _, e := Encode(after); e != nil {
		t.Fatal(e)
	}
}
func ringRequest() Request {
	q := request()
	q.Source = ""
	q.Sources = []artwork.Asset{{Name: "ring.svg", Format: "svg", Text: `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path fill-rule="evenodd" d="M10 10H90V90H10Z M30 30H70V70H30Z"/></svg>`}}
	q.Layout.Groups[0].Items = []Item{item(0), item(1)}
	return q
}
func TestInnerFirstKerfAndFillHole(t *testing.T) {
	q := ringRequest()
	r, e := Build(q)
	if e != nil || !r.RehearsalAllowed || r.Paths[0].SourceIndex != 1 {
		t.Fatal(e, r.Diagnostics)
	}
	q.Layout.Layers[0].Operation.Kerf = .2
	r, e = Build(q)
	if e != nil || !r.RehearsalAllowed || math.Abs(r.Bounds[0]-9.9) > 1e-8 || math.Abs(r.Bounds[2]-90.1) > 1e-8 {
		t.Fatal(e, r.Bounds, r.Diagnostics)
	}
	q = ringRequest()
	q.Layout.Layers[0].Operation.Kind = "fill"
	q.Layout.Layers[0].Operation.Interval = 1
	q.Layout.Layers[0].Operation.Overscan = 2
	r, e = Build(q)
	if e != nil || !r.RehearsalAllowed {
		t.Fatal(e, r.Diagnostics)
	}
	for _, p := range r.Paths {
		if p.Kind != "fill" {
			if p.Powered {
				t.Fatal("powered travel")
			}
			continue
		}
		a, b := p.Points[0], p.Points[1]
		if a.Y > 30 && a.Y < 70 && a.X < 70 && b.X > 30 {
			t.Fatal("hole filled", p)
		}
	}
	q.Layout.Layers[0].Operation.Overscan = 20
	r, e = Build(q)
	if e != nil || !has(r, "outside-bed") || r.RehearsalAllowed {
		t.Fatal(e, r.Diagnostics)
	}
}

func TestRelativeAnchorsFrameAndDisabledLayers(t *testing.T) {
	for anchor, fraction := range map[string][2]float64{"bottom-left": {0, 0}, "bottom": {.5, 0}, "bottom-right": {1, 0}, "left": {0, .5}, "center": {.5, .5}, "right": {1, .5}, "top-left": {0, 1}, "top": {.5, 1}, "top-right": {1, 1}} {
		q := ringRequest()
		q.Layout.Placement = Placement{Mode: "relative", Anchor: anchor, X: 200, Y: 200}
		// Excluded distant artwork must not move the placement anchor.
		layer := q.Layout.Layers[0]
		layer.ID = "excluded"
		layer.Include = ptr(false)
		q.Layout.Layers = append(q.Layout.Layers, layer)
		q.Layout.Groups = append(q.Layout.Groups, Group{ID: "distant", Name: "Distant", LayerID: "excluded", DX: 1000, Items: []Item{item(0)}})
		r, e := Build(q)
		if e != nil || !r.RehearsalAllowed {
			t.Fatal(anchor, e, r.Diagnostics)
		}
		if math.Abs(r.Bounds[0]+fraction[0]*(r.Bounds[2]-r.Bounds[0])-200) > 1e-8 || math.Abs(r.Bounds[1]+fraction[1]*(r.Bounds[3]-r.Bounds[1])-200) > 1e-8 {
			t.Fatal(anchor, r.Bounds)
		}
		if r.Frame[0] != (artwork.Point{X: 200, Y: 200}) || r.Frame[0] != r.Frame[len(r.Frame)-1] {
			t.Fatal(r.Frame)
		}
		code, e := EncodeFrame(r)
		if e != nil {
			t.Fatal(e)
		}
		moves, e := decode(code)
		if e != nil {
			t.Fatal(e)
		}
		for _, m := range moves {
			if m.power != 0 || !m.rapid {
				t.Fatal("powered frame", m)
			}
		}
		if len(moves) != len(r.Frame)-1 {
			t.Fatal("frame and export differ")
		}
	}
	q := ringRequest()
	q.Layout.Placement = Placement{Mode: "bed", Anchor: "center", X: -1, Y: 200}
	r, e := Build(q)
	if e != nil || r.RehearsalAllowed || !has(r, "frame-head-outside") {
		t.Fatal(e, r.Diagnostics)
	}
}

func TestMagnifiedCurvesRetainPhysicalTolerance(t *testing.T) {
	q := request()
	q.Source = ""
	q.Sources = []artwork.Asset{{Name: "circle.svg", Format: "svg", Text: `<svg width="10mm" height="10mm" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>`}}
	q.Layout.Groups[0].Items[0].Matrix = []float64{20, 0, 0, 20}
	r, e := Build(q)
	if e != nil || !r.RehearsalAllowed {
		t.Fatal(e, r.Diagnostics)
	}
	for _, p := range r.Paths {
		if p.Kind == "travel" {
			continue
		}
		for i := 1; i < len(p.Points); i++ {
			a, b := p.Points[i-1], p.Points[i]
			mid := artwork.Point{X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2}
			error := 80 - math.Hypot(mid.X-100, mid.Y-100)
			if error > artwork.Tolerance+1e-8 {
				t.Fatal("magnified sagitta", error)
			}
		}
	}
}

func TestWarnsWhenOuterCutPrecedesInnerLayer(t *testing.T) {
	q := ringRequest()
	q.Layout.Groups[0].Items = []Item{item(0)}
	layer := q.Layout.Layers[0]
	layer.ID = "engrave"
	layer.Operation.Kind = "score"
	q.Layout.Layers = append(q.Layout.Layers, layer)
	q.Layout.Groups = append(q.Layout.Groups, Group{ID: "inner", Name: "Inner", LayerID: "engrave", Items: []Item{item(1)}})
	r, e := Build(q)
	if e != nil || !has(r, "layer-order") {
		t.Fatal(e, r.Diagnostics)
	}
	q.Layout.Layers[0], q.Layout.Layers[1] = q.Layout.Layers[1], q.Layout.Layers[0]
	r, e = Build(q)
	if e != nil || has(r, "layer-order") {
		t.Fatal(e, r.Diagnostics)
	}
}

func TestIndependentSVGShapesPreservePaintSemantics(t *testing.T) {
	q := ringRequest()
	q.Sources[0].Text = `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M10 10H90V90H10Z"/><path d="M30 30V70H70V30Z"/></svg>`
	q.Layout.Layers[0].Operation.Kind = "fill"
	r, e := Build(q)
	if e != nil || !r.RehearsalAllowed || has(r, "fill") {
		t.Fatal("separate SVG paints failed", e, r.Diagnostics)
	}
	q.Layout.Layers[0].Operation.FillRule = "evenodd"
	r, e = Build(q)
	if e != nil || !r.RehearsalAllowed {
		t.Fatal(e, r.Diagnostics)
	}
}

func TestMachineField(t *testing.T) {
	q := request()
	q.Field = &Field{25, 25}
	r, err := Build(q)
	if err != nil || !has(r, "outside-bed") || r.RehearsalAllowed {
		t.Fatal(r, err)
	}
	q.Field.Width = 98.9
	if r, err = Build(q); err != nil || !r.RehearsalAllowed {
		t.Fatal(r, err)
	}
	q.Field.Height = 0
	if _, err = Build(q); err == nil {
		t.Fatal("accepted empty field")
	}
}

func TestKerfSidesAndTravel(t *testing.T) {
	for _, tc := range []struct {
		side               string
		width, outer, hole float64
	}{
		{"", .2, 9.9, 30.1}, {"", -.2, 10.1, 29.9}, {"outside", .2, 9.9, 29.9}, {"inside", .2, 10.1, 30.1},
	} {
		q := ringRequest()
		op := &q.Layout.Layers[0].Operation
		op.KerfSide, op.Kerf = tc.side, tc.width
		r, e := Build(q)
		if e != nil || !r.RehearsalAllowed || len(r.Paths) != 3 || r.Paths[0].SourceIndex != 1 {
			t.Fatal(tc, e, r.Diagnostics)
		}
		op.ReverseCut = true
		rev, e := Build(q)
		if e != nil || !rev.RehearsalAllowed || rev.ID == r.ID || len(rev.Paths) != 3 {
			t.Fatal(tc, e, rev.Diagnostics)
		}
		for i, path := range r.Paths {
			if path.Kind == "travel" {
				continue
			}
			minX := math.Inf(1)
			for j, p := range path.Points {
				minX = math.Min(p.X, minX)
				if p != rev.Paths[i].Points[len(path.Points)-1-j] {
					t.Fatal("travel changed geometry", tc)
				}
			}
			if math.Abs(minX-[]float64{tc.hole, 0, tc.outer}[i]) > 1e-6 {
				t.Fatal(tc, minX)
			}
		}
	}
}
func TestInvalidCutSide(t *testing.T) {
	for _, tc := range []struct {
		kind, side string
		width      float64
	}{{"cut", "unknown", .2}, {"score", "inside", .2}, {"cut", "outside", -.2}, {"cut", "inside", 0}} {
		q := ringRequest()
		op := &q.Layout.Layers[0].Operation
		op.Kind, op.KerfSide, op.Kerf = tc.kind, tc.side, tc.width
		if r, e := Build(q); e == nil && r.RehearsalAllowed {
			t.Fatal(tc)
		}
	}
	q := request()
	op := &q.Layout.Layers[0].Operation
	op.KerfSide, op.Kerf = "outside", .2
	if r, e := Build(q); e == nil && r.RehearsalAllowed {
		t.Fatal("open outline accepted")
	}
}
