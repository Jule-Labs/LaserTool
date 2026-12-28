package artwork

import (
	"math"
	"strings"
	"testing"
)

func svg(body string) string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">` + body + `</svg>`
}
func svgBounds(doc *Document) (float64, float64, float64, float64) {
	x, y, X, Y := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, p := range doc.Paths {
		for _, q := range p.Points {
			x = math.Min(x, q.X)
			y = math.Min(y, q.Y)
			X = math.Max(X, q.X)
			Y = math.Max(Y, q.Y)
		}
	}
	return x, y, X, Y
}
func TestSVGPhysicalDimensionsTransformsAndHoles(t *testing.T) {
	d, e := ParseSVG([]byte(svg(`<g id="panel" transform="translate(10,20) scale(2,1)"><path fill-rule="evenodd" d="M0 0h30v20h-30z M5 5v10h20v-10z"/></g>`)))
	if e != nil {
		t.Fatal(e)
	}
	x, y, X, Y := svgBounds(d)
	if math.Abs(x-10) > 1e-10 || math.Abs(y-60) > 1e-10 || math.Abs(X-70) > 1e-10 || math.Abs(Y-80) > 1e-10 {
		t.Fatal(x, y, X, Y)
	}
	if len(d.Paths) != 2 || d.Paths[0].Group != d.Paths[1].Group || d.Paths[0].FillRule != "evenodd" || !d.Paths[1].Closed {
		t.Fatal(d.Paths)
	}
	d, e = ParseSVG([]byte(`<svg width="1in" height="25.4mm" viewBox="0 0 96 96"><rect width="96" height="96"/></svg>`))
	if e != nil {
		t.Fatal(e)
	}
	_, _, X, Y = svgBounds(d)
	if math.Abs(X-25.4) > 1e-9 || math.Abs(Y-25.4) > 1e-9 {
		t.Fatal(X, Y)
	}
}
func TestSVGCubicAndQuadraticFlatteningAfterTransform(t *testing.T) {
	d, e := ParseSVG([]byte(svg(`<path transform="matrix(2 .5 .2 1 0 0)" d="M0 0 C0 20 20 20 20 0 S40 -20 40 0 M0 40Q20 60 40 40T80 40"/>`)))
	if e != nil {
		t.Fatal(e)
	}
	p := d.Paths[0]
	for i := 0; i <= 1000; i++ {
		u := float64(i) / 1000
		v := 1 - u
		x := 60*u*u*v + 20*u*u*u
		y := 60 * u * v
		want := Point{2*x + .2*y, 100 - (.5*x + y)}
		best := math.Inf(1)
		for j := 1; j < len(p.Points); j++ {
			best = math.Min(best, segmentDistance(want, p.Points[j-1], p.Points[j]))
		}
		if best > Tolerance+1e-10 {
			t.Fatalf("transformed cubic error %g", best)
		}
	}
	if len(d.Paths) != 2 {
		t.Fatal(d.Paths)
	}
}
func TestSVGArcsAndShapes(t *testing.T) {
	d, e := ParseSVG([]byte(svg(`<circle cx="50" cy="50" r="20"/><ellipse cx="20" cy="20" rx="10" ry="5"/><rect x="1" y="1" width="10" height="20" rx="3"/><path d="M10 10 a10 10 0 0110 10"/>`)))
	if e != nil {
		t.Fatal(e)
	}
	if len(d.Paths) != 4 {
		t.Fatal(len(d.Paths))
	}
	for _, q := range d.Paths[0].Points {
		if math.Abs(math.Hypot(q.X-50, q.Y-50)-20) > 1e-8 {
			t.Fatal(q)
		}
	}
	end := d.Paths[3].Points[len(d.Paths[3].Points)-1]
	if math.Abs(end.X-20) > 1e-8 || math.Abs(end.Y-80) > 1e-8 {
		t.Fatal(end)
	}
}
func TestSVGAspectRatioAndPixelAssumption(t *testing.T) {
	d, e := ParseSVG([]byte(`<svg width="200mm" height="100mm" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>`))
	if e != nil {
		t.Fatal(e)
	}
	x, _, X, _ := svgBounds(d)
	if math.Abs(x-50) > 1e-9 || math.Abs(X-150) > 1e-9 {
		t.Fatal(x, X)
	}
	d, e = ParseSVG([]byte(`<svg viewBox="0 0 96 96"><rect width="96" height="96"/></svg>`))
	if e != nil {
		t.Fatal(e)
	}
	_, _, X, _ = svgBounds(d)
	if math.Abs(X-25.4) > 1e-9 || !strings.Contains(strings.Join(d.Warnings, " "), "96 CSS") {
		t.Fatal(X, d.Warnings)
	}
}
func TestSVGRejectsUnsupportedInsteadOfPlausibleSubstitute(t *testing.T) {
	for _, body := range []string{`<text>hello</text>`, `<image href="file:///etc/passwd"/>`, `<script>alert(1)</script>`, `<path d="M0 0L2 2" stroke-dasharray="1 1"/>`, `<g clip-path="url(#clip)"><rect width="10" height="10"/></g>`, `<path d="M0 0A10 10 0 2 1 20 20"/>`, `<path d="L20 20"/>`, `<path d="M1 1X2 3"/>`, `<rect width="10%" height="10"/>`, `<svg><rect width="10" height="10"/></svg>`} {
		if _, e := ParseSVG([]byte(svg(body))); e == nil {
			t.Fatalf("accepted %s", body)
		}
	}
	if _, e := ParseSVG([]byte(`<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>` + svg(`<rect width="10" height="10"/>`))); e == nil {
		t.Fatal("DTD accepted")
	}
}

func TestSVGMetadataCannotOverrideGeometryAndViewportIsExplicit(t *testing.T) {
	d, e := ParseSVG([]byte(svg(`<path xmlns:editor="urn:editor" editor:transform="scale(100)" d="M10 10L20 10"/>`)))
	if e != nil {
		t.Fatal(e)
	}
	x, _, X, _ := svgBounds(d)
	if math.Abs(x-10) > 1e-10 || math.Abs(X-20) > 1e-10 {
		t.Fatal("editor metadata changed geometry", x, X)
	}
	d, e = ParseSVG([]byte(svg(`<path d="M-10 10L20 10"/>`)))
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(strings.Join(d.Warnings, " "), "without page clipping") {
		t.Fatal("outside-page geometry silently retained")
	}
	for _, body := range []string{`<g systemLanguage="nl"><path d="M0 0L1 1"/></g>`, `<path fill="URL(#gradient)" d="M0 0L1 1"/>`, `<g overflow="hidden"><path d="M0 0L1 1"/></g>`} {
		if _, e = ParseSVG([]byte(svg(body))); e == nil {
			t.Fatal("unsupported conditional/effect accepted", body)
		}
	}
}
