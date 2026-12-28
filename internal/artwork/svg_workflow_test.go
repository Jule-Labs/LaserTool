package artwork

import (
	"math"
	"os"
	"strings"
	"testing"
)

func TestSyntheticPatternImport(t *testing.T) {
	for _, name := range []string{"perforations.svg", "diagonal.svg"} {
		data, e := os.ReadFile("../../tests/fixtures/svg/" + name)
		if e != nil {
			t.Fatal(e)
		}
		doc, e := ParseSVG(data)
		if e != nil || len(doc.Paths) != 14 {
			t.Fatal(name, e)
		}
		if !strings.Contains(strings.Join(doc.Warnings, " "), "sizing assumption") {
			t.Fatal("missing size assumption")
		}
	}
}
func TestSVGViewportStylesAndOpacity(t *testing.T) {
	svg := `<svg width="100%" viewBox="0 0 100 50"><defs><style>.ink{fill:none;}.ink{fill:#18233f;fill-rule:evenodd;opacity:1.0000;}</style></defs><path class="ink" fill="none" d="M0 0H100V50H0Z"/></svg>`
	d, e := ParseSVG([]byte(svg))
	if e != nil {
		t.Fatal(e)
	}
	if d.Paths[0].FillRule != "evenodd" || math.Abs(d.Paths[0].Points[1].X-100*25.4/96) > 1e-8 {
		t.Fatal(d)
	}
	d, e = ParseSVG([]byte(strings.Replace(svg, `class="ink" fill="none"`, `class="ink" fill="none" style="fill:none"`, 1)))
	if e != nil || d.Paths[0].FillRule != "none" {
		t.Fatal("inline precedence", e)
	}
	for _, css := range []string{"@import 'https://bad';", ".ink path{fill:red}", ".ink{fill:url(x)}", ".ink{fill:#000!important}", ".ink{opacity:.5}", ".ink{clip-path:none}", ".ink{transform:scale(2)}"} {
		bad := `<svg viewBox="0 0 10 10"><style>` + css + `</style><rect class="ink" width="5" height="5"/></svg>`
		if _, e := ParseSVG([]byte(bad)); e == nil {
			t.Fatal("accepted CSS", css)
		}
	}
	for _, size := range []string{`width="25.4mm"`, `height="12.7mm"`} {
		d, e := ParseSVG([]byte(`<svg ` + size + ` viewBox="0 0 100 50"><path d="M0 0H100V50Z"/></svg>`))
		if e != nil || math.Abs(d.Paths[0].Points[1].X-25.4) > 1e-8 {
			t.Fatal(size, e)
		}
	}
}
