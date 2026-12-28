package preview

import (
	"fmt"
	"lasertool/internal/artwork"
	"lasertool/internal/geometry"
	"math"
	"sort"
)

func stockPolygon(s *Stock) ([]artwork.Point, error) {
	if s.Outline == nil {
		return nil, nil
	}
	if len(s.Outline) < 3 || len(s.Outline) > 64 {
		return nil, fmt.Errorf("stock outline requires 3–64 vertices")
	}
	minX, minY, maxX, maxY := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for i, p := range s.Outline {
		if !coordinate(p.X) || !coordinate(p.Y) || geometry.Distance(p, s.Outline[(i+1)%len(s.Outline)]) < 1e-7 {
			return nil, fmt.Errorf("invalid or repeated stock vertex")
		}
		minX = math.Min(minX, p.X)
		minY = math.Min(minY, p.Y)
		maxX = math.Max(maxX, p.X)
		maxY = math.Max(maxY, p.Y)
	}
	if math.Abs(minX) > 1e-8 || math.Abs(minY) > 1e-8 || math.Abs(maxX-s.Width) > 1e-8 || math.Abs(maxY-s.Height) > 1e-8 {
		return nil, fmt.Errorf("stock outline does not match envelope")
	}
	polygon := append(append([]artwork.Point{}, s.Outline...), s.Outline[0])
	if err := geometry.ValidateSimple([]geometry.Contour{{Points: polygon, Closed: true}}); err != nil {
		return nil, fmt.Errorf("invalid stock outline: %w", err)
	}
	return polygon, nil
}

// A concave stock boundary may be crossed even when both endpoints lie inside.
// Split the segment at boundary intersections, then classify every interval.
// A shared budget bounds worst-case work across the complete plan.
func stockCoversSegment(a, b artwork.Point, polygon []artwork.Point, budget *int) (bool, error) {
	inside := func(p artwork.Point) (bool, error) {
		*budget -= len(polygon) - 1
		if *budget < 0 {
			return false, fmt.Errorf("stock analysis budget exceeded; simplify the outline or artwork")
		}
		return geometry.Inside(p, polygon) != 0, nil
	}
	for _, p := range []artwork.Point{a, b} {
		ok, err := inside(p)
		if err != nil || !ok {
			return ok, err
		}
	}
	dx, dy := b.X-a.X, b.Y-a.Y
	length := dx*dx + dy*dy
	if length < 1e-20 {
		return true, nil
	}
	cuts := []float64{0, 1}
	*budget -= len(polygon) - 1
	if *budget < 0 {
		return false, fmt.Errorf("stock analysis budget exceeded; simplify the outline or artwork")
	}
	for i := 1; i < len(polygon); i++ {
		c, d := polygon[i-1], polygon[i]
		ex, ey := d.X-c.X, d.Y-c.Y
		den := dx*ey - dy*ex
		if math.Abs(den) > 1e-12 {
			t := ((c.X-a.X)*ey - (c.Y-a.Y)*ex) / den
			u := ((c.X-a.X)*dy - (c.Y-a.Y)*dx) / den
			if t > 0 && t < 1 && u >= -1e-8 && u <= 1+1e-8 {
				cuts = append(cuts, t)
			}
		} else {
			for _, p := range []artwork.Point{c, d} {
				t := ((p.X-a.X)*dx + (p.Y-a.Y)*dy) / length
				if t > 0 && t < 1 && math.Abs(dx*(p.Y-a.Y)-dy*(p.X-a.X)) <= 1e-8 {
					cuts = append(cuts, t)
				}
			}
		}
	}
	sort.Float64s(cuts)
	for i := 1; i < len(cuts); i++ {
		t := (cuts[i-1] + cuts[i]) / 2
		ok, err := inside(artwork.Point{X: a.X + t*dx, Y: a.Y + t*dy})
		if err != nil || !ok {
			return ok, err
		}
	}
	return true, nil
}
