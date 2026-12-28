package serialport

import (
	"fmt"
	"syscall"
	"unsafe"
)

func configureUnix(fd int) error {
	var t syscall.Termios
	if _, _, err := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TCGETS, uintptr(unsafe.Pointer(&t))); err != 0 {
		return err
	}
	t.Iflag, t.Oflag, t.Lflag = 0, 0, 0
	t.Cflag = syscall.CS8 | syscall.CREAD | syscall.CLOCAL | syscall.B115200
	t.Cc[syscall.VMIN], t.Cc[syscall.VTIME] = 1, 0
	if _, _, err := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TCSETS, uintptr(unsafe.Pointer(&t))); err != 0 {
		return err
	}
	var got syscall.Termios
	if _, _, err := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TCGETS, uintptr(unsafe.Pointer(&got))); err != 0 {
		return err
	}
	if got.Iflag != t.Iflag || got.Oflag != t.Oflag || got.Lflag != t.Lflag || got.Cflag != t.Cflag || got.Cc[syscall.VMIN] != 1 || got.Cc[syscall.VTIME] != 0 {
		return fmt.Errorf("terminal did not retain requested 115200 8N1 polling settings")
	}
	return nil
}
