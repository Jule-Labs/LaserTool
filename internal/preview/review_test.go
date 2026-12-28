package preview

import (
	"lasertool/internal/artwork"
	"math"
	"testing"
)

func TestReviewOriginalsAndDistinctBounds(t *testing.T) {
	q := request()
	q.Source = ""
	q.Sources = []artwork.Asset{{Name: "square.svg", Format: "svg", Text: `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M10 10 H30 V30 H10 Z"/></svg>`}}
	q.Layout.Layers[0].Operation.Kerf = 2
	q.Layout.Placement = Placement{Mode: "relative", Anchor: "bottom-left", X: 50, Y: 60}
	r, err := Build(q)
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Originals) != 1 || !r.Originals[0].Included || r.Originals[0].GroupID != "part" || r.Originals[0].SourceIndex != 0 {
		t.Fatal(r.Originals)
	}
	b := r.ReviewBounds
	if b.Artwork == nil || *b.Artwork != [4]float64{50, 60, 70, 80} {
		t.Fatal(b.Artwork)
	}
	if b.Output == nil || math.Abs((*b.Output)[0]-49) > 1e-5 || math.Abs((*b.Output)[2]-71) > 1e-5 {
		t.Fatal(b.Output)
	}
	if b.Motion == nil || b.Frame == nil {
		t.Fatal(b)
	}
	// Excluded translated copies cannot change current-position anchoring or motion.
	extra := q.Layout.Layers[0]
	extra.ID = "excluded"
	extra.Include = ptr(false)
	q.Layout.Layers = append(q.Layout.Layers, extra)
	q.Layout.Groups = append(q.Layout.Groups, Group{ID: "excluded-part", Name: "Excluded", LayerID: extra.ID, Items: []Item{item(0)}, DX: 1000})
	after, err := Build(q)
	if err != nil {
		t.Fatal(err)
	}
	if len(after.Originals) != 2 || after.Originals[1].Included || after.ResolvedOffset != r.ResolvedOffset || *after.ReviewBounds.Artwork != *b.Artwork || *after.ReviewBounds.Motion != *b.Motion {
		t.Fatal(after.ReviewBounds)
	}
	if after.Originals[1].Points[0].X-r.Originals[0].Points[0].X != 1000 {
		t.Fatal("wrong excluded placement")
	}
}
func TestReviewOverscanAndFrameStart(t *testing.T) {
	q := request()
	q.Source = ""
	q.Sources = []artwork.Asset{{Name: "square.svg", Format: "svg", Text: `<svg width="100mm" height="100mm" viewBox="0 0 100 100"><path d="M10 10 H30 V30 H10 Z"/></svg>`}}
	q.Layout.Layers[0].Operation.Kind = "fill"
	q.Layout.Layers[0].Operation.Overscan = 5
	q.Layout.Layers[0].Operation.Interval = 1
	q.Layout.Placement = Placement{Mode: "bed", Anchor: "center", X: 200, Y: 200}
	r, err := Build(q)
	if err != nil {
		t.Fatal(err)
	}
	if r.ReviewBounds.Output == nil || r.ReviewBounds.Motion == nil || r.ReviewBounds.Frame == nil {
		t.Fatal(r)
	}
	if (*r.ReviewBounds.Motion)[0] >= (*r.ReviewBounds.Output)[0] || (*r.ReviewBounds.Motion)[2] <= (*r.ReviewBounds.Output)[2] {
		t.Fatal("overscan absent", r.ReviewBounds)
	}
	if (*r.ReviewBounds.Frame)[2] != 200 || (*r.ReviewBounds.Frame)[3] != 200 || (*r.ReviewBounds.Motion)[2] >= 200 {
		t.Fatal("frame start confused with unknown initial job travel", r.ReviewBounds)
	}
	q.Layout.Layers[0].Include = ptr(false)
	r, err = Build(q)
	if err != nil {
		t.Fatal(err)
	}
	if r.ReviewBounds.Artwork != nil || r.ReviewBounds.Output != nil || r.ReviewBounds.Motion != nil || r.ReviewBounds.Frame != nil || len(r.Originals) != 1 {
		t.Fatal(r.ReviewBounds)
	}
}
