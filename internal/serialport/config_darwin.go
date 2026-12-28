package serialport

import (
	"fmt"
	"syscall"
	"unsafe"
)

func configureUnix(fd int) error {
	var t syscall.Termios
	if _, _, err := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TIOCGETA, uintptr(unsafe.Pointer(&t))); err != 0 {
		return err
	}
	t.Iflag, t.Oflag, t.Lflag = 0, 0, 0
	// 115200, 8N1, no flow control or HUPCL. No explicit modem-line ioctls.
	t.Cflag = syscall.CS8 | syscall.CREAD | syscall.CLOCAL
	t.Ispeed, t.Ospeed = 115200, 115200
	// O_NONBLOCK + VMIN=1 distinguishes no data (EAGAIN) from EOF (0).
	t.Cc[syscall.VMIN], t.Cc[syscall.VTIME] = 1, 0
	if _, _, err := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TIOCSETA, uintptr(unsafe.Pointer(&t))); err != 0 {
		return err
	}
	var got syscall.Termios
	if _, _, err := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TIOCGETA, uintptr(unsafe.Pointer(&got))); err != 0 {
		return err
	}
	if got.Iflag != t.Iflag || got.Oflag != t.Oflag || got.Lflag != t.Lflag || got.Cflag != t.Cflag || got.Ispeed != t.Ispeed || got.Ospeed != t.Ospeed || got.Cc[syscall.VMIN] != 1 || got.Cc[syscall.VTIME] != 0 {
		return fmt.Errorf("terminal did not retain requested 115200 8N1 polling settings")
	}
	return nil
}
