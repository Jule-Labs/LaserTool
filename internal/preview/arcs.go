package preview

import (
	"lasertool/internal/artwork"
	"math"
)

// The fitted path is compared with the preview polyline, not a source CAD curve.
const arcTolerance = 0.015

type arcFit struct {
	code      string
	i, j      float64
	spans     int
	deviation float64
}

func grid(n float64) float64 { return math.Round(n*1e6) / 1e6 }

// Fit a circle through three well separated samples. Test the actual rounded
// I/J and XY words. Only accept monotonic minor arcs confined to one quadrant:
// no hidden extrema outside the endpoints' box and no major-arc ambiguity.
func fitArc(ps []artwork.Point) (arcFit, bool) {
	var none arcFit
	n := len(ps) - 1
	if n < 5 {
		return none, false
	}
	a, m, b := ps[0], ps[n/2], ps[n]
	ux, uy := m.X-a.X, m.Y-a.Y
	vx, vy := b.X-a.X, b.Y-a.Y
	det := 2 * (ux*vy - uy*vx)
	if math.Abs(det) < 1e-8 || math.Hypot(vx, vy) < 0.2 {
		return none, false
	}
	u2, v2 := ux*ux+uy*uy, vx*vx+vy*vy
	i, j := grid((u2*vy-v2*uy)/det), grid((ux*v2-vx*u2)/det)
	r := math.Hypot(i, j)
	if !finite(r) || r < .1 || r > 500 {
		return none, false
	}
	cx, cy := grid(a.X)+i, grid(a.Y)+j
	ex, ey := grid(b.X)-cx, grid(b.Y)-cy
	if math.Abs(math.Hypot(ex, ey)-r) > .000003 || (-i*ex-j*ey) < -0.000001 ||
		math.Abs(i*ey-j*ex) < .05*r*r {
		return none, false
	}
	sign, code := 1.0, "G3"
	if det < 0 {
		sign, code = -1, "G2"
	}
	// Within a minor arc each coordinate is monotonic if its tangent
	// components at the two ends have the same sign.
	if (-i)*ex < -1e-10 || (-j)*ey < -1e-10 {
		return none, false
	}
	px, py := -i, -j
	deviation := 0.0
	for _, p := range ps[1:] {
		x, y := grid(p.X)-cx, grid(p.Y)-cy
		cross, dot := px*y-py*x, px*x+py*y
		if sign*cross <= 0 || dot < .95*r*r || sign*((-i)*y+j*x) < 0 {
			return none, false
		}
		// The maximum radius on a chord is at an endpoint. Its minimum
		// is the projection of the centre clamped to the finite segment.
		dx, dy := x-px, y-py
		t := min(1.0, max(0.0, -(px*dx+py*dy)/(dx*dx+dy*dy)))
		deviation = max(deviation, math.Hypot(x, y)-r, r-math.Hypot(px+t*dx, py+t*dy))
		if deviation > arcTolerance-.000005 {
			return none, false
		}
		px, py = x, y
	}
	return arcFit{code, i, j, n, deviation}, true
}

// Bound the search even for large, irregular paths. Stop before a reversal,
// straight join or abrupt corner. A failed candidate leaves G1 available.
func nextArc(ps []artwork.Point) (arcFit, bool) {
	end := min(len(ps)-1, 128)
	if end < 5 {
		return arcFit{}, false
	}
	dx, dy := ps[1].X-ps[0].X, ps[1].Y-ps[0].Y
	var turn float64
	for k := 2; k <= end; k++ {
		x, y := ps[k].X-ps[k-1].X, ps[k].Y-ps[k-1].Y
		cross, dot := dx*y-dy*x, dx*x+dy*y
		if dot <= 0 || math.Abs(cross) < .00001*dot || math.Abs(cross) > .35*dot || cross*turn < 0 || dx*x < 0 || dy*y < 0 {
			end = k - 1
			break
		}
		turn = cross
		dx, dy = x, y
	}
	for end >= 5 {
		if fit, ok := fitArc(ps[:end+1]); ok {
			return fit, true
		}
		end -= max(1, end/5)
	}
	return arcFit{}, false
}
