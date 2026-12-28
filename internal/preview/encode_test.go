package preview

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"testing"
)

// Independent, deliberately small decoder for the emitted modal subset. It does
// not call compiler geometry/formatting helpers and checks every output move.
type decodedMove struct {
	x, y, feed, power float64
	rapid             bool
}

func decode(code string) ([]decodedMove, error) {
	moves := []decodedMove{}
	units, absolute := false, false
	px, py := 0.0, 0.0
	air := false
	mode := 5
	power, feed := 0.0, 0.0
	for _, line := range strings.Split(code, "\n") {
		if line == "" || strings.HasPrefix(line, "(") {
			continue
		}
		if len(line) > 79 {
			return nil, fmt.Errorf("line too long")
		}
		x, y := math.NaN(), math.NaN()
		motion := -1
		for _, word := range strings.Fields(line) {
			v, e := strconv.ParseFloat(word[1:], 64)
			if e != nil {
				return nil, e
			}
			switch word[0] {
			case 'G':
				switch v {
				case 21:
					units = true
				case 91:
					absolute = false
				case 90:
					absolute = true
				case 0:
					motion = 0
				case 1:
					motion = 1
				case 94, 17, 54, 92.1, 49:
				default:
					return nil, fmt.Errorf("unexpected G code %s", word)
				}
			case 'M':
				if v == 8 {
					air = true
					continue
				}
				if v == 9 {
					air = false
					continue
				}
				if v != 4 && v != 5 {
					return nil, fmt.Errorf("unexpected M code")
				}
				mode = int(v)
			case 'S':
				power = v
			case 'F':
				feed = v
			case 'X':
				x = v
			case 'Y':
				y = v
			default:
				return nil, fmt.Errorf("unknown word")
			}
		}
		if motion >= 0 {
			if !units || math.IsNaN(x) || math.IsNaN(y) {
				return nil, fmt.Errorf("unsafe/incomplete motion setup")
			}
			if !absolute {
				x += px
				y += py
			}
			px, py = x, y
			actual := 0.0
			if mode == 4 && motion == 1 {
				actual = power
			}
			moves = append(moves, decodedMove{x, y, feed, actual, motion == 0})
		}
	}
	if mode != 5 || power != 0 || air || !absolute {
		return nil, fmt.Errorf("output not disabled at end")
	}
	return moves, nil
}
func TestEncoderMatchesPreviewIncludingUnpoweredOverscan(t *testing.T) {
	for _, fill := range []bool{false, true} {
		q := ringRequest()
		if fill {
			op := &q.Layout.Layers[0].Operation
			op.Kind = "fill"
			op.Interval = 2
			op.Overscan = 1
		}
		plan, e := Build(q)
		if e != nil {
			t.Fatal(e)
		}
		code, e := Encode(plan)
		if e != nil {
			t.Fatal(e)
		}
		moves, e := decode(code)
		if e != nil {
			t.Fatal(e)
		}
		if moves[0].power != 0 || !moves[0].rapid {
			t.Fatal("initial move powered")
		}
		moves = moves[1:]
		expected := 0
		for _, p := range plan.Paths {
			for _, point := range p.Points[1:] {
				if expected >= len(moves) {
					t.Fatal("missing emitted move")
				}
				m := moves[expected]
				expected++
				if math.Hypot(m.x-point.X, m.y-point.Y) > .000001 {
					t.Fatal("geometry differs from preview", m, point)
				}
				power := 0.0
				if p.Powered {
					power = *p.Operation.Power * 10
				}
				if math.Abs(m.power-power) > 1e-7 {
					t.Fatal("power differs", m, p.Kind)
				}
				if p.Kind == "travel" && p.TravelFeed > 0 && (m.rapid || math.Abs(m.feed-p.TravelFeed) > 1e-7) {
					t.Fatal("overscan feed differs")
				}
			}
		}
		if expected != len(moves) {
			t.Fatal("extra emitted moves")
		}
		again, _ := Encode(plan)
		if code != again {
			t.Fatal("nondeterministic output")
		}
	}
}
func TestEncoderRejectsUnresolvedPlan(t *testing.T) {
	q := ringRequest()
	q.Layout.Layers[0].Operation.Speed = nil
	p, e := Build(q)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = Encode(p); e == nil {
		t.Fatal("export accepted missing settings")
	}
}
