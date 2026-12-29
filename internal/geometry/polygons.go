package geometry

import (
	"fmt"
	clipper "github.com/ctessum/go.clipper"
	"math"
	"sort"
)

const precision = 100000.0 // 0.00001 mm fixed grid, well below display flattening tolerance.
func integerPaths(contours []Contour) (clipper.Paths, error) {
	out := clipper.Paths{}
	for _, c := range contours {
		p := clipper.Path{}
		for _, q := range c.Points[:len(c.Points)-1] {
			if math.Abs(q.X) > 1e6 || math.Abs(q.Y) > 1e6 {
				return nil, fmt.Errorf("polygon operation exceeds ±1,000,000 mm")
			}
			v := clipper.NewIntPoint(clipper.CInt(math.Round(q.X*precision)), clipper.CInt(math.Round(q.Y*precision)))
			if len(p) == 0 || p[len(p)-1].X != v.X || p[len(p)-1].Y != v.Y {
				p = append(p, v)
			}
		}
		if len(p) < 3 {
			return nil, fmt.Errorf("feature collapses on polygon precision grid")
		}
		out = append(out, p)
	}
	return out, nil
}
func fromIntegers(paths clipper.Paths) []Contour {
	out := []Contour{}
	for _, p := range paths {
		points := make([]Point, len(p)+1)
		for i, q := range p {
			points[i] = Point{X: float64(q.X) / precision, Y: float64(q.Y) / precision}
		}
		points[len(p)] = points[0]
		out = append(out, Contour{Points: points, Closed: true, Rule: "nonzero"})
	}
	return out
}
func Offset(contours []Contour, kerf float64) ([]Contour, error) {
	return OffsetSide(contours, kerf, "")
}

// OffsetSide uses signed nesting compensation for legacy layers. Fixed
// sides apply to each loop independently of winding and containment.
func OffsetSide(contours []Contour, kerf float64, side string) (out []Contour, err error) {
	if side != "" && ((side != "inside" && side != "outside") || !(kerf > 0)) {
		return nil, fmt.Errorf("invalid kerf side or width")
	}
	defer func() {
		if recover() != nil {
			out = nil
			err = fmt.Errorf("polygon offset failed")
		}
	}()
	if err = ValidateSimple(contours); err != nil {
		return nil, err
	}
	if err = SetDepth(contours); err != nil {
		return nil, err
	}
	paths, err := integerPaths(contours)
	if err != nil {
		return nil, err
	}
	// Positive kerf means tool-center outward by half beam width on outer edges,
	// inward by half on holes. Negative kerf intentionally reverses compensation.

	for i, p := range paths {
		if !clipper.Orientation(p) {
			for a, b := 0, len(p)-1; a < b; a, b = a+1, b-1 {
				p[a], p[b] = p[b], p[a]
			}
		}
		delta := kerf * precision / 2
		if side == "inside" || (side == "" && contours[i].Depth%2 == 1) {
			delta = -delta
		}
		offset := clipper.NewClipperOffset()
		offset.MiterLimit = 2
		offset.ArcTolerance = precision * .001
		offset.AddPath(p, clipper.JtMiter, clipper.EtClosedPolygon)
		result := offset.Execute(delta)
		if len(result) != 1 {
			return nil, fmt.Errorf("kerf collapses or splits a contour; reduce offset or repair design")
		}
		c := fromIntegers(result)[0]
		c.Sources = contours[i].Sources
		c.Rule = contours[i].Rule
		out = append(out, c)
	}
	if err = ValidateSimple(out); err != nil {
		return nil, err
	}
	if err = SetDepth(out); err != nil {
		return nil, err
	}
	// Reject lost holes even if an unrelated split happened to preserve total count.
	for i, c := range contours {
		if c.Depth != out[i].Depth {
			return nil, fmt.Errorf("kerf changes hole topology")
		}
	}
	return out, nil
}
func Union(contours []Contour, rule string) (out []Contour, err error) {
	defer func() {
		if recover() != nil {
			out = nil
			err = fmt.Errorf("polygon union failed")
		}
	}()
	// SVG compound paths may legitimately self-intersect or overlap. Clipper
	// resolves their fill rule; strict cut/offset validation remains separate.
	edges := 0
	for _, c := range contours {
		if !c.Closed || len(c.Points) < 4 {
			return nil, fmt.Errorf("fill requires closed contours")
		}
		edges += len(c.Points)
		for _, p := range c.Points {
			if math.IsNaN(p.X) || math.IsNaN(p.Y) || math.IsInf(p.X, 0) || math.IsInf(p.Y, 0) {
				return nil, fmt.Errorf("invalid fill coordinate")
			}
		}
	}
	if edges > 100000 {
		return nil, fmt.Errorf("fill contour budget exceeded")
	}

	paths, err := integerPaths(contours)
	if err != nil {
		return nil, err
	}
	fill := clipper.PftEvenOdd
	if rule == "nonzero" {
		fill = clipper.PftNonZero
	} else if rule != "evenodd" {
		return nil, fmt.Errorf("unknown fill rule")
	}
	c := clipper.NewClipper(clipper.IoStrictlySimple)
	if !c.AddPaths(paths, clipper.PtSubject, true) {
		return nil, fmt.Errorf("invalid fill contours")
	}
	result, ok := c.Execute1(clipper.CtUnion, fill, fill)
	if !ok || len(result) == 0 {
		return nil, fmt.Errorf("fill has no resolvable area")
	}
	return fromIntegers(result), nil
}

