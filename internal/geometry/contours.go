// Package geometry provides bounded offline contour and polygon planning.
package geometry

import (
	"fmt"
	"lasertool/internal/artwork"
	"math"
	"sort"
)

type Point = artwork.Point
type Line struct {
	Points []Point
	Closed bool
	Source int
	Rule   string
}
type Contour struct {
	Points  []Point
	Closed  bool
	Sources []int
	Rule    string
	Depth   int
}
type Analysis struct {
	Contours      []Contour
	Open          int
	Repairs       int
	LargestRepair float64
}

func Distance(a, b Point) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }
func Reverse(p []Point) []Point {
	r := make([]Point, len(p))
	for i := range p {
		r[i] = p[len(p)-1-i]
	}
	return r
}

// Reconstruct joins endpoint-connected paths. Accepted endpoint pairs are
// welded at their midpoint, moving each endpoint by at most tolerance/2.
// A tolerance above 1e-6 mm is an explicit project repair, never an import default.
func Reconstruct(lines []Line, tolerance float64) (Analysis, error) {
	r := Analysis{Contours: []Contour{}}
	if tolerance < 0 || tolerance > 1 || math.IsNaN(tolerance) {
		return r, fmt.Errorf("invalid closure tolerance")
	}
	tolerance = math.Max(1e-6, tolerance)
	type endpoint struct {
		p     Point
		edges []int
	}
	nodes := []endpoint{}
	cells := map[[2]int64][]int{}
	ends := make([][2]int, len(lines))
	used := make([]bool, len(lines))
	node := func(p Point, edge int) (int, error) {
		key := [2]int64{int64(math.Floor(p.X / tolerance)), int64(math.Floor(p.Y / tolerance))}
		found := -1
		for x := -1; x <= 1; x++ {
			for y := -1; y <= 1; y++ {
				for _, j := range cells[[2]int64{key[0] + int64(x), key[1] + int64(y)}] {
					if Distance(nodes[j].p, p) <= tolerance {
						if found >= 0 && found != j {
							return 0, fmt.Errorf("ambiguous endpoint joins; reduce repair tolerance")
						}
						found = j
					}
				}
			}
		}
		if found < 0 {
			found = len(nodes)
			nodes = append(nodes, endpoint{p: p})
			cells[key] = append(cells[key], found)
		}
		nodes[found].edges = append(nodes[found].edges, edge)
		if len(nodes[found].edges) > 2 {
			return 0, fmt.Errorf("branched endpoints; separate overlapping paths or reduce repair tolerance")
		}
		return found, nil
	}
	for i, line := range lines {
		if len(line.Points) < 2 {
			return r, fmt.Errorf("degenerate outline")
		}
		if line.Closed {
			p := append([]Point(nil), line.Points...)
			if Distance(p[0], p[len(p)-1]) > 1e-6 {
				return r, fmt.Errorf("closed outline has inconsistent endpoints")
			}
			r.Contours = append(r.Contours, Contour{Points: p, Closed: true, Sources: []int{line.Source}, Rule: line.Rule})
			used[i] = true
			continue
		}
		var err error
		ends[i][0], err = node(line.Points[0], i)
		if err != nil {
			return r, err
		}
		ends[i][1], err = node(line.Points[len(line.Points)-1], i)
		if err != nil {
			return r, err
		}
	}
	for i := range lines {
		if used[i] {
			continue
		}
		start := ends[i][0]
		// Walk to a degree-one endpoint if this component is an open chain.
		cursor, prev := start, -1
		seen := map[int]bool{}
		for !seen[cursor] {
			seen[cursor] = true
			if len(nodes[cursor].edges) == 1 {
				start = cursor
				break
			}
			next := -1
			for _, e := range nodes[cursor].edges {
				if e != prev {
					next = e
					break
				}
			}
			if next < 0 {
				break
			}
			a, b := ends[next][0], ends[next][1]
			if a == cursor {
				cursor = b
			} else {
				cursor = a
			}
			prev = next
		}
		c := Contour{Points: []Point{}, Sources: []int{}, Rule: lines[i].Rule}
		cursor = start
		for {
			edge := -1
			for _, e := range nodes[cursor].edges {
				if !used[e] {
					edge = e
					break
				}
			}
			if edge < 0 {
				break
			}
			used[edge] = true
			line := lines[edge]
			p := line.Points
			next := ends[edge][1]
			if ends[edge][0] != cursor {
				p = Reverse(p)
				next = ends[edge][0]
			}
			if c.Rule != line.Rule {
				return r, fmt.Errorf("connected outlines disagree on fill rule")
			}
			if len(c.Points) > 0 {
				gap := Distance(c.Points[len(c.Points)-1], p[0])
				if gap > 1e-6 {
					r.Repairs++
					r.LargestRepair = math.Max(r.LargestRepair, gap)
				}
				last := len(c.Points) - 1
				c.Points[last] = Point{X: (c.Points[last].X + p[0].X) / 2, Y: (c.Points[last].Y + p[0].Y) / 2}
				p = p[1:]
			}
			c.Points = append(c.Points, p...)
			c.Sources = append(c.Sources, line.Source)
			cursor = next
			if cursor == start {
				c.Closed = true
				gap := Distance(c.Points[0], c.Points[len(c.Points)-1])
				if gap > 1e-6 {
					r.Repairs++
					r.LargestRepair = math.Max(r.LargestRepair, gap)
				}
				last := len(c.Points) - 1
				joined := Point{X: (c.Points[0].X + c.Points[last].X) / 2, Y: (c.Points[0].Y + c.Points[last].Y) / 2}
				c.Points[0], c.Points[last] = joined, joined
				break
			}
		}
		if !c.Closed {
			r.Open++
		}
		r.Contours = append(r.Contours, c)
	}
	return r, nil
}
func Area(points []Point) float64 {
	a := 0.0
	for i := 1; i < len(points); i++ {
		a += points[i-1].X*points[i].Y - points[i].X*points[i-1].Y
	}
	return a / 2
}
func cross(a, b, c Point) float64 { return (b.X-a.X)*(c.Y-a.Y) - (b.Y-a.Y)*(c.X-a.X) }
func onSegment(p, a, b Point) bool {
	return math.Abs(cross(a, b, p)) <= 1e-8 && p.X >= math.Min(a.X, b.X)-1e-8 && p.X <= math.Max(a.X, b.X)+1e-8 && p.Y >= math.Min(a.Y, b.Y)-1e-8 && p.Y <= math.Max(a.Y, b.Y)+1e-8
}
func intersects(a, b, c, d Point) bool {
	if math.Max(a.X, b.X) < math.Min(c.X, d.X)-1e-8 || math.Max(c.X, d.X) < math.Min(a.X, b.X)-1e-8 || math.Max(a.Y, b.Y) < math.Min(c.Y, d.Y)-1e-8 || math.Max(c.Y, d.Y) < math.Min(a.Y, b.Y)-1e-8 {
		return false
	}
	x, y, z, w := cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)
	return (x > 0 && y < 0 || x < 0 && y > 0) && (z > 0 && w < 0 || z < 0 && w > 0) || onSegment(c, a, b) || onSegment(d, a, b) || onSegment(a, c, d) || onSegment(b, c, d)
}

