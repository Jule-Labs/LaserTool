package preview

import (
	"fmt"
	"lasertool/internal/artwork"
	"math"
	"slices"
)

// Count includes the original execution. Missing repeat settings mean one run.
type Repeat struct {
	Sweep   float64 `json:"sweep,omitempty"`
	Count   int     `json:"count"`
	Seconds float64 `json:"seconds"`
	Air     bool    `json:"air"`
}

func (r *Repeat) runs() int {
	if r == nil {
		return 1
	}
	return r.Count
}
func (r *Repeat) valid() bool {
	return r == nil || r.Count >= 1 && r.Count <= 100 && finite(r.Seconds) && r.Seconds >= 0 && r.Seconds <= 3600 && math.Abs(r.Seconds*1000-math.Round(r.Seconds*1000)) < 1e-7 && (r.Sweep == 0 && (!r.Air || r.Seconds > 0) || r.Sweep >= 1 && r.Sweep <= 100000 && r.Air)
}

type Cooling struct {
	Scope   string  `json:"scope"`
	Seconds float64 `json:"seconds"`
	Air     bool    `json:"air"`
}

// Expand after geometry audits so intentional copies never trigger overlap
// errors. Omit generated connectors and let emit rebuild them from the new end.
func schedule(layout Project, paths []Path, emit func(Path) error) error {
	byLayer := map[string][]Path{}
	for _, p := range paths {
		if !p.connector {
			byLayer[p.LayerID] = append(byLayer[p.LayerID], p)
		}
	}
	var lastID string
	for _, l := range layout.Layers {
		if len(byLayer[l.ID]) > 0 {
			lastID = l.ID
		}
	}
	for run := 1; run <= layout.Repeat.runs(); run++ {
		for _, l := range layout.Layers {
			src := byLayer[l.ID]
			if len(src) == 0 {
				continue
			}
			for cycle := 1; cycle <= l.Repeat.runs(); cycle++ {
				for i, p := range src {
					p.ProgramRun = run
					p.LayerRun = cycle
					if i == len(src)-1 {
						if cycle < l.Repeat.runs() && l.Repeat.Seconds > 0 && l.Repeat.Sweep == 0 {
							p.Cooling = &Cooling{"layer", l.Repeat.Seconds, l.Repeat.Air}
						} else if cycle == l.Repeat.runs() && l.ID == lastID && run < layout.Repeat.runs() && layout.Repeat.Seconds > 0 {
							p.Cooling = &Cooling{"program", layout.Repeat.Seconds, layout.Repeat.Air}
						}
					}
					if err := emit(p); err != nil {
						return err
					}
				}
				// Reverse only the paths in this layer. Rebuild the beam-off
				// links between them rather than sweeping back to the prior layer.
				if cycle < l.Repeat.runs() && l.Repeat.Sweep > 0 {
					for i := len(src) - 1; i >= 0; i-- {
						p := src[i]
						p.Kind = "travel"
						p.Powered = false
						p.Sweep = true
						p.ProgramRun = run
						p.LayerRun = cycle
						p.TravelFeed = l.Repeat.Sweep
						p.Points = slices.Clone(p.Points)
						slices.Reverse(p.Points)
						if i == 0 {
							p.Cooling = &Cooling{"layer", l.Repeat.Seconds, true}
						}
						if err := emit(p); err != nil {
							return err
						}
					}
				}
			}
		}
	}
	return nil
}

func (r *Result) expand(layout Project) error {
	enabled := layout.Repeat.runs() > 1
	air := enabled && layout.Repeat.Air
	for _, l := range layout.Layers {
		if *l.Include && l.Repeat.runs() > 1 {
			enabled = true
			air = air || l.Repeat.Air
		}
	}
	if !enabled {
		return nil
	}
	original := r.Paths
	r.Paths = []Path{}
	r.Stats.Traversals = 0
	r.Stats.LengthMM = 0
	r.Stats.TravelMM = 0
	r.Stats.EstimatedMinutes = 0
	var previous *artwork.Point
	if r.Placement.Mode == "relative" {
		previous = &artwork.Point{X: r.Placement.X, Y: r.Placement.Y}
	}
	points := 0
	appendOne := func(p Path) error {
		points += len(p.Points)
		if points > 500000 || len(r.Paths) >= 20000 {
			return fmt.Errorf("repeat plan exceeds 500,000 points or 20,000 traversals")
		}
		if p.Kind != "travel" {
			r.Stats.Traversals++
		}
		for i, q := range p.Points[1:] {
			d := distance(p.Points[i], q)
			if p.Kind == "travel" {
				f := p.TravelFeed
				if f <= 0 {
					f = 3000
				}
				if p.Sweep {
					r.Stats.SweepSeconds += 60 * d / f
				}
				r.Stats.TravelMM += d
				r.Stats.EstimatedMinutes += d / f
			} else {
				r.Stats.LengthMM += d
				if p.Operation.Speed != nil {
					r.Stats.EstimatedMinutes += d / *p.Operation.Speed
				}
			}
		}
		if p.Cooling != nil {
			r.Stats.CoolingSeconds += p.Cooling.Seconds
			r.Stats.EstimatedMinutes += p.Cooling.Seconds / 60
		}
		r.Paths = append(r.Paths, p)
		previous = &p.Points[len(p.Points)-1]
		return nil
	}
	if air {
		r.Diagnostics = append(r.Diagnostics, Diagnostic{Level: "warning", Code: "cooling-air", Message: "Cooling requests M8/M9. Verify pump mapping and set flow on the machine."})
	}
	return schedule(layout, original, func(p Path) error {
		if previous != nil && distance(*previous, p.Points[0]) > 1e-10 {
			t := p
			t.Kind = "travel"
			t.Closed = false
			t.Powered = false
			if !p.Sweep {
				t.TravelFeed = 0
			}
			t.Cooling = nil
			t.Points = []artwork.Point{*previous, p.Points[0]}
			if err := appendOne(t); err != nil {
				return err
			}
		}
		return appendOne(p)
	})
}
