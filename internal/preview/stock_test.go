package preview

import (
	"lasertool/internal/artwork"
	"testing"
)

func lStock() *Stock {
	return &Stock{Enabled: true, Width: 100, Height: 100, Outline: []artwork.Point{{X: 0, Y: 0}, {X: 100, Y: 0}, {X: 100, Y: 30}, {X: 30, Y: 30}, {X: 30, Y: 100}, {X: 0, Y: 100}}}
}
func TestConcaveStockEntireSegment(t *testing.T) {
	polygon, err := stockPolygon(lStock())
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		a, b artwork.Point
		want bool
	}{
		{artwork.Point{X: 10, Y: 80}, artwork.Point{X: 80, Y: 10}, false},
		{artwork.Point{X: 0, Y: 0}, artwork.Point{X: 100, Y: 0}, true},
		{artwork.Point{X: 10, Y: 50}, artwork.Point{X: 50, Y: 10}, true},
		{artwork.Point{X: 10, Y: 90}, artwork.Point{X: 90, Y: 10}, false},
	} {
		budget := 20000000
		got, err := stockCoversSegment(c.a, c.b, polygon, &budget)
		if err != nil || got != c.want {
			t.Fatal(c, got, err)
		}
	}
	budget := 1
	if _, err := stockCoversSegment(artwork.Point{X: 1, Y: 1}, artwork.Point{X: 2, Y: 2}, polygon, &budget); err == nil {
		t.Fatal("unbounded work")
	}
}
func TestStockPreflightWithCurrentPositionAndConcaveNotch(t *testing.T) {
	q := request()
	q.Source = ""
	q.Sources = []artwork.Asset{{Name: "line.svg", Format: "svg", Text: `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M10 20 L80 90"/></svg>`}}
	q.Layout.Version = 5
	q.Layout.Stock = lStock()
	q.Layout.Layers[0].Operation.Kind = "score"
	for _, placement := range []Placement{{Mode: "bed"}, {Mode: "relative", Anchor: "bottom-left", X: 100, Y: 100}} {
		q.Layout.Placement = placement
		p, err := Build(q)
		if err != nil || p.RehearsalAllowed || !has(p, "outside-stock") {
			t.Fatal(err, p.Diagnostics)
		}
		if len(p.StockOutline) != 7 || p.StockOutline[0].X != p.ResolvedOffset[0] || p.StockOutline[0].Y != p.ResolvedOffset[1] {
			t.Fatal("stock preview must share job coordinates", p.StockOutline)
		}
		if _, err := Encode(p); err == nil {
			t.Fatal("exported invalid stock path")
		}
	}
	q.Layout.Stock.Enabled = false
	p, err := Build(q)
	if err != nil || !p.RehearsalAllowed {
		t.Fatal(err, p.Diagnostics)
	}
	q.Layout.Stock.Enabled = true
	q.Layout.Version = 4
	if _, err := Build(q); err == nil {
		t.Fatal("old format accepted stock outline")
	}
	q.Layout.Version = 5
	q.Layout.Stock.Width = 101
	if _, err := Build(q); err == nil {
		t.Fatal("mismatched envelope")
	}
}
func TestStockContainsCompensatedPaths(t *testing.T) {
	q := ringRequest()
	q.Layout.Version = 5
	q.Layout.Stock = &Stock{Enabled: true, Width: 100, Height: 100, Outline: []artwork.Point{{X: 0, Y: 0}, {X: 100, Y: 0}, {X: 100, Y: 100}, {X: 0, Y: 100}}}
	q.Sources[0].Text = `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M0 0 H100 V100 H0 Z"/></svg>`
	q.Layout.Groups[0].Items = []Item{item(0)}
	q.Layout.Layers[0].Operation.Kerf = .3
	p, err := Build(q)
	if err != nil || p.RehearsalAllowed || !has(p, "outside-stock") {
		t.Fatal(err, p.Diagnostics)
	}
}
