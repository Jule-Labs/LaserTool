package preview

import "lasertool/internal/artwork"

// Review geometry is immutable source geometry, before repair, fill or kerf.
// Excluded artwork is contextual only and never contributes to motion bounds.
type OriginalPath struct {
	LayerID     string          `json:"layerId"`
	GroupID     string          `json:"groupId"`
	SourceIndex int             `json:"sourceIndex"`
	Included    bool            `json:"included"`
	Points      []artwork.Point `json:"points"`
}
type ReviewBounds struct {
	Artwork *[4]float64 `json:"artwork"`
	Output  *[4]float64 `json:"output"`
	Motion  *[4]float64 `json:"motion"`
	Frame   *[4]float64 `json:"frame"`
}

func extendBounds(b **[4]float64, p artwork.Point) {
	if *b == nil {
		*b = &[4]float64{p.X, p.Y, p.X, p.Y}
		return
	}
	(*b)[0] = min((*b)[0], p.X)
	(*b)[1] = min((*b)[1], p.Y)
	(*b)[2] = max((*b)[2], p.X)
	(*b)[3] = max((*b)[3], p.Y)
}
func (r *Result) review(req Request, doc *artwork.Document) {
	included := map[string]bool{}
	for _, l := range req.Layout.Layers {
		included[l.ID] = *l.Include
	}
	r.Originals = []OriginalPath{}
	for _, g := range req.Layout.Groups {
		for _, item := range g.Items {
			p := OriginalPath{LayerID: g.LayerID, GroupID: g.ID, SourceIndex: item.Index, Included: included[g.LayerID]}
			for _, q := range doc.Paths[item.Index].Points {
				v := transform(q, g, item)
				v.X += r.ResolvedOffset[0]
				v.Y += r.ResolvedOffset[1]
				p.Points = append(p.Points, v)
				if p.Included {
					extendBounds(&r.ReviewBounds.Artwork, v)
				}
			}
			r.Originals = append(r.Originals, p)
		}
	}
	for _, p := range r.Paths {
		for _, q := range p.Points {
			extendBounds(&r.ReviewBounds.Motion, q)
			if p.Kind != "travel" {
				extendBounds(&r.ReviewBounds.Output, q)
			}
		}
	}
	for _, q := range r.Frame {
		extendBounds(&r.ReviewBounds.Frame, q)
	}
}
