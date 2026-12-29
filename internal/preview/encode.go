package preview

import (
	"fmt"
	"math"
	"strings"
)

// Encode consumes exactly the immutable paths shown in preview. It never opens
// a device. Export assumptions are visible in the file and must be qualified.
func Encode(plan Result) (string, error) {
	return encode(plan, nil)
}

type ArcReport struct {
	Arcs          int     `json:"arcs"`
	Replaced      int     `json:"replaced"`
	MaxDeviation  float64 `json:"maxDeviation"`
	StockFallback bool    `json:"stockFallback"`
}

// EncodeArcs is file-only. Rehearsal and live transports retain the linear plan.
func EncodeArcs(plan Result) (string, ArcReport, error) {
	report := ArcReport{StockFallback: len(plan.StockOutline) > 0}
	text, err := encode(plan, &report)
	return text, report, err
}

func encode(plan Result, report *ArcReport) (string, error) {
	if !plan.RehearsalAllowed || len(plan.Paths) == 0 {
		return "", fmt.Errorf("resolve all preflight errors before export")
	}
	var b strings.Builder
	for _, line := range []string{"(LaserTool OFFLINE EXPERIMENTAL export - hardware unqualified)", "(Requires GRBL 1.1 M4 laser mode; $32=1 $30=1000 $31=0)", "(Coordinates: G54 XY millimetres. Verify work origin and usable bounds.)", "(Clears G92 and tool offset. No automatic parking or return.)", "(Initial head position and initial travel are unverified.)", "(Compiler " + plan.Compiler + ")", "(Snapshot " + plan.ID + ")", "M5 S0", "M9", "G21 G90 G94 G17", "G54", "G92.1", "G49"} {
		b.WriteString(line + "\n")
	}
	format := func(n float64) string {
		if math.Abs(n) < .0000005 {
			n = 0
		}
		return strconvFloat(n)
	}
	var x, y float64
	positioned := false
	relative := plan.Placement.Mode == "relative"
	if relative {
		b.WriteString("(Current position: incremental deltas from selected job anchor)\nG91\n")
		x, y = math.Round(plan.Placement.X*1e6)/1e6, math.Round(plan.Placement.Y*1e6)/1e6
		positioned = true
	}
	move := func(code string, nx, ny float64, feed string) {
		nx, ny = math.Round(nx*1e6)/1e6, math.Round(ny*1e6)/1e6
		tx, ty := nx, ny
		if relative {
			tx -= x
			ty -= y
		}
		fmt.Fprintf(&b, "%s X%s Y%s%s\n", code, format(tx), format(ty), feed)
		x, y = nx, ny
	}
	air := false
	for _, path := range plan.Paths {
		first := path.Points[0]
		first.X, first.Y = math.Round(first.X*1e6)/1e6, math.Round(first.Y*1e6)/1e6
		if !positioned || math.Hypot(x-first.X, y-first.Y) > 1e-8 {
			b.WriteString("M5 S0\n")
			move("G0", first.X, first.Y, "")
			positioned = true
		}
		if path.Sweep {
			if path.Kind != "travel" || path.Powered || path.TravelFeed < 1 || path.TravelFeed > 100000 || !finite(path.TravelFeed) {
				return "", fmt.Errorf("invalid air sweep")
			}
			if !air {
				b.WriteString("M5 S0\nM8\n")
				air = true
			}
		}
		if path.Kind != "travel" && path.Operation.AirAssist != air {
			air = path.Operation.AirAssist
			if air {
				b.WriteString("M8\n")
			} else {
				b.WriteString("M9\n")
			}
		}
		if path.Kind == "travel" {
			b.WriteString("M5 S0\n")
		} else {
			if path.Operation.Speed == nil || path.Operation.Power == nil {
				return "", fmt.Errorf("missing resolved operation")
			}
			if path.Powered {
				fmt.Fprintf(&b, "M4 S%s\n", format(*path.Operation.Power*10))
			} else {
				b.WriteString("M5 S0\n")
			}
		}
		eligible := report != nil && !report.StockFallback && path.Kind == "line" && !path.Sweep &&
			(path.Operation.Kind == "cut" || path.Operation.Kind == "score")
		for k := 1; k < len(path.Points); {
			if eligible {
				if arc, ok := nextArc(path.Points[k-1:]); ok {
					k += arc.spans
					end := path.Points[k-1]
					move(arc.code, end.X, end.Y, " I"+format(arc.i)+" J"+format(arc.j)+" F"+format(*path.Operation.Speed))
					report.Arcs++
					report.Replaced += arc.spans
					report.MaxDeviation = max(report.MaxDeviation, arc.deviation)
					continue
				}
			}
			p := path.Points[k]
			k++
			if path.Kind == "travel" {
				if path.TravelFeed > 0 {
					move("G1", p.X, p.Y, " F"+format(path.TravelFeed))
				} else {
					move("G0", p.X, p.Y, "")
				}
			} else {
				move("G1", p.X, p.Y, " F"+format(*path.Operation.Speed))
			}
		}
		if c := path.Cooling; c != nil {
			if !finite(c.Seconds) || (c.Seconds < .001 && !(path.Sweep && c.Seconds == 0)) || c.Seconds > 3600 {
				return "", fmt.Errorf("invalid cooling time")
			}
			b.WriteString("M5 S0\n")
			if c.Air {
				if !air {
					b.WriteString("M8\n")
				}
			} else {
				b.WriteString("M9\n")
			}
			// Short chunks also work on controllers with a small dwell counter.
			for ms := int(math.Round(c.Seconds * 1000)); ms > 0; ms -= 60000 {
				fmt.Fprintf(&b, "G4 P%s\n", format(float64(min(ms, 60000))/1000))
			}
			if c.Air {
				b.WriteString("M9\n")
			}
			air = false
		}
	}
	b.WriteString("M5 S0\nM9\nG90\nM5 S0\n")
	if report != nil {
		fmt.Fprintf(&b, "(Experimental XY arcs %d replacing %d lines - fit limit 0.015 mm)\n", report.Arcs, report.Replaced)
	}
	if b.Len() > 16*1024*1024 {
		return "", fmt.Errorf("G-code exceeds export budget")
	}
	return b.String(), nil
}
func strconvFloat(n float64) string {
	return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.6f", n), "0"), ".")
}

func EncodeFrame(plan Result) (string, error) {
	if !plan.RehearsalAllowed || len(plan.Frame) < 2 {
		return "", fmt.Errorf("resolve preflight before virtual framing")
	}
	p := plan
	p.Paths = []Path{{Kind: "travel", Points: plan.Frame}}
	return Encode(p)
}
