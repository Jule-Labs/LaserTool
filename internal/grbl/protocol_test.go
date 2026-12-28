package grbl

import (
	"bytes"
	"strings"
	"testing"
)

const job = "M5 S0\nG21 G90 G94 G17\nG54\nG92.1\nG49\nG0 X10 Y10\nM4 S100\nG1 X20 Y20 F1000\nM5 S0\n"

func loaded(t *testing.T) *Sender {
	s := New()
	s.Connect()
	if e := s.Load("job", job); e != nil {
		t.Fatal(e)
	}
	if e := s.Start(); e != nil {
		t.Fatal(e)
	}
	return s
}
func TestFragmentedParserDoesNotConfusePushMessagesAndAcknowledgements(t *testing.T) {
	p := Parser{}
	events, e := p.Feed([]byte("[MSG:ok]\r\n<Run|MPos:1,2,3>\r\no"))
	if e != nil || len(events) != 2 {
		t.Fatal(e, events)
	}
	events, e = p.Feed([]byte("k\r\n>G54:ok\r\nerror:20\r\n"))
	if e != nil || len(events) != 3 || events[0].Kind != "ack" || events[1].Kind == "ack" || events[2].Kind != "error" {
		t.Fatal(e, events)
	}
	if _, e = p.Feed([]byte("<Idle|MPos:NaN,0,0>\n")); e == nil {
		t.Fatal("invalid coordinate accepted")
	}
}
func TestExactByteAccountingAndFinishingRequiresFreshIdle(t *testing.T) {
	s := loaded(t)
	for s.State == "Running" {
		out := s.NextWrite()
		if s.OutstandingBytes > s.Capacity {
			t.Fatal("overflow")
		}
		s.Feed([]byte("<Idle|MPos:0,0,0>\n"))
		for range bytes.Count(out, []byte{'\n'}) {
			s.Feed([]byte("ok\n"))
		}
	}
	if s.State != "Finishing" || s.OutstandingBytes != 0 || !s.CommandedOffAcknowledged {
		t.Fatal(s.Snapshot)
	}
	s.Feed([]byte("[MSG:ok]\n"))
	if s.State != "Finishing" {
		t.Fatal("push completed run")
	}
	s.Feed([]byte("<Idle|MPos:0,0,0>\n"))
	if s.State != "Complete (virtual)" {
		t.Fatal(s.Snapshot)
	}
}
func TestPauseAndAbortBypassFullQueue(t *testing.T) {
	s := loaded(t)
	s.NextWrite()
	s.NextWrite()
	if e := s.Pause(); e != nil {
		t.Fatal(e)
	}
	if !bytes.Equal(s.NextWrite(), []byte{'!'}) {
		t.Fatal("hold queued behind ordinary output")
	}
	if len(s.NextWrite()) != 0 {
		t.Fatal("ordinary output while pausing")
	}
	if s.Resume() == nil {
		t.Fatal("resume before hold confirmation")
	}
	s.Feed([]byte("<Hold:1|MPos:0,0,0>\n"))
	if s.State != "Pausing" {
		t.Fatal(s.State)
	}
	s.Feed([]byte("<Hold:0|MPos:0,0,0>\n"))
	if e := s.Resume(); e != nil {
		t.Fatal(e)
	}
	if !bytes.Equal(s.NextWrite(), []byte{'~'}) {
		t.Fatal("resume missing")
	}
	s.Abort()
	if !bytes.Equal(s.NextWrite(), []byte{0x18}) || s.OutstandingBytes != 0 {
		t.Fatal("abort not immediate")
	}
	if len(s.NextWrite()) != 0 {
		t.Fatal("work after abort")
	}
}
func TestFaultsDoNotReplayAndStatusCannotMaskAckTimeout(t *testing.T) {
	for _, fault := range []string{"error:20\n", "ALARM:1\n", "Grbl 1.1f\n", "<Mystery|MPos:0,0,0>\n"} {
		s := loaded(t)
		s.NextWrite()
		s.Feed([]byte(fault))
		if s.State == "Running" || s.State == "Complete (virtual)" {
			t.Fatal(s.State)
		}
		s.Connect()
		if len(s.NextWrite()) != 0 || s.Total != 0 {
			t.Fatal("replay")
		}
		if s.Resume() == nil {
			t.Fatal("resume after reset")
		}
	}
	s := loaded(t)
	s.NextWrite()
	for range 31 {
		s.Feed([]byte("<Run|MPos:0,0,0>\n"))
		s.Advance(100)
	}
	if !strings.Contains(s.Reason, "timeout") {
		t.Fatal(s.Snapshot)
	}
	s = loaded(t)
	s.NextWrite()
	s.Disconnect()
	if s.State != "Interrupted / state unknown" || len(s.NextWrite()) != 0 {
		t.Fatal(s.Snapshot)
	}
}
func TestUnmatchedAckAndBoundedInput(t *testing.T) {
	s := New()
	s.Connect()
	s.Feed([]byte("ok\n"))
	if s.State != "Interrupted / state unknown" {
		t.Fatal(s.Snapshot)
	}
	p := Parser{}
	if _, e := p.Feed([]byte(strings.Repeat("x", 1025))); e == nil {
		t.Fatal("unbounded input")
	}
}
func TestLabCompletesOnlyAfterDelayedIdle(t *testing.T) {
	l := NewLab()
	l.Action("connect", "", "")
	l.Action("load", "job", job)
	l.Action("start", "", "")
	finishing := false
	for range 100 {
		snapshot, e := l.Action("tick", "", "")
		if e != nil {
			t.Fatal(e)
		}
		if snapshot.State == "Finishing" {
			finishing = true
		}
		if snapshot.State == "Complete (virtual)" {
			if !finishing {
				t.Fatal("finishing skipped")
			}
			return
		}
	}
	t.Fatal("lab did not finish")
}

func TestExternalHoldAndStaleResponsesAfterAbort(t *testing.T) {
	s := loaded(t)
	s.NextWrite()
	s.Feed([]byte("<Hold:1|MPos:0,0,0>\n"))
	if s.State != "Pausing" || len(s.NextWrite()) != 0 {
		t.Fatal("external hold ignored", s.Snapshot)
	}
	s.Feed([]byte("<Hold:0|MPos:0,0,0>\n"))
	if s.State != "Paused" {
		t.Fatal(s.Snapshot)
	}
	s.Abort()
	s.NextWrite()
	s.Feed([]byte("ok\n<Idle|MPos:0,0,0>\n"))
	if s.State != "Aborted" || s.ResetObserved {
		t.Fatal("stale input changed abort outcome", s.Snapshot)
	}
	s.Feed([]byte("Grbl 1.1f\n"))
	if s.State != "Aborted" || !s.ResetObserved {
		t.Fatal(s.Snapshot)
	}
	if s.Load("job", job) == nil || s.Resume() == nil {
		t.Fatal("fault recovery skipped reconnect")
	}
	l := NewLab()
	l.Action("connect", "", "")
	l.Action("load", "job", job)
	l.Action("start", "", "")
	r, e := l.Action("abort", "", "")
	if e != nil || r.State != "Aborted" || !r.ResetObserved {
		t.Fatal("reset depends on periodic tick", e, r)
	}
}
