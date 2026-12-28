package artwork

import (
	"encoding/json"
	"math"
	"os"
	"strings"
	"testing"
)

func fixture(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile("../../tests/fixtures/artwork/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return data
}
func TestFixtureGeometryAgainstIndependentOracle(t *testing.T) {
	var oracle struct {
		Files map[string]map[string][][2]float64 `json:"files"`
	}
	if err := json.Unmarshal(fixture(t, "curve-oracle.json"), &oracle); err != nil {
		t.Fatal(err)
	}
	for name, refs := range oracle.Files {
		t.Run(name, func(t *testing.T) {
			doc, err := Parse(fixture(t, name))
			if err != nil {
				t.Fatal(err)
			}
			want := 30
			if strings.HasPrefix(name, "curves") {
				want = 69
			}
			if len(doc.Paths) != want {
				t.Fatalf("paths %d != %d", len(doc.Paths), want)
			}
			for _, p := range doc.Paths {
				for _, r := range refs[p.Handle] {
					d := math.Inf(1)
					for i := 1; i < len(p.Points); i++ {
						d = math.Min(d, segmentDistance(Point{r[0], r[1]}, p.Points[i-1], p.Points[i]))
					}
					if d > Tolerance+1e-7 {
						t.Fatalf("%s %s: deviation %.8f mm", p.Kind, p.Handle, d)
					}
				}
			}
			if doc.Units != "mm" || len(doc.SHA256) != 64 {
				t.Fatal("missing provenance")
			}
		})
	}
}
func dxf(body, units string) []byte {
	return []byte("0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n" + units + "\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n" + body + "0\nENDSEC\n0\nEOF\n")
}

const line = "0\nLINE\n10\n0\n20\n0\n11\n1\n21\n1\n"

func TestUnitsAndRejection(t *testing.T) {
	doc, err := Parse(dxf(line, "1"))
	if err != nil {
		t.Fatal(err)
	}
	if doc.Paths[0].Points[1].X != 25.4 {
		t.Fatal("inch conversion")
	}
	for name, data := range map[string][]byte{
		"unitless": dxf(line, "0"), "unknown entity": dxf(line+"0\nTEXT\n1\nhello\n", "4"), "nonfinite": dxf(strings.Replace(line, "11\n1", "11\nNaN", 1), "4"), "3D": dxf(line+"30\n1\n", "4"), "bad extrusion": dxf(line+"230\n-1\n", "4"), "truncated": []byte("0\nSECTION\n2"), "oversized": make([]byte, MaxBytes+1), "missing endpoint": dxf("0\nLINE\n10\n0\n20\n0\n", "4"),
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := Parse(data); err == nil {
				t.Fatal("accepted invalid/unsupported file")
			}
		})
	}
}
func TestRationalWeightsAreNotIgnored(t *testing.T) {
	body := "0\nSPLINE\n70\n12\n71\n2\n72\n6\n73\n3\n40\n0\n40\n0\n40\n0\n40\n1\n40\n1\n40\n1\n41\n1\n41\n0.7071067811865476\n41\n1\n10\n1\n20\n0\n10\n1\n20\n1\n10\n0\n20\n1\n"
	doc, err := Parse(dxf(body, "4"))
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range doc.Paths[0].Points {
		if math.Abs(math.Hypot(p.X, p.Y)-1) > 1e-12 {
			t.Fatal("quarter circle not preserved")
		}
	}
	for _, changed := range []string{strings.Replace(body, "41\n1", "41\n0", 1), strings.Replace(body, "40\n0", "40\n-1", 1), strings.Replace(body, "70\n12", "70\n14", 1)} {
		if _, err := Parse(dxf(changed, "4")); err == nil {
			t.Fatal("accepted unsupported spline")
		}
	}
}
func TestArcBulgeAndSmallCircle(t *testing.T) {
	for _, radius := range []string{"0.001", "10"} {
		doc, err := Parse(dxf("0\nCIRCLE\n10\n0\n20\n0\n40\n"+radius+"\n", "4"))
		if err != nil {
			t.Fatal(err)
		}
		if len(doc.Paths[0].Points) < 5 {
			t.Fatal("small circle collapsed")
		}
	}
	for _, bulge := range []string{"2", "-2", "0.41421356237309503"} {
		doc, err := Parse(dxf("0\nLWPOLYLINE\n90\n2\n70\n0\n10\n0\n20\n0\n42\n"+bulge+"\n10\n10\n20\n0\n", "4"))
		if err != nil {
			t.Fatal(err)
		}
		p := doc.Paths[0].Points
		if p[0] != (Point{0, 0}) || p[len(p)-1] != (Point{10, 0}) {
			t.Fatal("bulge endpoints changed")
		}
	}
}

func TestArcSweepAndAmbiguousCircle(t *testing.T) {
	body := "0\nARC\n10\n0\n20\n0\n40\n10\n50\n350\n51\n10\n"
	doc, err := Parse(dxf(body, "4"))
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range doc.Paths[0].Points {
		if p.X < 9.8 {
			t.Fatal("arc took the long sweep")
		}
	}
	if _, err := Parse(dxf(strings.Replace(body, "51\n10", "51\n350", 1), "4")); err == nil {
		t.Fatal("ambiguous ARC accepted")
	}
}
