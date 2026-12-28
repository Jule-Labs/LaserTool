package grbl

import "testing"

func TestFalconProfileNumericValuesAndCriticalMismatch(t *testing.T) {
	identity := []string{"[VER:1.1f.20220810:]", "[software versions: CV50-MASTER-Release V3.0.5 20231129-1110]"}
	settings := []string{"$13=0", "$30=1000.0", "$31=0.000", "$32=1.0", "$130=400", "$131=415.000"}
	if e := requireFalconChecks(FalconChecks(identity, settings)); e != nil {
		t.Fatal(e)
	}
	for _, bad := range []string{"$13=1", "$30=NaN", "$31=-1", "$32=0", "$130=401", "$131=Inf", "$30=1000"} {
		changed := append(append([]string{}, settings...), bad)
		if e := requireFalconChecks(FalconChecks(identity, changed)); e == nil {
			t.Fatal("accepted conflicting or duplicate setting", bad)
		}
	}
	if e := requireFalconChecks(FalconChecks(identity, settings[:5])); e == nil {
		t.Fatal("missing travel accepted")
	}
	identity[1] = "[software versions: CV50-MASTER-Release V3.0.50]"
	if e := requireFalconChecks(FalconChecks(identity, settings)); e == nil {
		t.Fatal("different vendor build accepted")
	}
}

func TestSerialSnapshotOwnsDiagnosticSlices(t *testing.T) {
	l := NewSerialLab("unused")
	l.settings = []string{"$32=1"}
	l.identity = []string{"observed"}
	s := l.Snapshot()
	s.Settings[0] = "corrupted"
	s.Identity[0] = "corrupted"
	if l.settings[0] != "$32=1" || l.identity[0] != "observed" {
		t.Fatal("mutable snapshot")
	}
}
