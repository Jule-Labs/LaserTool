package simulator

import "testing"

func TestConnectionAndFaults(t *testing.T) {
	s := New()
	if s.Execute("status") == nil {
		t.Fatal("status without connection")
	}
	for _, fault := range []string{"alarm", "reset", "drop"} {
		if err := s.Execute("connect"); err != nil {
			t.Fatal(err)
		}
		if s.State != "Connected / not ready" || s.Reference != "Unknown" || s.HardwareEnabled {
			t.Fatal(s.Snapshot)
		}
		if err := s.Execute(fault); err != nil {
			t.Fatal(err)
		}
		if s.Reference != "Unknown" || s.RawState == "Idle" {
			t.Fatal(s.Snapshot)
		}
		s.Execute("disconnect")
	}
}

func TestHardwareActionsCannotBeEnabled(t *testing.T) {
	s := New()
	s.Execute("connect")
	for _, action := range []string{"start", "jog", "frame", "home", "unlock", "M3 S1000", "$H", "/dev/tty.usbserial", "enableHardware"} {
		if s.Execute(action) == nil {
			t.Fatalf("accepted %q", action)
		}
		if s.HardwareEnabled || s.State != "Connected / not ready" {
			t.Fatal(s.Snapshot)
		}
	}
}

func TestBoundedDiagnostics(t *testing.T) {
	s := New()
	s.Execute("connect")
	for i := 0; i < 1000; i++ {
		s.Execute("status")
	}
	if len(s.Log) != 100 {
		t.Fatal(len(s.Log))
	}
}
