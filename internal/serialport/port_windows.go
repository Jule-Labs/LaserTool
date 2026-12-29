package serialport

import (
	"fmt"
	"syscall"
	"unsafe"
)

type nativeWindows struct{}

var kernel32 = syscall.NewLazyDLL("kernel32.dll")
var getCommState = kernel32.NewProc("GetCommState")
var setCommState = kernel32.NewProc("SetCommState")
var getCommTimeouts = kernel32.NewProc("GetCommTimeouts")
var setCommTimeouts = kernel32.NewProc("SetCommTimeouts")

func OpenSimulatorPTY(string) (Port, error) {
	return nil, fmt.Errorf("VirtualCNC PTY integration requires macOS or Linux; physical COM ports are disabled")
}
func openNative(name string) (Port, error) { return openWindows(nativeWindows{}, name) }
func (nativeWindows) open(name string) (uintptr, error) {
	ptr, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return 0, err
	}
	// Share mode 0 is required for communications resources. No inherited handle,
	// overlapped I/O, purge, reset pulse or implicit reconnect.
	h, err := syscall.CreateFile(ptr, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil, syscall.OPEN_EXISTING, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	return uintptr(h), err
}
func winCall(proc *syscall.LazyProc, h uintptr, value unsafe.Pointer) error {
	r, _, err := proc.Call(h, uintptr(value))
	if r != 0 {
		return nil
	}
	if err == syscall.Errno(0) {
		return syscall.EINVAL
	}
	return err
}
func (nativeWindows) getState(h uintptr, d *winDCB) error {
	return winCall(getCommState, h, unsafe.Pointer(d))
}
func (nativeWindows) setState(h uintptr, d *winDCB) error {
	return winCall(setCommState, h, unsafe.Pointer(d))
}
func (nativeWindows) getTimeouts(h uintptr, t *winTimeouts) error {
	return winCall(getCommTimeouts, h, unsafe.Pointer(t))
}
func (nativeWindows) setTimeouts(h uintptr, t *winTimeouts) error {
	return winCall(setCommTimeouts, h, unsafe.Pointer(t))
}
func (nativeWindows) read(h uintptr, b []byte) (int, error) {
	var n uint32
	err := syscall.ReadFile(syscall.Handle(h), b, &n, nil)
	return int(n), err
}
func (nativeWindows) write(h uintptr, b []byte) (int, error) {
	var n uint32
	err := syscall.WriteFile(syscall.Handle(h), b, &n, nil)
	return int(n), err
}
func (nativeWindows) close(h uintptr) error { return syscall.CloseHandle(syscall.Handle(h)) }

// OpenUSB is used only by the restricted Windows GRBL worker.
func OpenUSB(name string) (Port, error) { return openNative(name) }
