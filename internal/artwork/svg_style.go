package artwork

import (
	"encoding/xml"
	"fmt"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Bounded, non-executing CSS subset: flat class selectors, in source order.
// Presentation attributes < class rules < inline declarations. No fetches,
// combinators, importance, at-rules, variables or executable constructs.
type cssRule struct {
	class      string
	properties map[string]string
}

var cssClass = regexp.MustCompile(`^\.[A-Za-z_][A-Za-z0-9_-]*$`)
var hexPaint = regexp.MustCompile(`^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$`)

func solidPaint(v string) bool {
	if hexPaint.MatchString(v) {
		return true
	}
	switch strings.ToLower(v) {
	case "none", "black", "white", "red", "green", "blue", "yellow", "gray", "grey", "navy", "orange", "purple", "lime", "aqua", "teal", "silver", "maroon", "olive", "fuchsia":
		return true
	}
	return false
}
func opaque(v string) bool {
	n, e := strconv.ParseFloat(strings.TrimSpace(v), 64)
	return e == nil && n == 1
}
func svgCSS(data []byte) ([]cssRule, error) {
	d := xml.NewDecoder(strings.NewReader(string(data)))
	rules := []cssRule{}
	depth, count := 0, 0
	for {
		t, e := d.Token()
		if e == io.EOF {
			return rules, nil
		}
		if e != nil {
			return nil, e
		}
		switch t := t.(type) {
		case xml.StartElement:
			depth++
			count++
			if depth > 64 || count > 4000 {
				return nil, fmt.Errorf("SVG element/depth limit exceeded")
			}
			if t.Name.Local != "style" {
				continue
			}
			for _, a := range t.Attr {
				if a.Name.Local != "type" || a.Value != "text/css" {
					return nil, fmt.Errorf("unsupported SVG stylesheet attribute")
				}
			}
			var content strings.Builder
			for {
				token, e := d.Token()
				if e != nil {
					return nil, e
				}
				switch v := token.(type) {
				case xml.CharData:
					content.Write(v)
				case xml.EndElement:
					depth--
					goto parsed
				default:
					return nil, fmt.Errorf("unsupported SVG stylesheet content")
				}
			}
		parsed:
			css := strings.TrimSpace(content.String())
			if len(css) > 65536 {
				return nil, fmt.Errorf("SVG stylesheet exceeds limit")
			}
			for css != "" {
				open, close := strings.IndexByte(css, '{'), strings.IndexByte(css, '}')
				if open < 1 || close < open {
					return nil, fmt.Errorf("unsupported SVG CSS syntax")
				}
				selector := strings.TrimSpace(css[:open])
				if !cssClass.MatchString(selector) {
					return nil, fmt.Errorf("SVG CSS supports only single class selectors")
				}
				properties := map[string]string{}
				for _, part := range strings.Split(css[open+1:close], ";") {
					if strings.TrimSpace(part) == "" {
						continue
					}
					kv := strings.SplitN(part, ":", 2)
					if len(kv) != 2 {
						return nil, fmt.Errorf("invalid SVG CSS declaration")
					}
					k, v := strings.TrimSpace(kv[0]), strings.TrimSpace(kv[1])
					valid := false
					switch k {
					case "fill", "stroke":
						valid = solidPaint(v)
					case "fill-rule":
						valid = v == "nonzero" || v == "evenodd"
					case "opacity", "fill-opacity", "stroke-opacity":
						valid = opaque(v)
					}
					if !valid {
						return nil, fmt.Errorf("unsupported SVG CSS property/value %q", k)
					}
					properties[k] = v
				}
				rules = append(rules, cssRule{selector[1:], properties})
				if len(rules) > 256 {
					return nil, fmt.Errorf("SVG CSS rule limit exceeded")
				}
				css = strings.TrimSpace(css[close+1:])
			}
		case xml.EndElement:
			depth--
		}
	}
}
func svgViewport(width, height string, vb []float64) (w, h float64, inferred bool, err error) {
	resolve := func(v string) (float64, bool, error) {
		v = strings.TrimSpace(v)
		if v == "" {
			return 0, false, nil
		}
		if strings.HasSuffix(v, "%") {
			n, e := strconv.ParseFloat(strings.TrimSuffix(v, "%"), 64)
			if e != nil || math.IsNaN(n) || math.IsInf(n, 0) || n <= 0 || n > 1e7 {
				return 0, false, fmt.Errorf("invalid SVG relative size")
			}
			return 0, false, nil
		}
		n, e := length(v)
		return n, true, e
	}
	w, wok, e := resolve(width)
	if e != nil {
		return 0, 0, false, e
	}
	h, hok, e := resolve(height)
	if e != nil {
		return 0, 0, false, e
	}
	if !wok || !hok {
		if len(vb) != 4 {
			return 0, 0, false, fmt.Errorf("SVG unresolved size requires a valid viewBox")
		}
		inferred = true
		switch {
		case wok:
			h = w * vb[3] / vb[2]
		case hok:
			w = h * vb[2] / vb[3]
		default:
			w, h = vb[2], vb[3]
		}
	}
	if !strings.ContainsAny(width, "micpt") || strings.HasSuffix(width, "px") {
		inferred = true
	}
	return w, h, inferred, nil
}
