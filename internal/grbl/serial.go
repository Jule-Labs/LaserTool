package grbl

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"
	"time"
)

// SerialLab owns a single private simulator PTY, driven by a wall-clock loop.
// Transport success is required in full. Partial/failed writes invalidate the
// session; they never cause a line suffix, whole line or job to be replayed.
type SerialLab struct {
	writeFunc                           func([]byte) (int, error)
	machineState                        string
	loadedStatus                        string
	lastPosition                        string
	sender                              *Sender
	port                                io.ReadWriteCloser
	path                                string
	parser                              Parser
	phase                               string
	identity, settings                  []string
	now, deadline, lastStatus, lastPoll int64
	ready                               bool
	hasMachinePosition                  bool
	machinePosition                     [2]float64
	jogPhase                            string
	jogDeadline                         int64
	jogRequest                          JogRequest
	jogAck                              bool
}

func NewSerialLab(path string) *SerialLab { return &SerialLab{sender: New(), path: path} }
func (l *SerialLab) fail(reason string) {
	l.sender.Interrupt(reason)
	l.ready = false
	l.phase = ""
	l.jogPhase = ""
	if l.sender.Jog != nil {
		l.sender.Jog.Active = false
	}
	if l.port != nil {
		l.port.Write([]byte{0x18})
		l.port.Close()
		l.port = nil
	}
}
func (l *SerialLab) write(b []byte) bool {
	if len(b) == 0 {
		return true
	}
	var n int
	var e error
	if l.writeFunc != nil {
		n, e = l.writeFunc(b)
	} else {
		n, e = l.port.Write(b)
	}
	if e != nil || n != len(b) {
		l.fail("Pseudo-terminal write failed or was partial; session discarded without replay.")
		return false
	}
	return true
}
func (l *SerialLab) Snapshot() Snapshot {
	s := l.sender.Snapshot
	s.Log = append([]string(nil), s.Log...)
	s.Transport = "VirtualCNC PTY"
	s.Identity = append([]string(nil), l.identity...)
	s.Settings = append([]string(nil), l.settings...)
	s.ProfileChecks = FalconChecks(l.identity, l.settings)
	return s
}
func (l *SerialLab) Action(action, id, code string) (Snapshot, error) {
	return l.ActionWithJog(action, id, code, nil)
}
func (l *SerialLab) ActionWithJog(action, id, code string, jog *JogRequest) (Snapshot, error) {
	var err error
	s := l.sender
	switch action {
	case "snapshot", "tick":
	case "connect":
		if s.Active() {
			err = fmt.Errorf("abort or disconnect the active simulator run first")
			break
		}
		l.Close()
		l.parser = Parser{}
		l.identity = nil
		l.settings = nil
		l.ready = false
		l.hasMachinePosition = false
		l.jogPhase = ""
		s.Jog = nil
		port, openError := openPTY(l.path)
		if openError != nil {
			err = openError
			break
		}
		l.port = port
		for i := 0; i < 16; i++ {
			b := make([]byte, 4096)
			n, e := l.port.Read(b)
			if e != nil || n <= 0 {
				break
			}
		}
		s.Connect()
		s.State = "Connecting to VirtualCNC"
		s.Reason = "Resetting the private simulator and checking its identity/settings"
		l.phase = "reset"
		l.deadline = l.now + 10000
		l.write([]byte{0x18})
	case "jog":
		if !l.ready || !canJog(s) || l.machineState != "Idle" || l.now-l.lastStatus > 1500 || !l.hasMachinePosition {
			err = fmt.Errorf("fresh simulator Idle and machine position required before jogging")
			break
		}
		if jog == nil || jog.LimitOrigin == nil {
			err = fmt.Errorf("private simulator position evidence required for jog travel limits")
			break
		}
		_, e := JogTarget(*jog.LimitOrigin, jog)
		if e != nil {
			err = e
			break
		}
		s.clear()
		l.loadedStatus = ""
		l.jogRequest = *jog
		l.jogPhase = "off"
		l.jogDeadline = l.now + 3000
		l.jogAck = false
		s.Jog = &JogState{Position: l.machinePosition, Target: [2]float64{l.machinePosition[0] + jog.DX, l.machinePosition[1] + jog.DY}, Active: true}
		s.State = "Jogging (virtual)"
		s.Reason = "Private simulator finite jog; loaded plan discarded. Waiting for output-off acknowledgement."
		l.write([]byte("M5 S0\n"))
	case "jog-cancel":
		if l.jogPhase == "" {
			err = fmt.Errorf("no active simulator jog")
			break
		}
		s.Jog.Cancelled = true
		s.Reason = "Jog cancel requested; waiting for fresh Idle."
		if l.jogPhase != "off" {
			l.jogPhase = "cancel"
			l.jogDeadline = l.now + 3000
			l.write([]byte{0x85})
		}
	case "load":
		if !l.ready {
			err = fmt.Errorf("wait for the VirtualCNC identity and Idle checks")
		} else {
			if l.machineState != "Idle" || l.now-l.lastStatus > 1500 {
				err = fmt.Errorf("fresh Idle required before loading")
			} else {
				err = s.Load(id, code)
				l.loadedStatus = l.lastPosition
			}
		}
	case "start":
		if !l.ready || l.now-l.lastStatus > 1500 || l.machineState != "Idle" || l.loadedStatus != l.lastPosition {
			err = fmt.Errorf("fresh simulator status required")
		} else {
			err = s.Start()
		}
	case "pause":
		err = s.Pause()
	case "resume":
		err = s.Resume()
	case "abort":
		l.jogPhase = ""
		s.Abort()
		l.ready = false
	case "disconnect":
		if s.Active() {
			s.Abort()
			if l.port != nil {
				l.write(s.NextWrite())
			}
		}
		s.Disconnect()
		l.Close()
	case "invalidate":
		if s.State == "Prepared (virtual)" {
			s.clear()
			s.State = "Connected / unready"
			s.Reason = "Project changed; load a new plan."
		}
	default:
		err = fmt.Errorf("action is unavailable on the external simulator")
	}
	if l.port != nil && (action == "pause" || action == "resume" || action == "abort") {
		l.write(s.NextWrite())
	}
	return l.Snapshot(), err
}
func (s *Sender) Active() bool {
	return s.State == "Running" || s.State == "Finishing" || s.State == "Pausing" || s.State == "Paused" || s.State == "Jogging (virtual)"
}
func (l *SerialLab) Close() {
	if l.port != nil {
		if l.sender.Active() {
			l.port.Write([]byte{0x18})
		}
		l.port.Close()
		l.port = nil
	}
	l.ready = false
	l.phase = ""
	l.jogPhase = ""
	if l.sender.Jog != nil {
		l.sender.Jog.Active = false
	}
}
func (l *SerialLab) Step(ms int64) {
	l.now += ms
	if l.port == nil {
		return
	}
	// Drain bounded input first, so timely acks aren't expired by a scheduling gap.
	buf := make([]byte, 4096)
	for i := 0; i < 16; i++ {
		n, e := l.port.Read(buf)
		if e != nil {
			l.fail("VirtualCNC pseudo-terminal disconnected; no replay.")
			return
		}
		if n <= 0 {
			break
		}
		events, e := l.parser.Feed(buf[:n])
		if e != nil {
			l.fail(e.Error())
			return
		}
		for _, event := range events {
			if event.Kind == "status" {
				l.lastStatus = l.now
				l.machineState = event.State
				for _, field := range strings.Split(event.Raw, "|") {
					if strings.HasPrefix(field, "MPos:") || strings.HasPrefix(field, "WPos:") {
						l.lastPosition = field
						if strings.HasPrefix(field, "MPos:") {
							v := strings.Split(field[5:], ",")
							if len(v) == 3 {
								l.machinePosition[0], _ = strconv.ParseFloat(v[0], 64)
								l.machinePosition[1], _ = strconv.ParseFloat(v[1], 64)
								l.hasMachinePosition = true
								if l.sender.Jog != nil {
									l.sender.Jog.Position = l.machinePosition
								}
							}
						}
					}
				}
			}
			if l.jogPhase != "" {
				if !l.jogEvent(event) {
					return
				}
				continue
			}
			if l.phase != "" {
				l.sender.log("RX " + event.Raw)
				switch l.phase {
				case "reset":
					if event.Kind == "startup" {
						l.phase = "identity"
						if !l.write([]byte("$I\n")) {
							return
						}
					}
				case "identity":
					if event.Kind == "ack" {
						if e := requireFalconChecks(FalconChecks(l.identity, nil)[:2]); e != nil {
							l.fail(e.Error())
							return
						}
						l.phase = "settings"
						if !l.write([]byte("$$\n")) {
							return
						}
					} else {
						if event.Kind != "status" {
							l.identity = append(l.identity, event.Raw)
						}
					}
				case "settings":
					if event.Kind == "ack" {
						if e := requireFalconChecks(FalconChecks(l.identity, l.settings)); e != nil {
							l.fail(e.Error())
							return
						}
						l.phase = "idle"
						if !l.write([]byte("?")) {
							return
						}
					} else {
						if event.Kind != "status" {
							l.settings = append(l.settings, event.Raw)
						}
					}
				case "idle":
					if event.Kind == "status" && event.State == "Alarm" {
						l.fail("Simulator is alarm-locked; restart the private simulator. No automatic unlock.")
						return
					}
					if event.Kind == "status" && event.State == "Idle" {
						l.phase = ""
						l.ready = true
						l.sender.State = "Connected / unready"
						l.sender.Reason = "Private VirtualCNC Falcon identity/settings verified; hardware disabled."
					}
				}
				if len(l.identity) > 20 || len(l.settings) > 100 {
					l.fail("Oversized simulator handshake")
					return
				}
			} else {
				l.sender.Feed([]byte(event.Raw + "\n"))
			}
		}
	}
	if l.phase != "" && l.now > l.deadline {
		l.fail("Simulator handshake timeout")
		return
	}
	if l.jogPhase != "" && l.now > l.jogDeadline {
		l.fail("Simulator jog timed out; session invalidated without replay.")
		return
	}
	l.sender.Advance(ms)
	if l.port == nil {
		return
	}
	if !l.write(l.sender.NextWrite()) {
		return
	}
	if l.now-l.lastPoll >= 200 {
		l.lastPoll = l.now
		if !l.write([]byte("?")) {
			return
		}
	}
	if l.phase == "" && l.now-l.lastStatus > 3000 {
		l.fail("Simulator status timeout; state unknown; no replay.")
	}
}
func RunSerialLab(path string, input io.Reader, output io.Writer) error {
	l := NewSerialLab(path)
	l.sender.AckTimeout = 30000
	defer l.Close()
	type request struct {
		ID     int         `json:"id"`
		Action string      `json:"action"`
		JobID  string      `json:"jobId"`
		Code   string      `json:"code"`
		Jog    *JogRequest `json:"jog"`
	}
	requests := make(chan request, 8)
	done := make(chan error, 1)
	go func() {
		scan := bufio.NewScanner(input)
		scan.Buffer(make([]byte, 4096), 20*1024*1024)
		for scan.Scan() {
			var r request
			if e := json.Unmarshal(scan.Bytes(), &r); e != nil {
				done <- e
				return
			}
			requests <- r
		}
		done <- scan.Err()
	}()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	started := time.Now()
	last := int64(0)
	lastRequest := time.Now()
	encoder := json.NewEncoder(output)
	for {
		select {
		case err := <-done:
			return err
		case now := <-ticker.C:
			current := now.Sub(started).Milliseconds()
			l.Step(current - last)
			if l.sender.Active() && time.Since(lastRequest) > 8*time.Second {
				l.fail("Host request lease expired; private simulator session discarded without replay.")
			}
			last = current
		case r := <-requests:
			lastRequest = time.Now()
			s, e := l.ActionWithJog(r.Action, r.JobID, r.Code, r.Jog)
			value := map[string]any{"id": r.ID, "snapshot": s}
			if e != nil {
				value["error"] = e.Error()
			}
			if e = encoder.Encode(value); e != nil {
				return e
			}
		}
	}
}

