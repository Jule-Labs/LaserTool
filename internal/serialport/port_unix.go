//go:build darwin || linux

package serialport

import (
	"crypto/sha256"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sync"
	"syscall"
)

type unixPort struct {
	mu          sync.Mutex
	file, lease *os.File
}

// OpenSimulatorPTY rejects physical devices before opening any terminal. The
// caller must supply a private simulator-owned PTY; a name is not device identity.
func OpenSimulatorPTY(path string) (Port, error) {
	real, err := filepath.EvalSymlinks(path)
	if err != nil {
		return nil, err
	}
	pattern := `^/dev/pts/[0-9]+$`
	if runtime.GOOS == "darwin" {
		pattern = `^/dev/ttys[0-9]+$`
	}
	if !regexp.MustCompile(pattern).MatchString(real) {
		return nil, fmt.Errorf("only VirtualCNC pseudo-terminal slaves are allowed; physical devices are disabled")
	}
	return openUnix(real, "pty")
}

func openNative(path string) (Port, error) {
	pattern := `^/dev/tty(?:USB|ACM)[0-9]+$`
	if runtime.GOOS == "darwin" {
		pattern = `^/dev/cu\.[A-Za-z0-9_.-]+$`
	}
	if !regexp.MustCompile(pattern).MatchString(path) {
		return nil, fmt.Errorf("unsupported native serial name")
	}
	return openUnix(path, "serial")
}

func openUnix(path, kind string) (Port, error) {
	// Claim before terminal I/O. Keep this PTY namespace compatible with 0.10
	// workers so two versions of LaserTool still cooperate.
	dir := filepath.Join(os.TempDir(), fmt.Sprintf("lasertool-%s-ownership-%d", kind, os.Getuid()))
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	sum := sha256.Sum256([]byte(path))
	lockPath := filepath.Join(dir, fmt.Sprintf("%x.lock", sum))
	fd, err := syscall.Open(lockPath, syscall.O_CREAT|syscall.O_RDWR|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0600)
	if err != nil {
		return nil, err
	}
	lease := os.NewFile(uintptr(fd), lockPath)
	if err = syscall.Flock(fd, syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		lease.Close()
		return nil, fmt.Errorf("private simulator/native serial ownership is busy: %w", err)
	}
	fd, err = syscall.Open(path, syscall.O_RDWR|syscall.O_NOCTTY|syscall.O_NONBLOCK|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
	if err != nil {
		lease.Close()
		return nil, fmt.Errorf("open serial terminal: %w", err)
	}
	p := &unixPort{file: os.NewFile(uintptr(fd), path), lease: lease}
	if _, _, errno := syscall.Syscall(syscall.SYS_IOCTL, uintptr(fd), syscall.TIOCEXCL, 0); errno != 0 {
		p.Close()
		return nil, fmt.Errorf("request serial exclusive ownership: %w", errno)
	}
	if err = configureUnix(fd); err != nil {
		p.Close()
		return nil, fmt.Errorf("configure serial terminal: %w", err)
	}
	return p, nil
}

func (p *unixPort) Read(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.file == nil {
		return 0, os.ErrClosed
	}
	if len(b) == 0 {
		return 0, nil
	}
	n, err := syscall.Read(int(p.file.Fd()), b)
	if n < 0 {
		n = 0
	}
	if err == syscall.EAGAIN || err == syscall.EINTR {
		return 0, nil
	}
	if err == nil && n == 0 {
		return 0, io.EOF
	}
	return n, err
}
func (p *unixPort) Write(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.file == nil {
		return 0, os.ErrClosed
	}
	n, err := syscall.Write(int(p.file.Fd()), b)
	if n < 0 {
		n = 0
	}
	if err == nil && n != len(b) {
		err = io.ErrShortWrite
	}
	return n, err
}
func (p *unixPort) Close() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.file == nil {
		return nil
	}
	syscall.Syscall(syscall.SYS_IOCTL, p.file.Fd(), syscall.TIOCNXCL, 0)
	err := p.file.Close()
	p.file = nil
	// Do not unlink lock files: a waiting process may already hold the inode.
	if p.lease != nil {
		syscall.Flock(int(p.lease.Fd()), syscall.LOCK_UN)
		p.lease.Close()
		p.lease = nil
	}
	return err
}
