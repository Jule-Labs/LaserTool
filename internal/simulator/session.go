// Package simulator is deliberately the only controller implementation in Stage 0.
// It has no serial, USB, network, filesystem-device or manufacturing output API.
package simulator

import "fmt"

type Snapshot struct {
	State           string   `json:"state"`
	RawState        string   `json:"rawState"`
	Connected       bool     `json:"connected"`
	HardwareEnabled bool     `json:"hardwareEnabled"`
	Reference       string   `json:"reference"`
	Firmware        string   `json:"firmware"`
	Log             []string `json:"log"`
}

type Session struct{ Snapshot }

func New() *Session {
	return &Session{Snapshot{State: "Disconnected", RawState: "Unknown", Reference: "Unknown", Log: []string{}}}
}

func (s *Session) record(lines ...string) {
	s.Log = append(s.Log, lines...)
	if len(s.Log) > 100 {
		s.Log = s.Log[len(s.Log)-100:]
	}
}

// Execute accepts intent names only. There is no raw G-code or device-path escape hatch.
func (s *Session) Execute(action string) error {
	switch action {
	case "connect":
		if s.Connected {
			return fmt.Errorf("already connected")
		}
		s.Connected = true
		s.State, s.RawState, s.Reference = "Connected / not ready", "Idle", "Unknown"
		s.Firmware = "GRBL 1.1h (simulated)"
		s.record("SIM RX Grbl 1.1h ['$' for help]", "SIM TX $I", "SIM RX [VER:1.1h:SIMULATOR]", "SIM RX ok", "SIM TX $$", "SIM RX $30=1000", "SIM RX $31=0", "SIM RX $32=1", "SIM RX ok")
	case "status":
		if !s.Connected {
			return fmt.Errorf("simulator is disconnected")
		}
		s.record("SIM TX ?", fmt.Sprintf("SIM RX <%s|MPos:0.000,0.000,0.000|FS:0,0>", s.RawState))
	case "alarm":
		if !s.Connected {
			return fmt.Errorf("simulator is disconnected")
		}
		s.State, s.RawState, s.Reference = "Alarm", "Alarm", "Unknown"
		s.record("SIM RX ALARM:1", "Simulation fault: reference invalidated; reconnect to begin a new session.")
	case "reset":
		if !s.Connected {
			return fmt.Errorf("simulator is disconnected")
		}
		s.State, s.RawState, s.Reference = "Interrupted / state unknown", "Unknown", "Unknown"
		s.record("SIM RX Grbl 1.1h ['$' for help]", "Unexpected reset: review required; no work replayed.")
	case "drop", "disconnect":
		s.Connected, s.RawState, s.Reference, s.Firmware = false, "Unknown", "Unknown", ""
		s.State = "Disconnected"
		if action == "drop" {
			s.State = "Interrupted / state unknown"
		}
		s.record("SIM connection closed; no work replayed.")
	default:
		return fmt.Errorf("action %q is unavailable: Stage 0 allows simulation only", action)
	}
	return nil
}
