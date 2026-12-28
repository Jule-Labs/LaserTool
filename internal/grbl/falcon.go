package grbl

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// This is the user's captured Falcon profile, not hardware qualification.
type ProfileCheck struct {
	Key      string `json:"key"`
	Label    string `json:"label"`
	Expected string `json:"expected"`
	Observed string `json:"observed"`
	Status   string `json:"status"`
	Required bool   `json:"required"`
}

func FalconChecks(identity, settings []string) []ProfileCheck {
	checks := []ProfileCheck{}
	for _, v := range []struct{ key, label, prefix, want string }{{"firmware", "GRBL identity", "[VER:", "[VER:1.1f.20220810:]"}, {"vendor", "Creality build", "[software versions:", "[software versions: CV50-MASTER-Release V3.0.5 20231129-1110]"}} {
		c := ProfileCheck{Key: v.key, Label: v.label, Expected: v.want, Status: "missing", Required: true}
		for _, line := range identity {
			if strings.HasPrefix(line, v.prefix) {
				if c.Observed != "" {
					c.Status = "invalid"
					break
				}
				c.Observed = line
				c.Status = "mismatch"
				if line == v.want {
					c.Status = "match"
				}
			}
		}
		checks = append(checks, c)
	}
	values := map[string]string{}
	duplicates := map[string]bool{}
	for _, line := range settings {
		p := strings.SplitN(line, "=", 2)
		if len(p) == 2 {
			if _, ok := values[p[0]]; ok {
				duplicates[p[0]] = true
			}
			values[p[0]] = p[1]
		}
	}
	for _, v := range []struct {
		key, label, want string
		required         bool
	}{
		{"$13", "Status units (0 = mm)", "0", true},
		{"$30", "Maximum S value", "1000", true}, {"$31", "Minimum S value", "0", true}, {"$32", "Laser mode", "1", true},
		{"$130", "Configured X travel (mm)", "400", true}, {"$131", "Configured Y travel (mm)", "415", true},
		{"$20", "Soft limits", "0", false}, {"$21", "Hard limits", "1", false}, {"$22", "Homing enabled", "1", false}, {"$23", "Homing direction mask", "3", false},
		{"$27", "Homing pull-off (mm)", "5", false}, {"$100", "X steps/mm", "80", false}, {"$101", "Y steps/mm", "80", false},
		{"$110", "X maximum rate (mm/min)", "25000", false}, {"$111", "Y maximum rate (mm/min)", "8000", false},
	} {
		c := ProfileCheck{Key: v.key, Label: v.label, Expected: v.want, Observed: values[v.key], Status: "missing", Required: v.required}
		if c.Observed != "" {
			got, e := strconv.ParseFloat(c.Observed, 64)
			want, _ := strconv.ParseFloat(v.want, 64)
			c.Status = "mismatch"
			if e != nil || math.IsNaN(got) || math.IsInf(got, 0) || duplicates[v.key] {
				c.Status = "invalid"
			} else if got == want {
				c.Status = "match"
			}
		}
		checks = append(checks, c)
	}
	return checks
}
func requireFalconChecks(checks []ProfileCheck) error {
	for _, c := range checks {
		if c.Required && c.Status != "match" {
			return fmt.Errorf("simulator profile %s: %s (expected %s, observed %q)", c.Key, c.Status, c.Expected, c.Observed)
		}
	}
	return nil
}
