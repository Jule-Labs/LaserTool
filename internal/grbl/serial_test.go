package grbl

import (
	"errors"
	"testing"
)

func TestPTYRejectsPhysicalPortsBeforeOpen(t *testing.T) {
	for _, path := range []string{"/dev/null", "/dev/tty", "/dev/cu.usbserial", "COM3"} {
		if f, e := openPTY(path); e == nil {
			f.Close()
			t.Fatalf("opened non-PTY %s", path)
		}
	}
}
func TestSerialWriteFailureDiscardsQueueWithoutRetry(t *testing.T) {
	for _, partial := range []bool{false, true} {
		l := NewSerialLab("unused")
		l.sender.Connect()
		l.sender.Load("job", "M5 S0\nG1 X1\nM5 S0\n")
		l.sender.Start()
		calls := 0
		l.writeFunc = func(p []byte) (int, error) {
			calls++
			if partial {
				return len(p) - 1, nil
			}
			return 0, errors.New("disconnected")
		}
		if l.write(l.sender.NextWrite()) || calls != 1 || l.sender.State != "Interrupted / state unknown" || l.sender.OutstandingBytes != 0 || len(l.sender.NextWrite()) != 0 {
			t.Fatal(l.Snapshot(), calls)
		}
	}
}
func TestRejectedSerialOpenLeavesNoTypedNilPort(t *testing.T) {
	l := NewSerialLab("/dev/null")
	if _, err := l.Action("connect", "", ""); err == nil {
		t.Fatal("opened physical/non-PTY device")
	}
	if l.port != nil {
		t.Fatal("failed open retained a port interface")
	}
	l.Close()
}
