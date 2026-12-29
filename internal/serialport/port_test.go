package serialport

import (
	"errors"
	"io"
	"os"
	"reflect"
	"testing"
	"unsafe"
)

func TestPhysicalGateCannotBeOpenedByPathOrEnvironment(t *testing.T) {
	t.Setenv("LASERTOOL_HARDWARE_ENABLED", "1")
	for _, name := range []string{"COM1", "COM10", "/dev/cu.usbserial", "/dev/ttyUSB0", "/dev/null", "", "../tty", "/dev/ttys001"} {
		port, err := OpenPhysical(name)
		if port != nil || !errors.Is(err, ErrHardwareDisabled) {
			t.Fatalf("physical gate accepted %q: %v %v", name, port, err)
		}
	}
	if HardwareEnabled {
		t.Fatal("hardware gate opened")
	}
}

func TestWindowsABIAndDeviceNames(t *testing.T) {
	d := winDCB{}
	if unsafe.Sizeof(d) != 28 || unsafe.Offsetof(d.Flags) != 8 || unsafe.Offsetof(d.ByteSize) != 18 || unsafe.Offsetof(d.Reserved1) != 26 || unsafe.Sizeof(winTimeouts{}) != 20 {
		t.Fatalf("wrong Win32 ABI: DCB size %d, flags %d, byte size %d, reserved1 %d", unsafe.Sizeof(d), unsafe.Offsetof(d.Flags), unsafe.Offsetof(d.ByteSize), unsafe.Offsetof(d.Reserved1))
	}
	for _, name := range []string{"COM0", "COM01", `\\.\COM1`, "COM1/other", "COM1 ", "COM100000", "/dev/ttyUSB0", "NUL", "COM1\x00"} {
		if _, err := windowsDeviceName(name); err == nil {
			t.Fatalf("accepted %q", name)
		}
	}
	if got, err := windowsDeviceName("com123"); err != nil || got != `\\.\COM123` {
		t.Fatal(got, err)
	}
}

type fakeWindows struct {
	calls                            []string
	fail                             string
	d                                winDCB
	t                                winTimeouts
	getCount, closeCount, writeCount int
	mutateState, mutateTimeouts      bool
	readData                         []byte
	readError, writeError            error
	short                            bool
}

var testError = errors.New("injected native failure")

func (f *fakeWindows) step(s string) error {
	f.calls = append(f.calls, s)
	if f.fail == s {
		return testError
	}
	return nil
}
func (f *fakeWindows) open(s string) (uintptr, error) {
	if s != `\\.\COM10` {
		return 0, errors.New("wrong device name")
	}
	return 123, f.step("open")
}
func (f *fakeWindows) getState(h uintptr, d *winDCB) error {
	f.getCount++
	stage := "get-state"
	if f.getCount > 1 {
		stage = "verify-state"
	}
	if d.Length != 28 {
		return errors.New("missing DCB length")
	}
	if err := f.step(stage); err != nil {
		return err
	}
	*d = f.d
	if f.getCount > 1 && f.mutateState {
		d.BaudRate = 9600
	}
	return nil
}
func (f *fakeWindows) setState(h uintptr, d *winDCB) error { f.d = *d; return f.step("set-state") }
func (f *fakeWindows) getTimeouts(h uintptr, t *winTimeouts) error {
	if err := f.step("verify-timeouts"); err != nil {
		return err
	}
	*t = f.t
	if f.mutateTimeouts {
		t.ReadConstant = 1000
	}
	return nil
}
func (f *fakeWindows) setTimeouts(h uintptr, t *winTimeouts) error {
	f.t = *t
	return f.step("set-timeouts")
}
func (f *fakeWindows) read(h uintptr, b []byte) (int, error) {
	f.step("read")
	return copy(b, f.readData), f.readError
}
func (f *fakeWindows) write(h uintptr, b []byte) (int, error) {
	f.writeCount++
	f.step("write")
	n := len(b)
	if f.short {
		n--
	}
	return n, f.writeError
}
func (f *fakeWindows) close(h uintptr) error {
	if h != 123 {
		panic("wrong handle")
	}
	f.closeCount++
	return f.step("close")
}

