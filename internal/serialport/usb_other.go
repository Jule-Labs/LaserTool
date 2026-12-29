//go:build !windows

package serialport

func OpenUSB(string) (Port, error) { return nil, ErrHardwareDisabled }