type Scan struct {
	Start, End      Point
	LeadIn, LeadOut Point
}

func Hatch(contours []Contour, interval, angle, overscan float64) ([]Scan, error) {
	if interval < .01 || interval > 10 || overscan < 0 || overscan > 100 || math.IsNaN(interval) || math.IsNaN(angle) || math.IsNaN(overscan) {
		return nil, fmt.Errorf("invalid hatch settings")
	}
	rad := angle * math.Pi / 180
	c, s := math.Cos(rad), math.Sin(rad)
	rotate := func(p Point) Point { return Point{X: c*p.X + s*p.Y, Y: -s*p.X + c*p.Y} }
	back := func(p Point) Point { return Point{X: c*p.X - s*p.Y, Y: s*p.X + c*p.Y} }
	rotated := make([]Contour, len(contours))
	minY, maxY := math.Inf(1), math.Inf(-1)
	edges := 0
	for i, p := range contours {
		rotated[i] = p
		rotated[i].Points = make([]Point, len(p.Points))
		for j, q := range p.Points {
			v := rotate(q)
			rotated[i].Points[j] = v
			minY = math.Min(minY, v.Y)
			maxY = math.Max(maxY, v.Y)
		}
		edges += len(p.Points) - 1
	}
	rows := int(math.Ceil((maxY - minY) / interval))
	if rows > 100000 || float64(rows)*float64(edges) > 20000000 {
		return nil, fmt.Errorf("fill analysis budget exceeded; increase interval or simplify geometry")
	}
	scans := []Scan{}
	for row := 0; row < rows; row++ {
		y := minY + (float64(row)+.5)*interval
		if y >= maxY {
			break
		}
		xs := []float64{}
		for _, p := range rotated {
			for i := 1; i < len(p.Points); i++ {
				a, b := p.Points[i-1], p.Points[i]
				if (a.Y <= y && b.Y > y) || (b.Y <= y && a.Y > y) {
					xs = append(xs, a.X+(y-a.Y)*(b.X-a.X)/(b.Y-a.Y))
				}
			}
		}
		sort.Float64s(xs)
		if len(xs)%2 != 0 {
			return nil, fmt.Errorf("ambiguous scan intersections")
		}
		for i := 0; i < len(xs); i += 2 {
			if xs[i+1]-xs[i] < 1e-9 {
				continue
			}
			scans = append(scans, Scan{back(Point{X: xs[i], Y: y}), back(Point{X: xs[i+1], Y: y}), back(Point{X: xs[i] - overscan, Y: y}), back(Point{X: xs[i+1] + overscan, Y: y})})
			if len(scans) > 100000 {
				return nil, fmt.Errorf("fill exceeds 100,000 spans")
			}
		}
	}
	return scans, nil
}
