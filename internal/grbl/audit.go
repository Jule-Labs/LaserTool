package grbl

import (
	"fmt"
	"lasertool/internal/preview"
	"math"
	"strings"
)

type Audit struct {
	PlanID  string  `json:"planId"`
	Moves   int     `json:"moves"`
	Tabs    int     `json:"tabs"`
	Waits   int     `json:"waits"`
	Sweeps  int     `json:"sweeps"`
	Seconds float64 `json:"seconds"`
}

// AuditLinear reads the actual file through the virtual planner. The initial
// absolute seek starts at its destination because the machine position is
// unknown. Relative plans include the transfer from the declared head.
func AuditLinear(plan preview.Result, code string) (Audit, error) {
	var result Audit
	if !plan.RehearsalAllowed || len(plan.Paths) == 0 {
		return result, fmt.Errorf("preview required")
	}
	sender := New()
	sender.Connect()
	if e := sender.Load(plan.ID, code); e != nil {
		return result, e
	}
	result.PlanID = plan.ID
	round := func(v float64) float64 { return math.Round(v*1e6) / 1e6 }
	first := plan.Paths[0].Points[0]
	relative := plan.Placement.Mode == "relative"
	start := [2]float64{round(first.X), round(first.Y)}
	if relative {
		start = [2]float64{round(plan.Placement.X), round(plan.Placement.Y)}
	}
	blocks, sim, e := compileRehearsal(sender.lines, start)
	if e != nil {
		return result, e
	}
	result.Seconds = sim.Duration
	cursor := 0
	incremental := false
	next := func() (string, block) {
		for cursor < len(blocks) {
			b := blocks[cursor]
			text := strings.TrimSpace(sender.lines[cursor])
			cursor++
			switch text {
			case "G91":
				incremental = true
			case "G90", "G21 G90 G94 G17":
				incremental = false
			}
			if strings.HasPrefix(text, "G0 ") || strings.HasPrefix(text, "G1 ") || strings.HasPrefix(text, "G4 ") {
				return text, b
			}
		}
		return "", block{}
	}
	if !relative {
		l, b := next()
		if !strings.HasPrefix(l, "G0 ") || incremental || b.to != start || b.air || b.power != 0 {
			return result, fmt.Errorf("initial positioning mismatch")
		}
	}
	air := false
	for index, p := range plan.Paths {
		if p.Sweep {
			air = true
			result.Sweeps++
		}
		if p.Tab {
			result.Tabs++
		}
		travel := p.Kind == "travel"
		feed, power := p.TravelFeed, 0.
		word := "G1 "
		if travel {
			if feed <= 0 {
				feed = 3000
				word = "G0 "
			}
		} else {
			air = p.Operation.AirAssist
			feed = *p.Operation.Speed
			if p.Powered {
				power = *p.Operation.Power
			}
		}
		for k := 1; k < len(p.Points); k++ {
			a, b := p.Points[k-1], p.Points[k]
			l, v := next()
			closeXY := func(x, y float64, xy [2]float64) bool { return math.Hypot(round(x)-xy[0], round(y)-xy[1]) < 1e-7 }
			duration := 60 * math.Hypot(round(a.X)-round(b.X), round(a.Y)-round(b.Y)) / round(feed)
			if !strings.HasPrefix(l, word) || incremental != relative || !closeXY(a.X, a.Y, v.from) || !closeXY(b.X, b.Y, v.to) || air != v.air ||
				math.Abs(v.power-power) > 1e-6 || math.Abs(v.duration-duration) > 1e-6*math.Max(1, duration) {
				return result, fmt.Errorf("plan mismatch at %d.%d (program %d, layer %s, run %d, pass %d)", index, k, p.ProgramRun, p.LayerID, p.LayerRun, p.Pass)
			}
			result.Moves++
		}
		if c := p.Cooling; c != nil {
			remaining := c.Seconds
			if remaining > 0 {
				result.Waits++
			}
			for remaining > 1e-7 {
				l, b := next()
				if !strings.HasPrefix(l, "G4 ") || b.power != 0 || b.air != c.Air || math.Abs(b.duration-math.Min(60, remaining)) > 1e-7 {
					return result, fmt.Errorf("cooling mismatch at %d.cool", index)
				}
				remaining -= b.duration
			}
			air = false
		}
	}
	if extra, _ := next(); extra != "" || incremental {
		return result, fmt.Errorf("unexpected motion or missing absolute reset")
	}
	return result, nil
}
