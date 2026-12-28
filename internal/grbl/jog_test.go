package grbl

import (
	"math"
	"strings"
	"testing"
)

func TestJogValidationAndMemoryCancellation(t *testing.T) {
	for _, r := range []*JogRequest{nil, {DX: 0, Feed: 600}, {DX: 11, Feed: 600}, {DX: 1, Feed: 0}, {DX: math.NaN(), Feed: 600}, {DX: 10, DY: 10, Feed: 600}} {
		if _, e := JogTarget([2]float64{10, 10}, r); e == nil {
			t.Fatal("accepted", r)
		}
	}
	if _, e := JogTarget([2]float64{0, 0}, &JogRequest{DX: -1, Feed: 600}); e == nil {
		t.Fatal("overtravel")
	}
	l := NewLab()
	l.Action("connect", "", "")
	l.Action("load", "old", "M5 S0\n")
	s, e := l.ActionWithJog("jog", "", "", &JogRequest{DX: 10, Feed: 600})
	if e != nil || s.JobID != "" || !s.Jog.Active || s.Jog.OutputOffAcknowledged {
		t.Fatal(e, s)
	}
	if _, e = l.Action("load", "other", "M5 S0\n"); e == nil {
		t.Fatal("loaded while jogging")
	}
	if _, e = l.Action("connect", "", ""); e == nil {
		t.Fatal("reconnected during jog")
	}
	l.Action("tick", "", "")
	s, _ = l.Action("tick", "", "")
	if !s.Jog.OutputOffAcknowledged || s.Jog.Position[0] <= 10 {
		t.Fatal(s)
	}
	s, e = l.Action("jog-cancel", "", "")
	if e != nil || s.Jog.Active || !s.Jog.Cancelled || s.Jog.Position[0] >= 20 || s.State != "Connected / unready" {
		t.Fatal(e, s)
	}
	if _, e = l.Action("start", "", ""); e == nil {
		t.Fatal("replayed pre-jog plan")
	}
}

type fakeJogPort struct {
	writes []string
	closed bool
}

func (p *fakeJogPort) Read([]byte) (int, error) { return 0, nil }
func (p *fakeJogPort) Write(b []byte) (int, error) {
	p.writes = append(p.writes, string(b))
	return len(b), nil
}
func (p *fakeJogPort) Close() error { p.closed = true; return nil }
func serialJogFixture() (*SerialLab, *fakeJogPort) {
	l := NewSerialLab("unused")
	l.sender.Connect()
	p := &fakeJogPort{}
	l.port = p
	l.ready = true
	l.machineState = "Idle"
	l.hasMachinePosition = true
	l.machinePosition = [2]float64{10, 10}
	return l, p
}
func TestSerialJogOffAckAndFreshIdleOrdering(t *testing.T) {
	l, p := serialJogFixture()
	defer l.Close()
	s, e := l.ActionWithJog("jog", "", "", &JogRequest{DX: 1, Feed: 600, LimitOrigin: &[2]float64{10, 10}})
	if e != nil || len(p.writes) != 1 || p.writes[0] != "M5 S0\n" || s.Jog.OutputOffAcknowledged {
		t.Fatal(e, p.writes, s)
	}
	l.jogEvent(Event{Kind: "status", State: "Idle"})
	if l.jogPhase != "off" {
		t.Fatal("stale Idle ended jog")
	}
	l.jogEvent(Event{Kind: "ack"})
	if !l.sender.Jog.OutputOffAcknowledged || len(p.writes) != 2 || !strings.HasPrefix(p.writes[1], "$J=G91 G21 X1.000000") {
		t.Fatal(p.writes)
	}
	l.jogEvent(Event{Kind: "status", State: "Idle"})
	if l.sender.State != "Jogging (virtual)" {
		t.Fatal("Idle before jog ack completed")
	}
	l.jogEvent(Event{Kind: "ack"})
	l.machinePosition = [2]float64{11, 10}
	l.jogEvent(Event{Kind: "status", State: "Idle"})
	if l.sender.State != "Connected / unready" || l.sender.Jog.Active {
		t.Fatal(l.Snapshot())
	}
}
func TestSerialJogCancelBeforeOutputAckSendsNoMovement(t *testing.T) {
	l, p := serialJogFixture()
	defer l.Close()
	l.ActionWithJog("jog", "", "", &JogRequest{DX: 1, Feed: 600, LimitOrigin: &[2]float64{10, 10}})
	l.Action("jog-cancel", "", "")
	l.jogEvent(Event{Kind: "ack"})
	if len(p.writes) != 1 || l.sender.Jog.Active || !l.sender.Jog.Cancelled {
		t.Fatal(p.writes, l.Snapshot())
	}
}
func TestSerialJogCancelAndTimeout(t *testing.T) {
	l, p := serialJogFixture()
	l.ActionWithJog("jog", "", "", &JogRequest{DX: 1, Feed: 600, LimitOrigin: &[2]float64{10, 10}})
	l.jogEvent(Event{Kind: "ack"})
	l.jogEvent(Event{Kind: "ack"})
	l.Action("jog-cancel", "", "")
	if p.writes[len(p.writes)-1] != string([]byte{0x85}) {
		t.Fatal(p.writes)
	}
	l.jogEvent(Event{Kind: "status", State: "Idle"})
	if l.sender.State != "Connected / unready" || !l.sender.Jog.Cancelled {
		t.Fatal(l.Snapshot())
	}
	l.Close()
	l, p = serialJogFixture()
	l.ActionWithJog("jog", "", "", &JogRequest{DX: 1, Feed: 600, LimitOrigin: &[2]float64{10, 10}})
	l.Step(4000)
	if !p.closed || l.sender.State != "Interrupted / state unknown" || l.sender.Jog.Active {
		t.Fatal(l.Snapshot())
	}
}
