package grbl

import (
	"fmt"
	"math"
)

type JogRequest struct {
	LimitOrigin *[2]float64 `json:"limitOrigin,omitempty"`
	DX          float64     `json:"dx"`
	DY          float64     `json:"dy"`
	Feed        float64     `json:"feed"`
}
type JogState struct {
	Position              [2]float64 `json:"position"`
	Target                [2]float64 `json:"target"`
	Active                bool       `json:"active"`
	Cancelled             bool       `json:"cancelled"`
	OutputOffAcknowledged bool       `json:"outputOffAcknowledged"`
}

func JogTarget(position [2]float64, request *JogRequest) ([2]float64, error) {
	if request == nil {
		return position, fmt.Errorf("finite jog parameters required")
	}
	for _, v := range []float64{position[0], position[1], request.DX, request.DY, request.Feed} {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return position, fmt.Errorf("finite jog parameters required")
		}
	}
	distance := math.Hypot(request.DX, request.DY)
	if distance < .001 || distance > 10 || request.Feed < 100 || request.Feed > 3000 {
		return position, fmt.Errorf("jog must be 0.001–10 mm at 100–3000 mm/min")
	}
	target := [2]float64{position[0] + request.DX, position[1] + request.DY}
	if target[0] < 0 || target[1] < 0 || target[0] > 400 || target[1] > 415 {
		return position, fmt.Errorf("jog would leave simulated 400 × 415 mm travel")
	}
	return target, nil
}
func canJog(s *Sender) bool {
	return s.connected && (s.State == "Connected / unready" || s.State == "Prepared (virtual)" || s.State == "Complete (virtual)")
}

// This command is emitted only by the already restricted private-PTY adapter.
func jogCommand(r JogRequest) []byte {
	return []byte(fmt.Sprintf("$J=G91 G21 X%.6f Y%.6f F%.3f\n", r.DX, r.DY, r.Feed))
}
