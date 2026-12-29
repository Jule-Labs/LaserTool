package serialport

import (
	"fmt"
	"io"
	"os"
	"regexp"
	"strings"
	"sync"
)

// Win32 layouts are defined independently of syscall so their exact ABI and the
// complete configuration/failure sequence can be tested on the Mac build host.
type winDCB struct {
	Length, BaudRate, Flags                          uint32
	Reserved, XonLimit, XoffLimit                    uint16
	ByteSize, Parity, StopBits                       byte
	XonChar, XoffChar, ErrorChar, EOFChar, EventChar byte
	Reserved1                                        uint16
}
type winTimeouts struct {
	ReadInterval, ReadMultiplier, ReadConstant, WriteMultiplier, WriteConstant uint32
}
type winAPI interface {
	open(string) (uintptr, error)
	getState(uintptr, *winDCB) error
	setState(uintptr, *winDCB) error
	getTimeouts(uintptr, *winTimeouts) error
	setTimeouts(uintptr, *winTimeouts) error
	read(uintptr, []byte) (int, error)
	write(uintptr, []byte) (int, error)
	close(uintptr) error
}
type winPort struct {
	mu     sync.Mutex
	api    winAPI
	handle uintptr
	closed bool
}

func windowsDeviceName(name string) (string, error) {
	if !regexp.MustCompile(`(?i)^COM[1-9][0-9]{0,4}$`).MatchString(name) {
		return "", fmt.Errorf("expected a COM port name, such as COM3")
	}
	return `\\.\` + strings.ToUpper(name), nil
}
func desiredDCB(d winDCB) winDCB {
	d.Length, d.BaudRate, d.Flags = 28, 115200, 1 // fBinary only; DTR/RTS disabled, no handshake.
	d.Reserved, d.Reserved1 = 0, 0
	d.ByteSize, d.Parity, d.StopBits = 8, 0, 0
	d.XonChar, d.XoffChar = 0x11, 0x13 // Must differ even with software flow disabled.
	return d
}
func openWindows(api winAPI, name string) (Port, error) {
	device, err := windowsDeviceName(name)
	if err != nil {
		return nil, err
	}
	h, err := api.open(device)
	if err != nil {
		return nil, fmt.Errorf("open exclusive serial handle: %w", err)
	}
	p := &winPort{api: api, handle: h}
	fail := func(stage string, err error) (Port, error) { p.Close(); return nil, fmt.Errorf("%s: %w", stage, err) }
	d := winDCB{Length: 28}
	if err = api.getState(h, &d); err != nil {
		return fail("read serial configuration", err)
	}
	d = desiredDCB(d)
	if err = api.setState(h, &d); err != nil {
		return fail("set 115200 8N1 and disabled flow/reset lines", err)
	}
	got := winDCB{Length: 28}
	if err = api.getState(h, &got); err != nil {
		return fail("verify serial configuration", err)
	}
	// Ignore driver-reserved bits, but verify all defined flow/line flags.
	if got.Length != 28 || got.BaudRate != d.BaudRate || got.Flags&0x7fff != d.Flags || got.ByteSize != 8 || got.Parity != 0 || got.StopBits != 0 {
		return fail("verify serial configuration", fmt.Errorf("driver did not retain requested settings"))
	}
	// Win32 COMMTIMEOUTS special case: return available bytes immediately,
	// otherwise wake on the first byte. Bound silent reads for cancellation.
	t := winTimeouts{ReadInterval: 0xffffffff, ReadMultiplier: 0xffffffff, ReadConstant: 8, WriteConstant: 250}
	if err = api.setTimeouts(h, &t); err != nil {
		return fail("set first-byte read/write timeouts", err)
	}
	var timeoutGot winTimeouts
	if err = api.getTimeouts(h, &timeoutGot); err != nil {
		return fail("verify serial timeouts", err)
	}
	if timeoutGot != t {
		return fail("verify serial timeouts", fmt.Errorf("driver did not retain requested timeouts"))
	}
	return p, nil
}
func (p *winPort) Read(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return 0, os.ErrClosed
	}
	if len(b) == 0 {
		return 0, nil
	}
	return p.api.read(p.handle, b)
}
func (p *winPort) Write(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return 0, os.ErrClosed
	}
	if len(b) == 0 {
		return 0, nil
	}
	n, err := p.api.write(p.handle, b)
	if err == nil && n != len(b) {
		err = io.ErrShortWrite
	}
	return n, err
}
func (p *winPort) Close() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil
	}
	p.closed = true
	return p.api.close(p.handle)
}