func TestWindowsConfigurationIsExplicitAndVerifiedWithoutSendingBytes(t *testing.T) {
	f := &fakeWindows{d: winDCB{Length: 28, BaudRate: 9600, Flags: 0xffffffff, XonLimit: 20, XoffLimit: 30}}
	p, err := openWindows(f, "COM10")
	if err != nil {
		t.Fatal(err)
	}
	if f.d.Flags != 1 || f.d.BaudRate != 115200 || f.d.ByteSize != 8 || f.d.Parity != 0 || f.d.StopBits != 0 || f.d.XonChar == f.d.XoffChar || f.d.XonLimit != 20 || f.d.XoffLimit != 30 {
		t.Fatal(f.d)
	}
	if f.t != (winTimeouts{ReadInterval: 0xffffffff, ReadMultiplier: 0xffffffff, ReadConstant: 8, WriteConstant: 250}) {
		t.Fatal(f.t)
	}
	if !reflect.DeepEqual(f.calls, []string{"open", "get-state", "set-state", "verify-state", "set-timeouts", "verify-timeouts"}) {
		t.Fatal(f.calls)
	}
	p.Close()
	p.Close()
	if f.closeCount != 1 || f.writeCount != 0 {
		t.Fatal(f)
	}
}

func TestWindowsEveryFailedSetupStageReleasesExactlyItsOwnHandle(t *testing.T) {
	for _, stage := range []string{"open", "get-state", "set-state", "verify-state", "set-timeouts", "verify-timeouts"} {
		t.Run(stage, func(t *testing.T) {
			f := &fakeWindows{fail: stage}
			p, err := openWindows(f, "COM10")
			if p != nil || !errors.Is(err, testError) {
				t.Fatal(p, err)
			}
			wantClose := 1
			if stage == "open" {
				wantClose = 0
			}
			if f.closeCount != wantClose || f.writeCount != 0 {
				t.Fatal(f)
			}
			if stage != "open" && f.calls[len(f.calls)-1] != "close" {
				t.Fatal(f.calls)
			}
		})
	}
	for _, state := range []bool{true, false} {
		f := &fakeWindows{mutateState: state, mutateTimeouts: !state}
		p, err := openWindows(f, "COM10")
		if p != nil || err == nil || f.closeCount != 1 || f.writeCount != 0 {
			t.Fatal(p, err, f)
		}
	}
}

func TestWindowsPortDoesNotRetryOrTreatEmptyPollAsEOF(t *testing.T) {
	for _, short := range []bool{true, false} {
		f := &fakeWindows{short: short}
		p, err := openWindows(f, "COM10")
		if err != nil {
			t.Fatal(err)
		}
		if n, err := p.Read(make([]byte, 8)); n != 0 || err != nil {
			t.Fatal(n, err)
		}
		f.readData = []byte("ok\n")
		b := make([]byte, 8)
		if n, err := p.Read(b); n != 3 || err != nil || string(b[:n]) != "ok\n" {
			t.Fatal(n, err, b)
		}
		if !short {
			f.writeError = testError
		}
		n, err := p.Write([]byte("$I\n"))
		expected := error(io.ErrShortWrite)
		if !short {
			expected = testError
		}
		if !errors.Is(err, expected) || f.writeCount != 1 || n < 0 {
			t.Fatal(n, err, f)
		}
		p.Close()
		if _, err := p.Read(b); !errors.Is(err, os.ErrClosed) {
			t.Fatal(err)
		}
		if _, err := p.Write(b); !errors.Is(err, os.ErrClosed) {
			t.Fatal(err)
		}
		if f.writeCount != 1 || f.closeCount != 1 {
			t.Fatal(f)
		}
	}
}

func TestSimulatorRejectsNonPTYDevices(t *testing.T) {
	for _, name := range []string{"/dev/null", "/dev/tty", "/dev/cu.usbserial", "COM3"} {
		p, err := OpenSimulatorPTY(name)
		if err == nil || p != nil {
			t.Fatalf("opened %s", name)
		}
	}
}
