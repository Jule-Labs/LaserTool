package artwork

import (
	"crypto/sha256"
	"encoding/xml"
	"fmt"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// SVG imports a bounded geometry subset. XML is never rendered or executed.
// Flattening happens after affine transformation, in physical millimetres.
type matrix [6]float64

var identity = matrix{1, 0, 0, 1, 0, 0}

func (a matrix) point(p Point) Point {
	return Point{a[0]*p.X + a[2]*p.Y + a[4], a[1]*p.X + a[3]*p.Y + a[5]}
}
func (a matrix) mul(b matrix) matrix {
	return matrix{a[0]*b[0] + a[2]*b[1], a[1]*b[0] + a[3]*b[1], a[0]*b[2] + a[2]*b[3], a[1]*b[2] + a[3]*b[3], a[0]*b[4] + a[2]*b[5] + a[4], a[1]*b[4] + a[3]*b[5] + a[5]}
}

var svgNumber = regexp.MustCompile(`^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?`)

type numbers struct {
	s string
	i int
}

func (n *numbers) space() {
	for n.i < len(n.s) && strings.ContainsRune(" \t\r\n,", rune(n.s[n.i])) {
		n.i++
	}
}
func (n *numbers) number() (float64, error) {
	n.space()
	v := svgNumber.FindString(n.s[n.i:])
	if v == "" {
		return 0, fmt.Errorf("invalid SVG number near %q", n.s[n.i:min(len(n.s), n.i+20)])
	}
	n.i += len(v)
	f, e := strconv.ParseFloat(v, 64)
	if e != nil || math.IsNaN(f) || math.IsInf(f, 0) || math.Abs(f) > 1e9 {
		return 0, fmt.Errorf("invalid/excessive SVG number")
	}
	return f, nil
}
func (n *numbers) flag() (float64, error) {
	n.space()
	if n.i >= len(n.s) || (n.s[n.i] != '0' && n.s[n.i] != '1') {
		return 0, fmt.Errorf("SVG arc flags must be 0 or 1")
	}
	v := float64(n.s[n.i] - '0')
	n.i++
	return v, nil
}
func numberList(s string) ([]float64, error) {
	n := numbers{s: s}
	out := []float64{}
	for {
		n.space()
		if n.i == len(s) {
			return out, nil
		}
		v, e := n.number()
		if e != nil {
			return nil, e
		}
		out = append(out, v)
		if len(out) > 200000 {
			return nil, fmt.Errorf("SVG number budget exceeded")
		}
	}
}
func length(s string) (float64, error) {
	n := numbers{s: strings.TrimSpace(s)}
	v, e := n.number()
	if e != nil {
		return 0, e
	}
	unit := strings.TrimSpace(n.s[n.i:])
	factor, ok := map[string]float64{"": 1, "px": 1, "mm": 96 / 25.4, "cm": 96 / 2.54, "in": 96, "pt": 96 / 72.0, "pc": 16}[unit]
	if !ok {
		return 0, fmt.Errorf("unsupported SVG length unit %q", unit)
	}
	return v * factor, nil
}
func transforms(s string) (matrix, error) {
	m := identity
	for strings.TrimSpace(s) != "" {
		s = strings.TrimLeft(s, " ,\r\n\t")
		open := strings.IndexByte(s, '(')
		close := strings.IndexByte(s, ')')
		if open < 0 || close < open {
			return m, fmt.Errorf("invalid SVG transform")
		}
		name := strings.TrimSpace(s[:open])
		v, e := numberList(s[open+1 : close])
		if e != nil {
			return m, e
		}
		t := identity
		switch name {
		case "matrix":
			if len(v) != 6 {
				return m, fmt.Errorf("matrix needs 6 values")
			}
			copy(t[:], v)
		case "translate":
			if len(v) < 1 || len(v) > 2 {
				return m, fmt.Errorf("translate needs 1/2 values")
			}
			t[4] = v[0]
			if len(v) == 2 {
				t[5] = v[1]
			}
		case "scale":
			if len(v) < 1 || len(v) > 2 {
				return m, fmt.Errorf("scale needs 1/2 values")
			}
			t[0] = v[0]
			t[3] = v[0]
			if len(v) == 2 {
				t[3] = v[1]
			}
		case "rotate":
			if len(v) != 1 && len(v) != 3 {
				return m, fmt.Errorf("rotate needs 1/3 values")
			}
			a := v[0] * math.Pi / 180
			t = matrix{math.Cos(a), math.Sin(a), -math.Sin(a), math.Cos(a), 0, 0}
			if len(v) == 3 {
				t[4] = v[1] - t[0]*v[1] - t[2]*v[2]
				t[5] = v[2] - t[1]*v[1] - t[3]*v[2]
			}
		case "skewX", "skewY":
			if len(v) != 1 || math.Abs(math.Cos(v[0]*math.Pi/180)) < 1e-8 {
				return m, fmt.Errorf("invalid skew")
			}
			if name == "skewX" {
				t[2] = math.Tan(v[0] * math.Pi / 180)
			} else {
				t[1] = math.Tan(v[0] * math.Pi / 180)
			}
		default:
			return m, fmt.Errorf("unsupported SVG transform %q", name)
		}
		m = m.mul(t)
		for _, x := range m {
			if math.IsInf(x, 0) || math.IsNaN(x) || math.Abs(x) > 1e9 {
				return m, fmt.Errorf("excessive SVG transform")
			}
		}
		s = s[close+1:]
	}
	return m, nil
}

type svgState struct {
	m                  matrix
	layer, group, rule string
	fill               string
	skip               bool
}

func ParseSVG(data []byte) (*Document, error) { return parseSVG(data, Tolerance) }
func parseSVG(data []byte, tolerance float64) (*Document, error) {
	if len(data) > MaxBytes {
		return nil, fmt.Errorf("SVG exceeds 4 MiB")
	}
	doc := &Document{Units: "mm", Tolerance: tolerance, SHA256: fmt.Sprintf("%x", sha256.Sum256(data)), Paths: []Path{}, Warnings: []string{"SVG line operations follow centerlines; stroke widths are not expanded. Fill requires explicit operation assignment."}}
	rules, err := svgCSS(data)
	if err != nil {
		return nil, err
	}
	decoder := xml.NewDecoder(strings.NewReader(string(data)))
	stack := []svgState{}
	seenRoot, ended := false, false
	count, points := 0, 0
	viewportW, viewportH := 0.0, 0.0
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("invalid SVG XML: %w", err)
		}
		switch t := token.(type) {
		case xml.Directive:
			return nil, fmt.Errorf("SVG DTD/entities are unsupported")
		case xml.ProcInst:
			if t.Target != "xml" {
				return nil, fmt.Errorf("SVG processing instructions are unsupported")
			}
		case xml.CharData:
			if strings.TrimSpace(string(t)) != "" && (len(stack) == 0 || !stack[len(stack)-1].skip) {
				return nil, fmt.Errorf("text outside SVG root")
			}
		case xml.StartElement:
			if t.Name.Local == "script" || strings.HasPrefix(t.Name.Local, "animate") || t.Name.Local == "set" {
				return nil, fmt.Errorf("SVG scripting and animation are unsupported")
			}
			count++
			if count > 4000 || len(stack) >= 64 {
				return nil, fmt.Errorf("SVG element/depth limit exceeded")
			}
			if ended {
				return nil, fmt.Errorf("multiple SVG roots")
			}
			if t.Name.Space != "" && t.Name.Space != "http://www.w3.org/2000/svg" && (len(stack) == 0 || !stack[len(stack)-1].skip) {
				return nil, fmt.Errorf("unsupported SVG namespace")
			}
			a := map[string]string{}
			for _, attr := range t.Attr {
				key := attr.Name.Local
				if strings.HasPrefix(strings.ToLower(key), "on") || key == "href" {
					return nil, fmt.Errorf("SVG scripts/references are unsupported")
				}
				if attr.Name.Space != "" && attr.Name.Space != "xmlns" {
					if key == "label" && attr.Name.Space == "http://www.inkscape.org/namespaces/inkscape" {
						a[key] = attr.Value
					}
					// Namespaced editor metadata is not an SVG geometry attribute.
					continue
				}
				a[key] = attr.Value
			}
			for _, rule := range rules {
				for _, class := range strings.Fields(a["class"]) {
					if class == rule.class {
						for k, v := range rule.properties {
							a[k] = v
						}
						break
					}
				}
			}
			if style := a["style"]; style != "" {
				for _, entry := range strings.Split(style, ";") {
					if strings.TrimSpace(entry) == "" {
						continue
					}
					pair := strings.SplitN(entry, ":", 2)
					if len(pair) != 2 {
						return nil, fmt.Errorf("invalid SVG style")
					}
					k, v := strings.TrimSpace(pair[0]), strings.TrimSpace(pair[1])
					switch k {
					case "fill", "stroke", "fill-rule", "stroke-width", "stroke-linejoin", "stroke-linecap", "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity", "display", "visibility":
						a[k] = v
					default:
						return nil, fmt.Errorf("unsupported SVG style %q", k)
					}
				}
			}
			for _, key := range []string{"clip-path", "mask", "filter", "marker-start", "marker-mid", "marker-end", "stroke-dasharray", "vector-effect"} {
				if a[key] != "" && a[key] != "none" {
					return nil, fmt.Errorf("unsupported SVG %s", key)
				}
			}
			for _, key := range []string{"fill", "stroke"} {
				if strings.Contains(strings.ToLower(a[key]), "url(") {
					return nil, fmt.Errorf("SVG paint references are unsupported")
				}
			}
			for _, key := range []string{"opacity", "fill-opacity", "stroke-opacity"} {
				if a[key] != "" && !opaque(a[key]) {
					return nil, fmt.Errorf("partial/zero SVG opacity requires conversion to explicit geometry")
				}
			}
			for _, key := range []string{"requiredFeatures", "requiredExtensions", "systemLanguage"} {
				if a[key] != "" {
					return nil, fmt.Errorf("conditional SVG content is unsupported: %s", key)
				}
			}
			if a["overflow"] != "" && a["overflow"] != "visible" {
				return nil, fmt.Errorf("SVG viewport clipping is unsupported")
			}
			state := svgState{m: identity, layer: "0", rule: "nonzero", fill: "black"}
			if len(stack) > 0 {
				state = stack[len(stack)-1]
			}
			if a["fill"] != "" {
				if !solidPaint(a["fill"]) {
					return nil, fmt.Errorf("unsupported SVG fill paint")
				}
				state.fill = a["fill"]
			}
			if a["fill-rule"] != "" {
				if a["fill-rule"] != "evenodd" && a["fill-rule"] != "nonzero" {
					return nil, fmt.Errorf("unsupported SVG fill rule")
				}
				state.rule = a["fill-rule"]
			}
			if a["visibility"] != "" && a["visibility"] != "visible" {
				return nil, fmt.Errorf("SVG visibility overrides are unsupported; remove hidden geometry before import")
			}
			if a["display"] == "none" {
				state.skip = true
				doc.Warnings = append(doc.Warnings, "Hidden SVG content was omitted.")
			}
			if !seenRoot {
				if t.Name.Local != "svg" {
					return nil, fmt.Errorf("SVG root required")
				}
				seenRoot = true
				vb, e := numberList(a["viewBox"])
				if e != nil {
					return nil, e
				}
				if len(vb) != 0 && (len(vb) != 4 || vb[2] <= 0 || vb[3] <= 0) {
					return nil, fmt.Errorf("invalid SVG viewBox")
				}
				w, h, inferred, e := svgViewport(a["width"], a["height"], vb)
				if e != nil {
					return nil, e
				}
				if inferred {
					doc.Warnings = append(doc.Warnings, "SVG has no complete physical size: viewBox/aspect ratio at 96 CSS pixels/inch is a sizing assumption. Select the whole logo and set its linked width/height in mm before use.")
				}

				if w <= 0 || h <= 0 || w > 1e7 || h > 1e7 {
					return nil, fmt.Errorf("invalid SVG viewport size")
				}
				viewportW, viewportH = w*25.4/96, h*25.4/96
				root := matrix{25.4 / 96, 0, 0, -25.4 / 96, 0, h * 25.4 / 96}
				if len(vb) == 4 {
					sx, sy := w/vb[2], h/vb[3]
					tx, ty := 0.0, 0.0
					par := strings.Fields(a["preserveAspectRatio"])
					if len(par) == 0 {
						par = []string{"xMidYMid", "meet"}
					}
					if par[0] != "none" {
						if len(par) > 2 || len(par) > 1 && par[1] != "meet" {
							return nil, fmt.Errorf("SVG preserveAspectRatio slice is unsupported (requires clipping)")
						}
						align := par[0]
						if len(align) != 8 || !strings.Contains("xMin xMid xMax", align[:4]) || !strings.Contains("YMin YMid YMax", align[4:]) {
							return nil, fmt.Errorf("invalid preserveAspectRatio")
						}
						sx = math.Min(sx, sy)
						sy = sx
						if align[:4] == "xMid" {
							tx = (w - vb[2]*sx) / 2
						} else if align[:4] == "xMax" {
							tx = w - vb[2]*sx
						}
						if align[4:] == "YMid" {
							ty = (h - vb[3]*sy) / 2
						} else if align[4:] == "YMax" {
							ty = h - vb[3]*sy
						}
					} else if len(par) > 1 {
						return nil, fmt.Errorf("unsupported preserveAspectRatio")
					}
					root = root.mul(matrix{sx, 0, 0, sy, tx - vb[0]*sx, ty - vb[1]*sy})
				}
				state.m = root
			} else if t.Name.Local == "svg" {
				return nil, fmt.Errorf("nested SVG viewports are unsupported; flatten them first")
			}
			if a["transform"] != "" {
				m, e := transforms(a["transform"])
				if e != nil {
					return nil, e
				}
				state.m = state.m.mul(m)
			}
			switch t.Name.Local {
			case "svg":
			case "g":
				if len(stack) == 1 {
					if a["label"] != "" {
						state.layer = a["label"]
					} else if a["id"] != "" {
						state.layer = a["id"]
					}
					state.group = fmt.Sprintf("svg-group-%d", count)
				}
			case "title", "desc", "metadata", "defs", "namedview", "style":
				state.skip = true
			case "path", "rect", "circle", "ellipse", "line", "polygon", "polyline":
				if !state.skip {
					paths, e := svgShape(t.Name.Local, a, state.m, tolerance)
					if e != nil {
						return nil, fmt.Errorf("SVG %s %q: %w", t.Name.Local, a["id"], e)
					}
					group := state.group
					if group == "" {
						group = fmt.Sprintf("svg-shape-%d", count)
					}
					for _, p := range paths {
						p.Layer = state.layer
						p.Handle = a["id"]
						p.Group = group
						p.Compound = fmt.Sprintf("svg-shape-%d", count)
						p.FillRule = state.rule
						if state.fill == "none" {
							p.FillRule = "none"
						}
						for _, q := range p.Points {
							if math.IsNaN(q.X) || math.IsNaN(q.Y) || math.IsInf(q.X, 0) || math.IsInf(q.Y, 0) || math.Abs(q.X) > 1e9 || math.Abs(q.Y) > 1e9 {
								return nil, fmt.Errorf("excessive transformed SVG coordinate")
							}
						}
						points += len(p.Points)
						if points > maxPoints || len(doc.Paths) >= 2000 {
							return nil, fmt.Errorf("SVG geometry budget exceeded")
						}
						doc.Paths = append(doc.Paths, p)
					}
				}
			default:
				if !state.skip {
					return nil, fmt.Errorf("unsupported SVG element %q; convert text/effects to paths", t.Name.Local)
				}
			}
			stack = append(stack, state)
		case xml.EndElement:
			if len(stack) == 0 {
				return nil, fmt.Errorf("invalid SVG nesting")
			}
			stack = stack[:len(stack)-1]
			if len(stack) == 0 {
				ended = true
			}
		}
	}
	if !seenRoot || !ended || len(doc.Paths) == 0 {
		return nil, fmt.Errorf("SVG has no supported visible outlines")
	}
	outsideViewport := false
	for _, p := range doc.Paths {
		for _, q := range p.Points {
			if q.X < -1e-7 || q.Y < -1e-7 || q.X > viewportW+1e-7 || q.Y > viewportH+1e-7 {
				outsideViewport = true
			}
		}
	}
	if outsideViewport {
		doc.Warnings = append(doc.Warnings, "Artwork extends outside the SVG viewport; all source geometry was retained without page clipping. Review the full imported extent.")
	}
	return doc, nil
}
func svgShape(kind string, a map[string]string, m matrix, tolerance float64) ([]Path, error) {
	val := func(key string, def float64) (float64, error) {
		if a[key] == "" {
			return def, nil
		}
		return length(a[key])
	}
	values := func(keys ...string) ([]float64, error) {
		v := []float64{}
		for _, key := range keys {
			x, e := val(key, 0)
			if e != nil {
				return nil, e
			}
			v = append(v, x)
		}
		return v, nil
	}
	var d string
	switch kind {
	case "path":
		d = a["d"]
	case "line":
		v, e := values("x1", "y1", "x2", "y2")
		if e != nil {
			return nil, e
		}
		d = fmt.Sprintf("M%g %g L%g %g", v[0], v[1], v[2], v[3])
	case "polygon", "polyline":
		v, e := numberList(a["points"])
		if e != nil {
			return nil, e
		}
		if len(v) < 4 || len(v)%2 != 0 {
			return nil, fmt.Errorf("invalid points")
		}
		d = fmt.Sprintf("M%g %g", v[0], v[1])
		for i := 2; i < len(v); i += 2 {
			d += fmt.Sprintf("L%g %g", v[i], v[i+1])
		}
		if kind == "polygon" {
			d += "Z"
		}
	case "rect":
		v, e := values("x", "y", "width", "height", "rx", "ry")
		if e != nil {
			return nil, e
		}
		x, y, w, h, rx, ry := v[0], v[1], v[2], v[3], v[4], v[5]
		if w <= 0 || h <= 0 || rx < 0 || ry < 0 {
			return nil, fmt.Errorf("nonpositive rectangle size")
		}
		if a["rx"] == "" {
			rx = ry
		}
		if a["ry"] == "" {
			ry = rx
		}
		rx = math.Min(rx, w/2)
		ry = math.Min(ry, h/2)
		if rx == 0 || ry == 0 {
			d = fmt.Sprintf("M%g %g h%g v%g h%g Z", x, y, w, h, -w)
		} else {
			d = fmt.Sprintf("M%g %g H%g A%g %g 0 0 1 %g %g V%g A%g %g 0 0 1 %g %g H%g A%g %g 0 0 1 %g %g V%g A%g %g 0 0 1 %g %g Z", x+rx, y, x+w-rx, rx, ry, x+w, y+ry, y+h-ry, rx, ry, x+w-rx, y+h, x+rx, rx, ry, x, y+h-ry, y+ry, rx, ry, x+rx, y)
		}
	case "circle", "ellipse":
		v, e := values("cx", "cy", "rx", "ry")
		if e != nil {
			return nil, e
		}
		cx, cy, rx, ry := v[0], v[1], v[2], v[3]
		if kind == "circle" {
			rx, e = val("r", 0)
			ry = rx
			if e != nil {
				return nil, e
			}
		}
		if rx <= 0 || ry <= 0 {
			return nil, fmt.Errorf("nonpositive ellipse radius")
		}
		d = fmt.Sprintf("M%g %g A%g %g 0 1 0 %g %g A%g %g 0 1 0 %g %g Z", cx+rx, cy, rx, ry, cx-rx, cy, rx, ry, cx+rx, cy)
	}
	return svgPath(d, m, tolerance)
}
func svgPath(d string, m matrix, tolerance float64) ([]Path, error) {
	n := numbers{s: d}
	out := []Path{}
	p := Point{}
	start := p
	control := p
	var command, previous byte
	var points []Point
	closed := false
	generated := 0
	flush := func() {
		if len(points) > 1 {
			out = append(out, Path{Kind: "SVG", Closed: closed, Points: points})
			generated += len(points)
		}
		points = nil
		closed = false
	}
	add := func(q Point) error {
		v := m.point(q)
		if math.Abs(v.X) > 1e9 || math.Abs(v.Y) > 1e9 || math.IsNaN(v.X) || math.IsNaN(v.Y) {
			return fmt.Errorf("excessive transformed SVG coordinates")
		}
		if len(points) == 0 || dist(points[len(points)-1], v) > 0 {
			points = append(points, v)
		}
		if len(points) > maxPoints {
			return fmt.Errorf("SVG curve budget exceeded")
		}
		return nil
	}
	for {
		if generated+len(points) > maxPoints || len(out) > 2000 {
			return nil, fmt.Errorf("SVG path geometry budget exceeded")
		}
		n.space()
		if n.i == len(d) {
			break
		}
		if (d[n.i] >= 'A' && d[n.i] <= 'Z') || (d[n.i] >= 'a' && d[n.i] <= 'z') {
			command = d[n.i]
			n.i++
		} else if command == 0 {
			return nil, fmt.Errorf("SVG path command required")
		}
		upper := command
		if upper >= 'a' {
			upper -= 32
		}
		relative := command >= 'a'
		if upper == 'Z' {
			if len(points) == 0 {
				return nil, fmt.Errorf("close without subpath")
			}
			if e := add(start); e != nil {
				return nil, e
			}
			p = start
			closed = true
			flush()
			command = 0
			previous = 'Z'
			continue
		}
		counts := map[byte]int{'M': 2, 'L': 2, 'H': 1, 'V': 1, 'C': 6, 'S': 4, 'Q': 4, 'T': 2, 'A': 7}
		count, ok := counts[upper]
		if !ok {
			return nil, fmt.Errorf("unsupported SVG path command %c", command)
		}
		v := make([]float64, count)
		for i := range v {
			var e error
			if upper == 'A' && (i == 3 || i == 4) {
				v[i], e = n.flag()
			} else {
				v[i], e = n.number()
			}
			if e != nil {
				return nil, e
			}
		}
		pt := func(i int) Point {
			q := Point{v[i], v[i+1]}
			if relative {
				q.X += p.X
				q.Y += p.Y
			}
			return q
		}
		end := p
		var curve []Point
		switch upper {
		case 'M':
			flush()
			end = pt(0)
			start = end
			command = 'L'
			if relative {
				command = 'l'
			}
		case 'L':
			end = pt(0)
		case 'H':
			end.X = v[0]
			if relative {
				end.X += p.X
			}
		case 'V':
			end.Y = v[0]
			if relative {
				end.Y += p.Y
			}
		case 'C':
			end = pt(4)
			control = pt(2)
			curve = []Point{p, pt(0), control, end}
		case 'S':
			first := p
			if previous == 'C' || previous == 'S' {
				first = Point{2*p.X - control.X, 2*p.Y - control.Y}
			}
			end = pt(2)
			control = pt(0)
			curve = []Point{p, first, control, end}
		case 'Q':
			end = pt(2)
			control = pt(0)
			curve = []Point{p, control, end}
		case 'T':
			c := p
			if previous == 'Q' || previous == 'T' {
				c = Point{2*p.X - control.X, 2*p.Y - control.Y}
			}
			end = pt(0)
			control = c
			curve = []Point{p, c, end}
		case 'A':
			if len(points) == 0 && previous == 'Z' {
				if e := add(p); e != nil {
					return nil, e
				}
				start = p
			}
			end = pt(5)
			if len(points) == 0 {
				return nil, fmt.Errorf("path must start with moveto")
			}
			arcPoints, e := svgArc(p, end, v[0], v[1], v[2], v[3] != 0, v[4] != 0, m, tolerance)
			if e != nil {
				return nil, e
			}
			for _, q := range arcPoints {
				if e = add(q); e != nil {
					return nil, e
				}
			}
		}
		if upper != 'M' && len(points) == 0 {
			if previous == 'Z' {
				if e := add(p); e != nil {
					return nil, e
				}
				start = p
			} else {
				return nil, fmt.Errorf("path must start with moveto")
			}
		}
		if len(curve) > 0 {
			h := make([]homogeneous, len(curve))
			for i, q := range curve {
				w := m.point(q)
				h[i] = homogeneous{w.X, w.Y, 1}
			}
			if e := flatten(h, &points, 0, tolerance); e != nil {
				return nil, e
			}
		} else if e := add(end); e != nil {
			return nil, e
		}
		p = end
		previous = upper
	}
	flush()
	return out, nil
}
func svgArc(p, q Point, rx, ry, rotation float64, large, sweep bool, m matrix, tolerance float64) ([]Point, error) {
	rx = math.Abs(rx)
	ry = math.Abs(ry)
	if p == q {
		return nil, nil
	}
	if rx == 0 || ry == 0 {
		return []Point{q}, nil
	}
	phi := rotation * math.Pi / 180
	c, s := math.Cos(phi), math.Sin(phi)
	dx, dy := (p.X-q.X)/2, (p.Y-q.Y)/2
	xp, yp := c*dx+s*dy, -s*dx+c*dy
	lam := xp*xp/(rx*rx) + yp*yp/(ry*ry)
	if lam > 1 {
		r := math.Sqrt(lam)
		rx *= r
		ry *= r
	}
	numerator := rx*rx*ry*ry - rx*rx*yp*yp - ry*ry*xp*xp
	denom := rx*rx*yp*yp + ry*ry*xp*xp
	k := math.Sqrt(math.Max(0, numerator/denom))
	if large == sweep {
		k = -k
	}
	cxp, cyp := k*rx*yp/ry, -k*ry*xp/rx
	cx, cy := c*cxp-s*cyp+(p.X+q.X)/2, s*cxp+c*cyp+(p.Y+q.Y)/2
	start := math.Atan2((yp-cyp)/ry, (xp-cxp)/rx)
	end := math.Atan2((-yp-cyp)/ry, (-xp-cxp)/rx)
	delta := end - start
	if sweep && delta < 0 {
		delta += 2 * math.Pi
	}
	if !sweep && delta > 0 {
		delta -= 2 * math.Pi
	}
	// Frobenius norm bounds the affine magnification; sagitta bound uses largest radius.
	radius := math.Max(rx, ry) * math.Sqrt(m[0]*m[0]+m[1]*m[1]+m[2]*m[2]+m[3]*m[3])
	step := math.Pi / 2
	if radius > tolerance {
		step = math.Min(step, 2*math.Acos(math.Max(-1, 1-tolerance/radius)))
	}
	if step <= 0 || math.IsNaN(step) {
		return nil, fmt.Errorf("SVG arc is too large")
	}
	steps := int(math.Ceil(math.Abs(delta) / step))
	if steps > maxPoints {
		return nil, fmt.Errorf("SVG arc budget exceeded")
	}
	steps = max(steps, 1)
	out := make([]Point, steps)
	for i := 1; i <= steps; i++ {
		a := start + delta*float64(i)/float64(steps)
		x, y := rx*math.Cos(a), ry*math.Sin(a)
		out[i-1] = Point{c*x - s*y + cx, s*x + c*y + cy}
	}
	out[len(out)-1] = q
	return out, nil
}
