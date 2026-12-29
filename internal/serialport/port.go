// Package serialport contains byte transport only. It never sends GRBL commands,
// retries writes, pulses reset lines, or decides whether a machine is ready.
package serialport

import (
	"errors"
	"io"
	"runtime"
)

// HardwareEnabled is deliberately a compile-time gate. No environment variable,
// profile, renderer message or port name can change it in this milestone.
const HardwareEnabled = false

var ErrHardwareDisabled = errors.New("physical serial access is disabled in this build")

// Port has polling reads: (0, nil) means no input yet, not EOF. Writes are one
// attempt only; a short write is an error and must invalidate the GRBL session.
type Port interface {
	io.ReadWriteCloser
}

func OpenPhysical(path string) (Port, error) {
	if !HardwareEnabled {
		return nil, ErrHardwareDisabled
	}
	return openNative(path)
}

// Capabilities describes the implementation, never a connected device or a
// qualification result. It performs no inventory, open, line change or probe.
func Capabilities() map[string]any {
	api := "POSIX termios"
	if runtime.GOOS == "windows" {
		api = "Win32 communications API"
	}
	return map[string]any{
		"usbDiagnostics": runtime.GOOS == "windows", "boundedJog": runtime.GOOS == "windows", "physicalEnabled": HardwareEnabled,
		"platform":             runtime.GOOS,
		"nativeAPI":            api,
		"nativeImplementation": "present, gated; physical runtime unqualified",
		"virtualCOMEnabled":    false,
		"privatePTYEnabled":    runtime.GOOS == "darwin" || runtime.GOOS == "linux",
		"baud":                 115200, "dataBits": 8, "parity": "none", "stopBits": 1,
		"flowControl": "none", "reads": "polling",
		"writes":                 "one attempt; partial or failed write invalidates session, no replay",
		"resetLines":             "no explicit pulses; opening/configuring a real adapter may affect DTR/RTS and remains unqualified",
		"nativeRuntimeQualified": false,
	}
}
