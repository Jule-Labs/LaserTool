package grbl

import (
	"bytes"
	"fmt"
	"math"
)

// Lab deliberately has no transport implementation. Its fake controller buffers
// responses separately so fragmentation and completion lag exercise the parser.
type Lab struct {
	Sender                       *Sender
	head                         [2]float64
	jogFrom                      [2]float64
	jogElapsed, jogDuration      float64
	stall                        bool
	finishingTicks, stalledTicks int
	blocks                       []block
	elapsed                      float64
}

func NewLab() *Lab { return &Lab{Sender: New(), head: [2]float64{10, 10}} }
func (l *Lab) Action(action, id, code string) (Snapshot, error) {
	return l.ActionWithJog(action, id, code, nil)
}
func (l *Lab) ActionWithJog(action, id, code string, jog *JogRequest) (Snapshot, error) {
	return l.Request(action, id, code, jog, nil)
}
func (l *Lab) Request(action, id, code string, jog *JogRequest, start *[2]float64) (Snapshot, error) {
	s := l.Sender
	var err error
	switch action {
	case "snapshot":
	case "invalidate":
		if s.State == "Prepared (virtual)" {
			s.clear()
			s.State = "Connected / unready"
			s.Reason = "Project changed; load a new plan."
		}
	case "connect":
		if s.Active() {
			return s.Snapshot, fmt.Errorf("abort the active run or jog before reconnecting")
		}
		l.head = [2]float64{10, 10}
		s.Jog = nil
		s.Connect()
		l.stall = false
		l.stalledTicks = 0
		l.finishingTicks = 0
	case "jog":
		if !canJog(s) {
			err = fmt.Errorf("connect an idle simulator before jogging")
			break
		}
		target, e := JogTarget(l.head, jog)
		if e != nil {
			err = e
			break
		}
		s.clear()
		l.jogFrom = l.head
		l.jogElapsed = 0
		l.jogDuration = math.Hypot(jog.DX, jog.DY) / jog.Feed * 60000
		s.Jog = &JogState{Position: l.head, Target: target, Active: true}
		s.State = "Jogging (virtual)"
		s.Reason = "Finite in-memory jog; output remains off. Loaded plan discarded."
		s.log("jog requested with output off")
	case "jog-cancel":
		if s.State != "Jogging (virtual)" {
			err = fmt.Errorf("no active jog")
			break
		}
		s.Jog.Active = false
		s.Jog.Cancelled = true
		s.State = "Connected / unready"
		s.Reason = "In-memory jog cancelled; load a new plan."
	case "load":
		err = s.Load(id, code)
		if err == nil {
			origin := l.head
			if start != nil {
				origin = *start
			}
			l.blocks, s.Rehearsal, err = compileRehearsal(s.lines, origin)
			if err != nil {
				s.clear()
				s.State = "Connected / unready"
				s.Reason = err.Error()
			} else {
				l.elapsed = 0
				s.Jog = nil
				l.finishingTicks = 0
				l.stall = false
				l.stalledTicks = 0
			}
		}
	case "start":
		err = s.Start()
		if err == nil {
			l.head = s.Rehearsal.Position
		}
	case "pause":
		err = s.Pause()
	case "resume":
		err = s.Resume()
	case "abort":
		if s.Jog != nil {
			s.Jog.Active = false
		}
		s.Abort()
	case "disconnect":
		if s.Jog != nil {
			s.Jog.Active = false
		}
		s.Disconnect()
	case "alarm":
		s.Feed([]byte("ALARM:1\r\n"))
	case "reset":
		s.Feed([]byte("Grbl 1.1f ['$' for help]\r\n"))
	case "error":
		s.Feed([]byte("error:20\r\n"))
	case "stall":
		l.stall = !l.stall
		s.log(fmt.Sprintf("response stall: %t", l.stall))
	case "tick":
		if s.State == "Jogging (virtual)" {
			if !s.Jog.OutputOffAcknowledged {
				s.Jog.OutputOffAcknowledged = true
			} else {
				l.jogElapsed += 100
				factor := math.Min(1, l.jogElapsed/l.jogDuration)
				for i := range 2 {
					l.head[i] = l.jogFrom[i] + (s.Jog.Target[i]-l.jogFrom[i])*factor
				}
				s.Jog.Position = l.head
				if factor == 1 {
					s.Jog.Active = false
					s.State = "Connected / unready"
					s.Reason = "In-memory jog complete; load a new plan."
				}
			}
			break
		}
		if l.stall && s.State == "Finishing" {
			l.stalledTicks++
			if l.stalledTicks > 30 {
				s.Interrupt("Virtual controller stopped responding before final Idle.")
			}
		} else {
			l.stalledTicks = 0
		}
		// Full planner slots apply backpressure until the current motion completes.
		blocked := !l.stall && s.Rehearsal != nil && s.Rehearsal.Queued == plannerSlots
		if !blocked && s.State != "Paused" && s.State != "Pausing" {
			s.Advance(100)
		}
		l.advancePlanner()
		for i := 0; i < 5; i++ {
			output := s.NextWrite()
			if len(output) == 0 {
				break
			}
			if bytes.Equal(output, []byte{0x18}) {
				s.Feed([]byte("Grbl 1.1f ['$' for help]\r\n"))
				continue
			}
			if bytes.Equal(output, []byte{'!'}) {
				s.Feed([]byte(fmt.Sprintf("<Hold:1|MPos:%.3f,%.3f,0>\r\n", l.head[0], l.head[1])))
				s.Feed([]byte(fmt.Sprintf("<Hold:0|MPos:%.3f,%.3f,0>\r\n", l.head[0], l.head[1])))
				continue
			}
			if bytes.Equal(output, []byte{'~'}) {
				s.Feed([]byte(fmt.Sprintf("<Run|MPos:%.3f,%.3f,0>\r\n", l.head[0], l.head[1])))
				continue
			}

		}
		if s.State == "Finishing" && !l.stall && s.Rehearsal.Executed == s.Total {
			l.finishingTicks++
			if l.finishingTicks >= 3 {
				s.Feed([]byte(fmt.Sprintf("<Idle|MPos:%.3f,%.3f,0|FS:0,0>\r\n", l.head[0], l.head[1])))
				l.finishingTicks = 0
			}
		} else {
			l.finishingTicks = 0
		}
	default:
		err = fmt.Errorf("unknown virtual lab action")
	}
	if len(s.priority) == 1 && s.priority[0] == 0x18 {
		s.NextWrite()
		s.Feed([]byte("Grbl 1.1f ['$' for help]\r\n"))
	}
	if r := s.Rehearsal; r != nil {
		if s.State != "Running" && s.State != "Finishing" {
			r.Power = 0
		}
		if !s.Active() && s.State != "Prepared (virtual)" {
			r.Queued = 0
			r.Air = false
			l.blocks = nil
		}
	} else {
		l.blocks = nil
	}
	return s.Snapshot, err
}
