// Package grbl is a transport-free protocol model. It cannot open a serial port.
package grbl

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

type Event struct {
	Kind, Raw, State string
	Code             int
	Position         [3]float64
	HasPosition      bool
}
type Parser struct{ buffer []byte }

func (p *Parser) Feed(data []byte) ([]Event, error) {
	events := []Event{}
	for _, b := range data {
		if b == '\r' {
			continue
		}
		if b != '\n' {
			if b < 32 || b > 126 {
				return nil, fmt.Errorf("invalid controller byte")
			}
			p.buffer = append(p.buffer, b)
			if len(p.buffer) > 1024 {
				p.buffer = nil
				return nil, fmt.Errorf("controller line exceeds 1024 bytes")
			}
			continue
		}
		line := string(p.buffer)
		p.buffer = nil
		if line == "" {
			continue
		}
		e, err := parseLine(line)
		if err != nil {
			return nil, err
		}
		events = append(events, e)
	}
	return events, nil
}
func parseLine(line string) (Event, error) {
	e := Event{Raw: line, Kind: "message"}
	if line == "ok" {
		e.Kind = "ack"
		return e, nil
	}
	for _, prefix := range []string{"error:", "ALARM:"} {
		if strings.HasPrefix(line, prefix) {
			n, err := strconv.Atoi(strings.TrimPrefix(line, prefix))
			if err != nil || n < 1 || n > 999 {
				return e, fmt.Errorf("invalid controller error code")
			}
			e.Code = n
			if prefix == "error:" {
				e.Kind = "error"
			} else {
				e.Kind = "alarm"
			}
			return e, nil
		}
	}
	if strings.HasPrefix(line, "Grbl ") {
		e.Kind = "startup"
		return e, nil
	}
	if strings.HasPrefix(line, "<") {
		if !strings.HasSuffix(line, ">") {
			return e, fmt.Errorf("unterminated status")
		}
		fields := strings.Split(line[1:len(line)-1], "|")
		state := fields[0]
		base := strings.Split(state, ":")[0]
		valid := map[string]bool{"Idle": true, "Run": true, "Hold": true, "Door": true, "Jog": true, "Home": true, "Alarm": true, "Check": true, "Sleep": true}
		if !valid[base] {
			return e, fmt.Errorf("unknown controller state")
		}
		if base == "Hold" && state != "Hold:0" && state != "Hold:1" {
			return e, fmt.Errorf("unknown hold state")
		}
		if base == "Door" && state != "Door:0" && state != "Door:1" && state != "Door:2" && state != "Door:3" {
			return e, fmt.Errorf("unknown door state")
		}
		if base != "Door" && base != "Hold" && base != state {
			return e, fmt.Errorf("invalid status state")
		}
		e.Kind = "status"
		e.State = state
		for _, field := range fields[1:] {
			if strings.HasPrefix(field, "MPos:") || strings.HasPrefix(field, "WPos:") {
				values := strings.Split(field[5:], ",")
				if len(values) != 3 {
					return e, fmt.Errorf("invalid status position")
				}
				for i, s := range values {
					v, err := strconv.ParseFloat(s, 64)
					if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
						return e, fmt.Errorf("invalid status coordinate")
					}
					e.Position[i] = v
				}
				e.HasPosition = true
			}
		}
		return e, nil
	}
	if strings.HasPrefix(line, "[") && !strings.HasSuffix(line, "]") {
		return e, fmt.Errorf("unterminated controller message")
	}
	return e, nil
}

type pendingLine struct {
	Index, Bytes int
	SentAt       int64
}
type Snapshot struct {
	Rehearsal                *Rehearsal     `json:"rehearsal,omitempty"`
	Jog                      *JogState      `json:"jog,omitempty"`
	Transport                string         `json:"transport,omitempty"`
	Identity                 []string       `json:"identity,omitempty"`
	Settings                 []string       `json:"settings,omitempty"`
	ProfileChecks            []ProfileCheck `json:"profileChecks,omitempty"`
	Run                      int            `json:"run"`
	State                    string         `json:"state"`
	Session                  int            `json:"session"`
	JobID                    string         `json:"jobId"`
	Sent                     int            `json:"sent"`
	Acknowledged             int            `json:"acknowledged"`
	Total                    int            `json:"total"`
	OutstandingBytes         int            `json:"outstandingBytes"`
	Capacity                 int            `json:"capacity"`
	HardwareEnabled          bool           `json:"hardwareEnabled"`
	ReferenceVerified        bool           `json:"referenceVerified"`
	CommandedOffAcknowledged bool           `json:"commandedOffAcknowledged"`
	ResetObserved            bool           `json:"resetObserved"`
	Reason                   string         `json:"reason"`
	Log                      []string       `json:"log"`
}
type Sender struct {
	AckTimeout int64
	Snapshot
	lines      []string
	pending    []pendingLine
	priority   []byte
	parser     Parser
	connected  bool
	clock      int64
	awaitReset bool
}

