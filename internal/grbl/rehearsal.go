package grbl

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// This model has no device transport. It interprets only the workshop encoder's
// dialect. Time is nominal feed time, excluding acceleration and controller lag.
const plannerSlots = 16

type Rehearsal struct {
	Position     [2]float64 `json:"position"`
	Executed     int        `json:"executed"`
	Queued       int        `json:"queued"`
	Power        float64    `json:"power"`
	Air          bool       `json:"air"`
	Seconds      float64    `json:"seconds"`
	Duration     float64    `json:"duration"`
	PoweredMoves int        `json:"poweredMoves"`
	Peak         float64    `json:"peak"`
	AirUsed      bool       `json:"airUsed"`
}
type block struct {
	from, to        [2]float64
	duration, power float64
	air             bool
}

func number(text string, max float64) (float64, error) {
	v, err := strconv.ParseFloat(text, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > max {
		return 0, fmt.Errorf("invalid value %q", text)
	}
	return v, nil
}
func compileRehearsal(lines []string, start [2]float64) ([]block, *Rehearsal, error) {
	if !withinBed(start[:]) {
		return nil, nil, fmt.Errorf("starting position outside bed")
	}
	pos := start
	r := &Rehearsal{Position: start}
	blocks := make([]block, 0, len(lines))
	var relative, air bool
	var power float64
	for i, raw := range lines {
		line := strings.TrimSpace(raw)
		words := strings.Fields(line)
		b := block{from: pos}
		fail := func(reason string) ([]block, *Rehearsal, error) {
			return nil, nil, fmt.Errorf("simulation preflight line %d: %s", i+1, reason)
		}
		switch line {
		case "M5 S0":
			power = 0
		case "M8":
			air = true
			r.AirUsed = true
		case "M9":
			air = false
		case "G21 G90 G94 G17", "G90":
			relative = false
		case "G91":
			relative = true
		case "G54", "G49", "G92.1":
		default:
			switch words[0] {
			case "G4":
				if power != 0 || len(words) != 2 || !strings.HasPrefix(words[1], "P") {
					return fail("cooling requires output off and a duration")
				}
				seconds, err := number(words[1][1:], 60)
				if err != nil || seconds <= 0 {
					return fail("invalid cooling duration")
				}
				b.duration = seconds
			case "M4":
				if len(words) != 2 || !strings.HasPrefix(words[1], "S") {
					return fail("expected M4 and a power setting")
				}
				value, err := number(words[1][1:], 1000)
				if err != nil {
					return fail(err.Error())
				}
				power = value / 10
			case "G0", "G1":
				rapid := words[0] == "G0"
				if rapid && power != 0 {
					return fail("travel with power armed")
				}
				feed := 0.0
				seen := map[byte]bool{}
				for _, w := range words[1:] {
					if seen[w[0]] {
						return fail("duplicate axis or feed")
					}
					seen[w[0]] = true
					switch w[0] {
					case 'X', 'Y':
						v, err := strconv.ParseFloat(w[1:], 64)
						if err != nil {
							return fail("invalid coordinate")
						}
						axis := int(w[0] - 'X')
						if relative {
							v += pos[axis]
						}
						if math.Abs(v) < 1e-8 {
							v = 0
						}
						if math.Abs(v-[]float64{400, 415}[axis]) < 1e-8 {
							v = []float64{400, 415}[axis]
						}
						pos[axis] = v
					case 'F':
						v, err := number(w[1:], 100000)
						if err != nil {
							return fail(err.Error())
						}
						feed = v
					default:
						return fail("unsupported motion word")
					}
				}
				if !seen['X'] && !seen['Y'] || !withinBed(pos[:]) {
					return fail("missing XY or outside 400 × 415 mm bed")
				}
				if rapid {
					feed = 3000
				} else if feed <= 0 {
					return fail("missing positive feed")
				}
				b.duration = distanceXY(b.from[:], pos[:]) * 60 / feed
				if math.IsInf(b.duration, 0) || b.duration > 86400 {
					return fail("move exceeds simulation duration limit")
				}
				if b.duration > 0 && power > 0 {
					b.power = power
					r.Peak = math.Max(power, r.Peak)
					r.PoweredMoves++
				}
			default:
				return fail("unsupported command " + words[0])
			}
		}
		b.to = pos
		b.air = air
		r.Duration += b.duration
		blocks = append(blocks, b)
	}
	if air || power != 0 {
		return nil, nil, fmt.Errorf("simulation requires final air and output off")
	}
	return blocks, r, nil
}

func (l *Lab) advancePlanner() {
	s := l.Sender
	r := s.Rehearsal
	if r == nil || l.stall || s.State != "Running" && s.State != "Finishing" {
		return
	}
	// Commands written this tick are not accepted until the next tick.
	for s.Acknowledged < s.Sent && s.Acknowledged-r.Executed < plannerSlots {
		s.Feed([]byte("[MSG:async ok is not an ack]\r\no"))
		s.Feed([]byte("k\r\n"))
	}
	budget := 0.1
	r.Power = 0
	for r.Executed < s.Acknowledged {
		b := l.blocks[r.Executed]
		r.Air = b.air
		dt := math.Min(budget, b.duration-l.elapsed)
		l.elapsed += dt
		r.Seconds += dt
		budget -= dt
		if l.elapsed < b.duration {
			for i := range 2 {
				l.head[i] = b.from[i] + (b.to[i]-b.from[i])*l.elapsed/b.duration
			}
			r.Power = b.power
			break
		}
		l.head = b.to
		l.elapsed = 0
		r.Executed++
	}
	r.Position = l.head
	r.Queued = s.Acknowledged - r.Executed
	if r.Queued > 0 || r.Executed < s.Total {
		s.Feed([]byte(fmt.Sprintf("<Run|MPos:%.3f,%.3f,0>\r\n", l.head[0], l.head[1])))
	}
}