// Jog acks never enter the streaming sender's line accounting.
func (l *SerialLab) jogEvent(e Event) bool {
	s := l.sender
	s.log("RX jog " + e.Raw)
	if e.Kind == "error" || e.Kind == "alarm" || e.Kind == "startup" || e.Kind == "status" && (strings.HasPrefix(e.State, "Door") || e.State == "Alarm" || e.State == "Sleep") {
		l.fail("Simulator jog interrupted by controller state: " + e.Raw)
		return false
	}
	if e.Kind == "ack" {
		if l.jogPhase == "off" {
			s.Jog.OutputOffAcknowledged = true
			if s.Jog.Cancelled {
				l.finishJog()
				return true
			}
			l.jogPhase = "move"
			l.jogDeadline = l.now + 5000 + int64(math.Hypot(l.jogRequest.DX, l.jogRequest.DY)/l.jogRequest.Feed*60000)
			return l.write(jogCommand(l.jogRequest))
		}
		if l.jogAck {
			l.fail("Unexpected acknowledgement during simulator jog")
			return false
		}
		l.jogAck = true
	}
	if e.Kind == "status" && e.State == "Idle" && l.jogAck {
		if !s.Jog.Cancelled && math.Hypot(l.machinePosition[0]-s.Jog.Target[0], l.machinePosition[1]-s.Jog.Target[1]) > .002 {
			l.fail("Simulator jog ended away from requested target")
			return false
		}
		l.finishJog()
	}
	return true
}
func (l *SerialLab) finishJog() {
	l.jogPhase = ""
	l.sender.Jog.Active = false
	l.sender.State = "Connected / unready"
	if l.sender.Jog.Cancelled {
		l.sender.Reason = "Private simulator jog cancelled; fresh Idle received. Load a new plan."
	} else {
		l.sender.Reason = "Private simulator jog complete; fresh Idle received. Load a new plan."
	}
}
