package preview

import (
	"fmt"
	"lasertool/internal/artwork"
	"math"
)

// Width is the commanded beam-off distance measured along the compensated
// path. It is not a prediction of retained material after kerf and heat.
type Tabs struct {
	Count int     `json:"count"`
	Width float64 `json:"width"`
}

func (t Tabs) valid() bool {
	return t.Count >= 1 && t.Count <= 64 && finite(t.Width) && t.Width >= .05 && t.Width <= 50
}

func tabPieces(p Path) ([]Path, error) {
	t := p.Operation.Tabs
	if !p.Closed || len(p.Points) < 4 || p.Operation.Speed == nil || *p.Operation.Speed <= 0 {
		return nil, fmt.Errorf("tabs require closed cutting contours with a valid speed")
	}
	ps := p.Points
	lengths := make([]float64, len(ps))
	for k := 1; k < len(ps); k++ {
		lengths[k] = lengths[k-1] + distance(ps[k-1], ps[k])
	}
	pitch := lengths[len(ps)-1] / float64(t.Count)
	if pitch <= t.Width+.05 {
		return nil, fmt.Errorf("tabs leave insufficient cut length; reduce their count or width")
	}
	// Choose one phase for the whole contour, trying centred first. Keep
	// tab boundaries and interiors away from sharp changes in direction.
	phases := []float64{.5, .375, .625, .25, .75, .125, .875}
	phase := -1.
	for _, fraction := range phases {
		offset := pitch * fraction
		clearance := t.Width/2 + .01
		if min(offset, pitch-offset) < clearance {
			continue
		}
		good := true
		for k := 1; k < len(ps)-1; k++ {
			if math.Abs(math.Remainder(lengths[k]-offset, pitch)) > clearance {
				continue
			}
			a, b, c := ps[k-1], ps[k], ps[k+1]
			if (b.X-a.X)*(c.X-b.X)+(b.Y-a.Y)*(c.Y-b.Y) < .94*distance(a, b)*distance(b, c) {
				good = false
				break
			}
		}
		if good {
			phase = offset
			break
		}
	}
	if phase < 0 {
		return nil, fmt.Errorf("cannot keep tabs clear of corners; change tab count or width")
	}
	// Split in arc-length order. Adjacent spans share the exact same endpoint.
	out := make([]Path, 0, 2*t.Count+1)
	start := ps[0]
	k := 1
	for n := 0; n <= 2*t.Count; n++ {
		end := lengths[len(ps)-1]
		if n < 2*t.Count {
			end = phase + float64(n/2)*pitch + float64(2*(n%2)-1)*t.Width/2
		}
		part := p
		part.Closed = false
		part.Cooling = nil
		part.Points = []artwork.Point{start}
		for k < len(ps) && lengths[k] < end-1e-9 {
			part.Points = append(part.Points, ps[k])
			k++
		}
		if k >= len(ps) {
			return nil, fmt.Errorf("invalid tab endpoint")
		}
		if math.Abs(lengths[k]-end) < 1e-9 {
			start = ps[k]
			k++
		} else {
			a, b := ps[k-1], ps[k]
			u := (end - lengths[k-1]) / (lengths[k] - lengths[k-1])
			start = artwork.Point{X: a.X + u*(b.X-a.X), Y: a.Y + u*(b.Y-a.Y)}
		}
		part.Points = append(part.Points, start)
		if n%2 == 1 {
			part.Tab = true
			part.Kind = "travel"
			part.Powered = false
			part.TravelFeed = *p.Operation.Speed
		}
		out = append(out, part)
	}
	out[len(out)-1].Cooling = p.Cooling
	return out, nil
}

// Preserve closed contours through all topology and release-order audits,
// then split each scheduled pass. Sweeps already run with the beam off.
func (r *Result) applyTabs() error {
	var out []Path
	points := 0
	for i, p := range r.Paths {
		if p.Operation.Tabs == nil || p.Kind == "travel" || p.hole {
			if out != nil {
				out = append(out, p)
			}
			points += len(p.Points)
		} else {
			if out == nil {
				out = append([]Path{}, r.Paths[:i]...)
			}
			parts, err := tabPieces(p)
			if err != nil {
				return fmt.Errorf("%s: %w", p.Name, err)
			}
			for _, part := range parts {
				points += len(part.Points)
				if part.Tab {
					r.Stats.TravelMM += p.Operation.Tabs.Width
					r.Stats.LengthMM -= p.Operation.Tabs.Width
				}
			}
			r.Stats.Traversals += p.Operation.Tabs.Count
			out = append(out, parts...)
		}
		if len(out) > 20000 || points > 500000 {
			return fmt.Errorf("tab plan exceeds path budget; reduce tabs or repeats")
		}
	}
	if out != nil {
		r.Paths = out
	}
	return nil
}