// Inside returns -1 on a boundary; containment must never guess at touching parts.
func Inside(p Point, polygon []Point) int {
	inside := false
	for i := 1; i < len(polygon); i++ {
		a, b := polygon[i-1], polygon[i]
		if onSegment(p, a, b) {
			return -1
		}
		if (a.Y > p.Y) != (b.Y > p.Y) && p.X < (b.X-a.X)*(p.Y-a.Y)/(b.Y-a.Y)+a.X {
			inside = !inside
		}
	}
	if inside {
		return 1
	}
	return 0
}

// ValidateSimple performs an x-sorted sweep with a bounded comparison budget.
// Self-intersecting or touching contours are rejected for offsets and filling.
func ValidateSimple(contours []Contour) error {
	type segment struct {
		a, b       Point
		c, i, n    int
		minX, maxX float64
	}
	segments := []segment{}
	for ci, c := range contours {
		if !c.Closed {
			return fmt.Errorf("open contours cannot be filled or offset")
		}
		if len(c.Points) < 4 || math.Abs(Area(c.Points)) < 1e-8 {
			return fmt.Errorf("zero-area contour")
		}
		for i := 1; i < len(c.Points); i++ {
			a, b := c.Points[i-1], c.Points[i]
			if Distance(a, b) < 1e-9 {
				continue
			}
			segments = append(segments, segment{a, b, ci, i - 1, len(c.Points) - 1, math.Min(a.X, b.X), math.Max(a.X, b.X)})
		}
	}
	sort.SliceStable(segments, func(i, j int) bool { return segments[i].minX < segments[j].minX })
	comparisons := 0
	for i, a := range segments {
		for _, b := range segments[i+1:] {
			if b.minX > a.maxX+1e-8 {
				break
			}
			comparisons++
			if comparisons > 5000000 {
				return fmt.Errorf("intersection analysis budget exceeded; simplify artwork")
			}
			if a.c == b.c && (abs(a.i-b.i) == 1 || abs(a.i-b.i) == a.n-1) {
				// Adjacent edges may share their vertex, but cannot retrace one
				// another. Ignoring them entirely misses folded-back spikes.
				for _, p := range []Point{a.a, a.b} {
					if Distance(p, b.a) > 1e-9 && Distance(p, b.b) > 1e-9 && onSegment(p, b.a, b.b) {
						return fmt.Errorf("adjacent contour edges overlap")
					}
				}
				for _, p := range []Point{b.a, b.b} {
					if Distance(p, a.a) > 1e-9 && Distance(p, a.b) > 1e-9 && onSegment(p, a.a, a.b) {
						return fmt.Errorf("adjacent contour edges overlap")
					}
				}
				if Distance(a.a, b.b) < 1e-9 && Distance(a.b, b.a) < 1e-9 {
					return fmt.Errorf("adjacent contour edges retrace")
				}
				continue
			}
			if intersects(a.a, a.b, b.a, b.b) {
				return fmt.Errorf("self-intersecting, overlapping or touching contours require repair/separation")
			}
		}
	}
	return nil
}
func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}
func SetDepth(contours []Contour) error {
	for i := range contours {
		contours[i].Depth = 0
		if !contours[i].Closed {
			continue
		}
		for j := range contours {
			if i == j || !contours[j].Closed {
				continue
			}
			inside := Inside(contours[i].Points[0], contours[j].Points)
			if inside < 0 {
				return fmt.Errorf("touching contours have ambiguous containment")
			}
			if inside == 1 {
				contours[i].Depth++
			}
		}
	}
	return nil
}
func InnerFirst(contours []Contour) {
	sort.SliceStable(contours, func(i, j int) bool { return contours[i].Depth > contours[j].Depth })
}
