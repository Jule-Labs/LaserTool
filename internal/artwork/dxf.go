// Package artwork imports a deliberately bounded DXF subset for offline study.
// Its polylines are display geometry, never a compiled laser job.
package artwork

import (
	"bufio"
	"crypto/sha256"
	"fmt"
	"math"
	"strconv"
	"strings"
)

const MaxBytes = 4 * 1024 * 1024
const Tolerance = .01 // millimetres, display flattening error
const maxPoints = 100000

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}
type Path struct {
	Compound string  `json:"compound,omitempty"`
	Group    string  `json:"group,omitempty"`
	FillRule string  `json:"fillRule,omitempty"`
	Handle   string  `json:"handle"`
	Kind     string  `json:"kind"`
	Layer    string  `json:"layer"`
	Closed   bool    `json:"closed"`
	Points   []Point `json:"points"`
}
type Document struct {
	Units     string   `json:"units"`
	SHA256    string   `json:"sha256"`
	Tolerance float64  `json:"tolerance"`
	Paths     []Path   `json:"paths"`
	Warnings  []string `json:"warnings"`
}
type pair struct {
	code  int
	value string
}
type entity []pair

func (e entity) str(code int, fallback string) string {
	for _, p := range e {
		if p.code == code {
			return p.value
		}
	}
	return fallback
}
func (e entity) values(code int) ([]float64, error) {
	var out []float64
	for _, p := range e {
		if p.code == code {
			n, err := strconv.ParseFloat(p.value, 64)
			if err != nil || math.IsNaN(n) || math.IsInf(n, 0) || math.Abs(n) > 1e9 {
				return nil, fmt.Errorf("invalid or excessive numeric value for code %d", code)
			}
			out = append(out, n)
		}
	}
	return out, nil
}
func (e entity) num(code int, fallback float64) (float64, error) {
	v, err := e.values(code)
	if err != nil {
		return 0, err
	}
	if len(v) == 0 {
		return fallback, nil
	}
	if len(v) != 1 {
		return 0, fmt.Errorf("duplicate code %d", code)
	}
	return v[0], nil
}
func required(e entity, code int) (float64, error) {
	n, err := e.num(code, math.NaN())
	if math.IsNaN(n) {
		return 0, fmt.Errorf("missing code %d", code)
	}
	return n, err
}
func dist(a, b Point) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }
func coords(e entity, xc, yc int, scale float64) ([]Point, error) {
	xs, err := e.values(xc)
	if err != nil {
		return nil, err
	}
	ys, err := e.values(yc)
	if err != nil {
		return nil, err
	}
	if len(xs) == 0 || len(xs) != len(ys) {
		return nil, fmt.Errorf("incomplete coordinates")
	}
	out := make([]Point, len(xs))
	for i := range xs {
		out[i] = Point{xs[i] * scale, ys[i] * scale}
		if math.Abs(out[i].X) > 1e7 || math.Abs(out[i].Y) > 1e7 {
			return nil, fmt.Errorf("coordinates exceed study limit")
		}
	}
	return out, nil
}