func New() *Sender {
	return &Sender{Snapshot: Snapshot{State: "Disconnected", Capacity: 127, Log: []string{}}}
}
func (s *Sender) log(message string) {
	s.Log = append(s.Log, fmt.Sprintf("%06d %s", s.clock, message))
	if len(s.Log) > 120 {
		s.Log = s.Log[len(s.Log)-120:]
	}
}
func (s *Sender) clear() {
	s.Rehearsal = nil
	s.lines = nil
	s.pending = nil
	s.OutstandingBytes = 0
	s.priority = nil
	s.Sent = 0
	s.Acknowledged = 0
	s.Total = 0
	s.JobID = ""
	s.CommandedOffAcknowledged = false
	s.parser = Parser{}
}
func (s *Sender) Connect() {
	s.clear()
	s.Session++
	s.connected = true
	s.State = "Connected / unready"
	s.Reason = "Virtual controller only; no physical reference."
	s.ResetObserved = false
	s.awaitReset = false
	s.log("new virtual session; no replay")
}
func (s *Sender) Load(id, code string) error {
	if !s.connected {
		return fmt.Errorf("connect the virtual session first")
	}
	if s.State == "Running" || s.State == "Pausing" || s.State == "Paused" || s.State == "Finishing" || s.State == "Jogging (virtual)" {
		return fmt.Errorf("abort the active virtual run before loading another")
	}
	if s.State != "Connected / unready" && s.State != "Complete (virtual)" && s.State != "Prepared (virtual)" {
		return fmt.Errorf("reconnect after interruption, alarm or abort before loading a new virtual job")
	}
	if len(code) > 16*1024*1024 || id == "" {
		return fmt.Errorf("invalid job")
	}
	lines := []string{}
	for _, raw := range strings.Split(code, "\n") {
		line := strings.TrimSpace(raw)
		if line == "" || strings.HasPrefix(line, "(") {
			continue
		}
		if strings.ContainsAny(line, "$!?~\x18") || len(line) > 79 {
			return fmt.Errorf("job contains unsupported command or oversized line")
		}
		for _, c := range line {
			if c < 32 || c > 126 {
				return fmt.Errorf("non-ASCII job")
			}
		}
		lines = append(lines, line+"\n")
		if len(lines) > 500000 {
			return fmt.Errorf("job line budget exceeded")
		}
	}
	if len(lines) == 0 || strings.TrimSpace(lines[len(lines)-1]) != "M5 S0" {
		return fmt.Errorf("job must end with explicit output off")
	}
	s.clear()
	s.Run++
	s.lines = lines
	s.Total = len(lines)
	s.JobID = id
	s.State = "Prepared (virtual)"
	s.Reason = "Immutable offline plan loaded; hardware disabled."
	s.log("loaded " + id)
	return nil
}
func (s *Sender) Start() error {
	if s.State != "Prepared (virtual)" || !s.connected {
		return fmt.Errorf("load a plan into a connected virtual session first")
	}
	s.State = "Running"
	s.Reason = "Virtual execution"
	s.log("start")
	return nil
}
func (s *Sender) Pause() error {
	if s.State != "Running" && s.State != "Finishing" {
		return fmt.Errorf("no running job to hold")
	}
	s.State = "Pausing"
	s.priority = append(s.priority, '!')
	s.log("hold requested; waiting for Hold:0")
	return nil
}
func (s *Sender) Resume() error {
	if s.State != "Paused" || !s.connected {
		return fmt.Errorf("verified virtual hold required")
	}
	s.priority = append(s.priority, '~')
	s.State = "Running"
	if s.Sent == s.Total && len(s.pending) == 0 {
		s.State = "Finishing"
	}
	s.log("explicit resume")
	return nil
}
func (s *Sender) Abort() {
	if s.Jog != nil {
		s.Jog.Active = false
	}
	s.pending = nil
	s.OutstandingBytes = 0
	s.lines = nil
	s.priority = nil
	if s.connected {
		s.priority = []byte{0x18}
		s.awaitReset = true
	}
	s.State = "Aborted"
	s.Reason = "Unsent work discarded; reset requested. Physical stop unverified."
	s.awaitReset = true
	s.ResetObserved = false
	s.log("abort")
}
func (s *Sender) Interrupt(reason string) {
	if s.Jog != nil {
		s.Jog.Active = false
	}
	s.priority = nil
	s.pending = nil
	s.OutstandingBytes = 0
	s.lines = nil
	s.State = "Interrupted / state unknown"
	s.Reason = reason
	s.log(reason)
}
func (s *Sender) Disconnect() {
	active := s.Active()
	s.connected = false
	s.priority = nil
	if active {
		s.Interrupt("Connection lost; physical machine state unknown; no automatic replay.")
	} else {
		s.clear()
		s.State = "Disconnected"
	}
	s.log("disconnected")
}

