package grbl

import (
	"lasertool/internal/artwork"
	"lasertool/internal/preview"
	"strings"
	"testing"
)

func TestAuditLinear(t *testing.T) {
	feed, power := 1200., 10.
	for _, mode := range []string{"relative", "bed"} {
		op := preview.Operation{Speed: &feed, Power: &power, AirAssist: true}
		plan := preview.Result{RehearsalAllowed: true, ID: "audit", Placement: preview.Placement{Mode: mode, X: 10, Y: 10}, Paths: []preview.Path{
			{Kind: "line", Powered: true, Operation: op, Points: []artwork.Point{{X: 10, Y: 10}, {X: 20, Y: 10}}, Cooling: &preview.Cooling{Seconds: 62, Air: true}},
			{Kind: "line", Powered: true, Operation: op, Points: []artwork.Point{{X: 20, Y: 10}, {X: 30, Y: 10}}}}}
		code, e := preview.Encode(plan)
		if e != nil {
			t.Fatal(e)
		}
		a, e := AuditLinear(plan, code)
		if e != nil || a.Moves != 2 || a.Seconds != 63 || a.Waits != 1 {
			t.Fatal(a, e, code)
		}
		for _, change := range [][2]string{{"F1200", "F999"}, {"M4 S100", "M4 S90"}, {"M8", "M9"}, {"G4 P2\n", ""}, {"G1 X", "G1 X1"}, {"G90\nM5 S0", "G91\nM5 S0"}} {
			modified := strings.Replace(code, change[0], change[1], 1)
			if _, e := AuditLinear(plan, modified); e == nil {
				t.Fatal(mode, change)
			}
		}
	}
}
