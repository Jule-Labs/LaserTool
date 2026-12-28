package serialport

import (
	"syscall"
	"testing"
)

// This can be run offline on Windows without opening even a virtual COM port.
// It checks actual API availability; it is not a transport/runtime qualification.
func TestNativeWindowsAPIAvailability(t *testing.T) {
	for _, proc := range []*syscall.LazyProc{getCommState, setCommState, getCommTimeouts, setCommTimeouts} {
		if err := proc.Find(); err != nil {
			t.Fatal(err)
		}
	}
}
