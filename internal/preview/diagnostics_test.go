package preview

import (
	"lasertool/internal/artwork"
	"testing"
)

func diagnostics(r Result, code string) []Diagnostic {
	var out []Diagnostic
	for _, d := range r.Diagnostics {
		if d.Code == code {
			out = append(out, d)
		}
	}
	return out
}
func TestDiagnosticCoordinatesAndStableReferences(t *testing.T) {
	q := request()
	q.Layout.Groups[0].DX = 300
	q.Layout.Groups[0].DY = 200
	q.Layout.Placement = Placement{Mode: "relative", Anchor: "bottom-left", X: 50, Y: 60}
	r, err := Build(q)
	if err != nil {
		t.Fatal(err)
	}
	ds := diagnostics(r, "open-endpoints")
	if len(ds) != 1 {
		t.Fatal(ds)
	}
	target := ds[0].Target
	if target == nil || target.GroupID != "part" || target.LayerID != "cut" || target.Setting != "repair" || len(target.SourceIndices) != 1 || target.SourceIndices[0] != 0 {
		t.Fatal(target)
	}
	if len(target.Points) != 2 || target.Points[0] != (artwork.Point{X: 50, Y: 60}) || target.Points[1] != (artwork.Point{X: 70, Y: 60}) {
		t.Fatal(target.Points)
	}
	if target.Points[0].X-r.ResolvedOffset[0] != 310 || target.Points[0].Y-r.ResolvedOffset[1] != 220 {
		t.Fatal("editor coordinates lost", r.ResolvedOffset)
	}
	if r.HardwareEnabled || r.ExecutionAllowed {
		t.Fatal("hardware gate changed")
	}
}
func TestSameNamedPartsRetainSeparateDiagnostics(t *testing.T) {
	q := request()
	q.Layout.Groups = append(q.Layout.Groups, Group{ID: "other", Name: "Part", LayerID: "cut", Items: []Item{item(0)}})
	r, err := Build(q)
	if err != nil {
		t.Fatal(err)
	}
	gaps := diagnostics(r, "open-endpoints")
	duplicates := diagnostics(r, "duplicate-outlines")
	if len(gaps) != 2 || gaps[0].Target.GroupID == gaps[1].Target.GroupID || len(duplicates) != 1 || duplicates[0].Target.GroupID != "other" || duplicates[0].Target.SourceIndices[0] != 0 {
		t.Fatal(gaps, duplicates)
	}
}
func TestBoundaryDiagnosticsPerPartAndConcaveCrossing(t *testing.T) {
	q := request()
	q.Source = ""
	q.Sources = []artwork.Asset{{Name: "line.svg", Format: "svg", Text: `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M10 20 L80 90"/></svg>`}}
	q.Layout.Version = 5
	q.Layout.Stock = lStock()
	q.Layout.Layers[0].Operation.Kind = "score"
	q.Layout.Layers[0].Operation.Passes = 3
	q.Layout.Groups = append(q.Layout.Groups, Group{ID: "second", Name: "Part", LayerID: "cut", Items: []Item{item(0)}, DX: 1})
	r, err := Build(q)
	if err != nil {
		t.Fatal(err)
	}
	ds := diagnostics(r, "outside-stock")
	if len(ds) != 2 || ds[0].Target.GroupID == ds[1].Target.GroupID {
		t.Fatal(ds)
	}
	for _, d := range ds {
		if len(d.Target.Points) != 2 || distance(d.Target.Points[0], d.Target.Points[1]) < 90 || d.Target.Setting != "stock" {
			t.Fatal(d.Target)
		}
	}
	if r.RehearsalAllowed {
		t.Fatal("outside stock permitted")
	}
	// Bed violations also retain separate targets and do not multiply with passes.
	q.Layout.Groups[0].DX = 500
	q.Layout.Groups[1].DX = 600
	r, err = Build(q)
	if err != nil {
		t.Fatal(err)
	}
	if len(diagnostics(r, "outside-bed")) != 2 {
		t.Fatal(r.Diagnostics)
	}
}
func TestSettingsAndExcludedLayerTargets(t *testing.T) {
	q := request()
	q.Layout.Layers[0].Operation.Kind = "unassigned"
	q.Layout.Layers[0].Operation.Speed = nil
	q.Layout.Layers[0].Visible = ptr(false)
	r, err := Build(q)
	if err != nil {
		t.Fatal(err)
	}
	for _, code := range []string{"unassigned", "missing-settings"} {
		d := diagnostics(r, code)
		if len(d) != 1 || d[0].Target.LayerID != "cut" || d[0].Target.Setting != "operation" {
			t.Fatal(d)
		}
	}
	if diagnostics(r, "hidden-included")[0].Target.Setting != "layers" {
		t.Fatal(r.Diagnostics)
	}
	q.Layout.Layers[0].Include = ptr(false)
	r, err = Build(q)
	if err != nil {
		t.Fatal(err)
	}
	ds := diagnostics(r, "excluded-layer")
	if len(ds) != 1 || ds[0].Target.LayerID != "cut" || len(r.Paths) != 0 || r.RehearsalAllowed {
		t.Fatal(r)
	}
}