// NextWrite bounds ordinary host backlog. Realtime bytes always bypass it.
func (s *Sender) NextWrite() []byte {
	if !s.connected {
		return nil
	}
	if len(s.priority) > 0 {
		p := append([]byte(nil), s.priority...)
		s.priority = nil
		s.log(fmt.Sprintf("TX realtime %x", p))
		return p
	}
	if s.State != "Running" {
		return nil
	}
	out := []byte{}
	for s.Sent < len(s.lines) {
		line := s.lines[s.Sent]
		if s.OutstandingBytes+len(line) > s.Capacity || len(out) > 0 && len(out)+len(line) > 64 {
			break
		}
		out = append(out, line...)
		s.pending = append(s.pending, pendingLine{s.Sent, len(line), s.clock})
		s.OutstandingBytes += len(line)
		s.Sent++
		if len(out) >= 64 {
			break
		}
	}
	if len(out) > 0 {
		s.log(fmt.Sprintf("TX %d bytes; outstanding %d/%d", len(out), s.OutstandingBytes, s.Capacity))
	}
	return out
}
func (s *Sender) Feed(data []byte) {
	if !s.connected {
		return
	}
	events, err := s.parser.Feed(data)
	if err != nil {
		s.Interrupt(err.Error())
		s.priority = []byte{0x18}
		s.awaitReset = true
		return
	}
	for _, e := range events {
		s.log("RX " + e.Raw)
		if s.awaitReset && e.Kind != "startup" {
			s.log("stale response ignored while awaiting reset banner")
			continue
		}
		switch e.Kind {
		case "ack":
			if len(s.pending) == 0 {
				s.Interrupt("Unexpected acknowledgement; byte accounting uncertain.")
				s.priority = []byte{0x18}
				s.awaitReset = true
				return
			}
			p := s.pending[0]
			s.pending = s.pending[1:]
			s.OutstandingBytes -= p.Bytes
			s.Acknowledged++
			if p.Index == s.Total-1 {
				s.CommandedOffAcknowledged = true
			}
			if s.Acknowledged == s.Total && s.State == "Running" {
				s.State = "Finishing"
				s.log("all lines acknowledged; awaiting fresh Idle")
			}
		case "error":
			s.Interrupt(fmt.Sprintf("Controller error %d; reset requested.", e.Code))
			s.priority = []byte{0x18}
			s.awaitReset = true
			return
		case "alarm":
			s.Interrupt(fmt.Sprintf("Controller alarm %d; queued work invalidated.", e.Code))
			s.State = "Alarm"
			s.priority = nil
			return
		case "startup":
			s.ResetObserved = true
			if s.awaitReset {
				s.awaitReset = false
				s.log("reset banner observed; physical stop remains unverified")
			} else {
				s.Interrupt("Unexpected reset/startup; reference and queued work invalidated.")
			}
			return
		case "status":
			switch {
			case e.State == "Idle" && s.State == "Finishing" && s.Acknowledged == s.Total && s.CommandedOffAcknowledged:
				s.State = "Complete (virtual)"
				s.Reason = "Fresh Idle followed final output-off acknowledgement; physical behavior unverified."
				s.log("virtual completion")
			case e.State == "Hold:1" && (s.State == "Running" || s.State == "Finishing"):
				s.State = "Pausing"
				s.log("controller is decelerating; ordinary output suspended")
			case e.State == "Run" && s.State == "Paused":
				s.Interrupt("Unexpected controller resume while paused")
			case e.State == "Hold:0" && s.State == "Pausing":
				s.State = "Paused"
				s.log("virtual hold confirmed")
			case e.State == "Hold:0" && s.State == "Running":
				s.State = "Paused"
				s.log("controller hold; explicit resume required")
			case strings.HasPrefix(e.State, "Door") || e.State == "Alarm" || e.State == "Sleep":
				s.Interrupt("Controller state " + e.State + " invalidates this run")
			}
		}
	}
}
func (s *Sender) Advance(ms int64) {
	if ms < 0 {
		return
	}
	s.clock += ms
	if len(s.pending) > 0 && s.clock-s.pending[0].SentAt > s.ackTimeout() {
		s.Interrupt("Acknowledgement timeout; reset requested; machine state unknown.")
		s.priority = []byte{0x18}
		s.awaitReset = true
	}
}

func (s *Sender) ackTimeout() int64 {
	if s.AckTimeout > 0 {
		return s.AckTimeout
	}
	return 3000
}