func Parse(data []byte) (*Document, error) { return parseDXF(data, Tolerance) }
func parseDXF(data []byte, tolerance float64) (*Document, error) {
	if len(data) > MaxBytes {
		return nil, fmt.Errorf("DXF exceeds 4 MiB limit")
	}
	scanner := bufio.NewScanner(strings.NewReader(string(data)))
	scanner.Buffer(make([]byte, 4096), 65536)
	var pairs []pair
	for scanner.Scan() {
		code, err := strconv.Atoi(strings.TrimSpace(scanner.Text()))
		if err != nil {
			return nil, fmt.Errorf("expected ASCII DXF group code")
		}
		if !scanner.Scan() {
			return nil, fmt.Errorf("incomplete group pair")
		}
		pairs = append(pairs, pair{code, strings.TrimSpace(scanner.Text())})
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	var records []entity
	for _, p := range pairs {
		if p.code == 0 {
			records = append(records, entity{p})
		} else if len(records) > 0 {
			records[len(records)-1] = append(records[len(records)-1], p)
		} else if p.code != 999 {
			return nil, fmt.Errorf("invalid DXF structure")
		}
	}
	section := ""
	units := 0
	seenHeader, seenEntities, ended := false, false, false
	var entities []entity
	for _, e := range records {
		kind := e.str(0, "")
		if ended {
			return nil, fmt.Errorf("data after EOF")
		}
		switch kind {
		case "SECTION":
			if section != "" {
				return nil, fmt.Errorf("nested section")
			}
			section = e.str(2, "")
			if section == "HEADER" {
				if seenHeader {
					return nil, fmt.Errorf("duplicate HEADER")
				}
				seenHeader = true
				for i, p := range e {
					if p.code == 9 && p.value == "$INSUNITS" {
						if i+1 >= len(e) || e[i+1].code != 70 {
							return nil, fmt.Errorf("invalid INSUNITS")
						}
						var err error
						units, err = strconv.Atoi(e[i+1].value)
						if err != nil {
							return nil, err
						}
					}
				}
			}
			if section == "ENTITIES" {
				if seenEntities {
					return nil, fmt.Errorf("duplicate ENTITIES")
				}
				seenEntities = true
			}
		case "ENDSEC":
			if section == "" {
				return nil, fmt.Errorf("unexpected ENDSEC")
			}
			section = ""
		case "EOF":
			if section != "" {
				return nil, fmt.Errorf("unclosed section")
			}
			ended = true
		default:
			if section == "ENTITIES" {
				entities = append(entities, e)
			}
		}
	}
	if !ended || !seenEntities {
		return nil, fmt.Errorf("missing ENTITIES or EOF")
	}
	scales := map[int]float64{1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000}
	scale, ok := scales[units]
	if !ok {
		return nil, fmt.Errorf("unsupported or missing INSUNITS (%d); export with explicit millimetres", units)
	}
	if len(entities) > 2000 {
		return nil, fmt.Errorf("study limit: 2000 entities")
	}
	doc := &Document{Units: "mm", SHA256: fmt.Sprintf("%x", sha256.Sum256(data)), Tolerance: tolerance, Paths: []Path{}, Warnings: []string{}}
	if scale != 1 {
		doc.Warnings = append(doc.Warnings, fmt.Sprintf("DXF units %d converted to millimetres (×%g).", units, scale))
	}
	count := 0
	for _, e := range entities {
		p, err := convert(e, scale, tolerance)
		if err != nil {
			return nil, fmt.Errorf("%s %s: %w", e.str(0, "?"), e.str(5, "?"), err)
		}
		if p.Kind == "POINT" {
			doc.Warnings = append(doc.Warnings, fmt.Sprintf("POINT %s is a reference marker and is omitted from outlines.", p.Handle))
			continue
		}
		count += len(p.Points)
		if count > maxPoints {
			return nil, fmt.Errorf("study limit: 100000 display points")
		}
		doc.Paths = append(doc.Paths, p)
	}
	if len(doc.Paths) == 0 {
		return nil, fmt.Errorf("no supported outlines")
	}
	return doc, nil
}

func convert(e entity, scale, tolerance float64) (Path, error) {
	p := Path{Handle: e.str(5, "?"), Kind: e.str(0, ""), Layer: e.str(8, "0")}
	bad := func(err error) (Path, error) { return p, err }
	// Reject geometry transformations/attributes that this subset cannot preserve.
	for _, code := range []int{30, 31, 38, 39, 40, 41, 42, 43, 210, 220, 230, 67, 70} {
		if _, err := e.values(code); err != nil {
			return bad(err)
		}
	}
	for _, code := range []int{30, 31, 38, 39, 210, 220, 67} {
		vals, _ := e.values(code)
		for _, v := range vals {
			if v != 0 {
				return bad(fmt.Errorf("non-planar, thick or paper-space geometry unsupported (code %d)", code))
			}
		}
	}
	normal, normalErr := e.num(230, 1)
	if normalErr != nil || normal != 1 {
		return bad(fmt.Errorf("non-default extrusion unsupported"))
	}
	switch p.Kind {
	case "POINT":
		return p, nil
	case "LINE":
		a, err := coords(e, 10, 20, scale)
		if err != nil {
			return bad(err)
		}
		b, err := coords(e, 11, 21, scale)
		if err != nil {
			return bad(err)
		}
		if len(a) != 1 || len(b) != 1 {
			return bad(fmt.Errorf("invalid LINE coordinates"))
		}
		p.Points = []Point{a[0], b[0]}
	case "CIRCLE", "ARC":
		c, err := coords(e, 10, 20, scale)
		if err != nil {
			return bad(err)
		}
		if len(c) != 1 {
			return bad(fmt.Errorf("invalid centre"))
		}
		r, err := required(e, 40)
		if err != nil {
			return bad(err)
		}
		start, sweep := 0.0, 2*math.Pi
		if p.Kind == "ARC" {
			a, err := required(e, 50)
			if err != nil {
				return bad(err)
			}
			b, err := required(e, 51)
			if err != nil {
				return bad(err)
			}
			start = a * math.Pi / 180
			sweep = math.Mod((b-a)*math.Pi/180, 2*math.Pi)
			if sweep == 0 {
				return bad(fmt.Errorf("zero or full-circle ARC is ambiguous; use CIRCLE"))
			}
			if sweep <= 0 {
				sweep += 2 * math.Pi
			}
		}
		p.Points, err = arc(c[0], r*scale, start, sweep, tolerance)
		if err != nil {
			return bad(err)
		}
		p.Closed = p.Kind == "CIRCLE"
		if p.Closed {
			p.Points[len(p.Points)-1] = p.Points[0]
		}
	case "LWPOLYLINE":
		flags, err := e.num(70, 0)
		if err != nil || flags != math.Trunc(flags) || int(flags)&^129 != 0 {
			return bad(fmt.Errorf("unsupported polyline flags"))
		}
		p.Closed = int(flags)&1 != 0
		for _, code := range []int{40, 41, 43} {
			vals, _ := e.values(code)
			for _, v := range vals {
				if v != 0 {
					return bad(fmt.Errorf("polyline widths unsupported"))
				}
			}
		}
		vs, err := coords(e, 10, 20, scale)
		if err != nil {
			return bad(err)
		}
		n, err := required(e, 90)
		if err != nil || n != float64(len(vs)) || len(vs) < 2 {
			return bad(fmt.Errorf("invalid vertex count"))
		}
		bulges := make([]float64, len(vs))
		seenBulge := make([]bool, len(vs))
		index := -1
		for _, pair := range e {
			if pair.code == 10 {
				index++
			}
			if pair.code == 42 {
				if index < 0 {
					return bad(fmt.Errorf("bulge before vertex"))
				}
				if seenBulge[index] {
					return bad(fmt.Errorf("duplicate vertex bulge"))
				}
				seenBulge[index] = true
				bulges[index], _ = strconv.ParseFloat(pair.value, 64)
			}
		}
		p.Points = append(p.Points, vs[0])
		limit := len(vs) - 1
		if p.Closed {
			limit++
		}
		for i := 0; i < limit; i++ {
			a, b := vs[i], vs[(i+1)%len(vs)]
			bulge := bulges[i]
			if bulge == 0 {
				p.Points = append(p.Points, b)
				continue
			}
			chord := dist(a, b)
			if chord < 1e-12 {
				return bad(fmt.Errorf("bulge on zero-length edge"))
			}
			h := chord * (1 - bulge*bulge) / (4 * bulge)
			c := Point{(a.X+b.X)/2 - (b.Y-a.Y)/chord*h, (a.Y+b.Y)/2 + (b.X-a.X)/chord*h}
			r := dist(a, c)
			points, err := arc(c, r, math.Atan2(a.Y-c.Y, a.X-c.X), 4*math.Atan(bulge), tolerance)
			if err != nil {
				return bad(err)
			}
			points[len(points)-1] = b
			p.Points = append(p.Points, points[1:]...)
			if len(p.Points) > maxPoints {
				return bad(fmt.Errorf("display point budget exceeded"))
			}
		}
	case "SPLINE":
		// Clamped single-span NURBS are rational Beziers. Do not approximate unsupported knots.
		degree, err := required(e, 71)
		if err != nil || degree < 1 || degree > 3 || degree != math.Trunc(degree) {
			return bad(fmt.Errorf("only degree 1–3 single-span splines supported"))
		}
		flags, err := e.num(70, 0)
		if err != nil || flags != math.Trunc(flags) || int(flags)&^12 != 0 {
			return bad(fmt.Errorf("closed/periodic/linear spline flags unsupported"))
		}
		vs, err := coords(e, 10, 20, scale)
		if err != nil {
			return bad(err)
		}
		if len(vs) != int(degree)+1 {
			return bad(fmt.Errorf("multi-span or fit-point spline unsupported"))
		}
		knots, err := e.values(40)
		if err != nil {
			return bad(err)
		}
		if len(knots) != 2*len(vs) {
			return bad(fmt.Errorf("invalid knots"))
		}
		for i, k := range knots {
			want := knots[0]
			if i >= len(vs) {
				want = knots[len(vs)]
			}
			if k != want {
				return bad(fmt.Errorf("unclamped or multi-span knots unsupported"))
			}
		}
		if knots[0] >= knots[len(vs)] {
			return bad(fmt.Errorf("invalid knot interval"))
		}
		nc, err := required(e, 73)
		if err != nil || nc != float64(len(vs)) {
			return bad(fmt.Errorf("control point count mismatch"))
		}
		nk, err := required(e, 72)
		if err != nil || nk != float64(len(knots)) {
			return bad(fmt.Errorf("knot count mismatch"))
		}
		weights, err := e.values(41)
		if err != nil {
			return bad(err)
		}
		if len(weights) == 0 {
			if int(flags)&4 != 0 {
				return bad(fmt.Errorf("missing rational weights"))
			}
			for range vs {
				weights = append(weights, 1)
			}
		}
		if len(weights) != len(vs) {
			return bad(fmt.Errorf("weight count mismatch"))
		}
		hs := make([]homogeneous, len(vs))
		for i, v := range vs {
			w := weights[i]
			if w <= 0 || w > 1e6 || w < 1e-6 {
				return bad(fmt.Errorf("nonpositive or excessive weight"))
			}
			hs[i] = homogeneous{v.X * w, v.Y * w, w}
		}
		p.Points = []Point{vs[0]}
		if err := flatten(hs, &p.Points, 0, tolerance); err != nil {
			return bad(err)
		}
	default:
		return bad(fmt.Errorf("unsupported entity; nothing imported"))
	}
	if len(p.Points) < 2 {
		return bad(fmt.Errorf("empty outline"))
	}
	return p, nil
}

func arc(c Point, r, start, sweep, tolerance float64) ([]Point, error) {
	if r <= 0 || r > 1e7 {
		return nil, fmt.Errorf("invalid radius")
	}
	angle := 2 * math.Acos(math.Max(-1, math.Min(1, 1-tolerance/r)))
	n := math.Max(math.Ceil(math.Abs(sweep)/(math.Pi/2)), math.Ceil(math.Abs(sweep)/angle))
	if n > maxPoints || math.IsInf(n, 0) {
		return nil, fmt.Errorf("arc exceeds point budget")
	}
	points := make([]Point, int(n)+1)
	for i := range points {
		a := start + sweep*float64(i)/n
		points[i] = Point{c.X + r*math.Cos(a), c.Y + r*math.Sin(a)}
	}
	return points, nil
}

type homogeneous struct{ x, y, w float64 }

func (h homogeneous) point() Point { return Point{h.x / h.w, h.y / h.w} }
func segmentDistance(p, a, b Point) float64 {
	dx, dy := b.X-a.X, b.Y-a.Y
	d := dx*dx + dy*dy
	t := 0.0
	if d > 0 {
		t = math.Max(0, math.Min(1, ((p.X-a.X)*dx+(p.Y-a.Y)*dy)/d))
	}
	return dist(p, Point{a.X + t*dx, a.Y + t*dy})
}
func flatten(h []homogeneous, out *[]Point, depth int, tolerance float64) error {
	a, b := h[0].point(), h[len(h)-1].point()
	flat := true
	for _, v := range h {
		if segmentDistance(v.point(), a, b) > tolerance {
			flat = false
		}
	}
	if flat {
		*out = append(*out, b)
		if len(*out) > maxPoints {
			return fmt.Errorf("spline exceeds point budget")
		}
		return nil
	}
	if depth >= 24 {
		return fmt.Errorf("spline subdivision budget exceeded")
	}
	work := append([]homogeneous(nil), h...)
	left, right := make([]homogeneous, len(h)), make([]homogeneous, len(h))
	left[0] = work[0]
	right[len(h)-1] = work[len(h)-1]
	for level := 1; level < len(h); level++ {
		for i := 0; i < len(h)-level; i++ {
			work[i] = homogeneous{(work[i].x + work[i+1].x) / 2, (work[i].y + work[i+1].y) / 2, (work[i].w + work[i+1].w) / 2}
		}
		left[level] = work[0]
		right[len(h)-1-level] = work[len(h)-1-level]
	}
	if err := flatten(left, out, depth+1, tolerance); err != nil {
		return err
	}
	return flatten(right, out, depth+1, tolerance)
}
