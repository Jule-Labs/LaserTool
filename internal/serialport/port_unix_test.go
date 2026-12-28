//go:build darwin || linux

package serialport

import (
	"bufio"
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

// The fixture creates only an anonymous PTY. Its protocol is on stdio, so no
// network listener, machine device, external simulator or UI is needed.
const ptyFixture = `import os,sys,json,select,time
m,s=os.openpty()
print(json.dumps(os.ttyname(s)),flush=True)
for line in sys.stdin:
 cmd=json.loads(line)
 if cmd['op']=='send':
  data=bytes.fromhex(cmd['hex'])
  while data:
   n=os.write(m,data); data=data[n:]
  result='sent'
 elif cmd['op']=='receive':
  result=b''; end=time.monotonic()+2
  while len(result)<cmd['count'] and time.monotonic()<end:
   if select.select([m],[],[],0.05)[0]: result+=os.read(m,cmd['count']-len(result))
  result=result.hex()
 elif cmd['op']=='close-master':
  os.close(m);result='closed'
 print(json.dumps(result),flush=True)
`

func TestPrivatePTYBinaryPollingOwnershipAndHangup(t *testing.T) {
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("python3 unavailable for anonymous PTY fixture")
	}
	cmd := exec.Command(python, "-u", "-c", ptyFixture)
	input, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	output, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { input.Close(); cmd.Process.Kill(); cmd.Wait() })
	scan := bufio.NewScanner(output)
	readLine := func() string {
		t.Helper()
		if !scan.Scan() {
			t.Fatalf("PTY fixture: %s %v", stderr.String(), scan.Err())
		}
		var value string
		if err := json.Unmarshal(scan.Bytes(), &value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	device := readLine()
	request := func(op string, extra map[string]any) string {
		t.Helper()
		if extra == nil {
			extra = map[string]any{}
		}
		extra["op"] = op
		if err := json.NewEncoder(input).Encode(extra); err != nil {
			t.Fatal(err)
		}
		return readLine()
	}
	alias := filepath.Join(t.TempDir(), "private-simulator")
	if err = os.Symlink(device, alias); err != nil {
		t.Fatal(err)
	}
	p, err := OpenSimulatorPTY(alias)
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if duplicate, err := OpenSimulatorPTY(device); err == nil {
		duplicate.Close()
		t.Fatal("duplicate canonical owner accepted")
	}
	b := make([]byte, 128)
	start := time.Now()
	if n, err := p.Read(b); n != 0 || err != nil {
		t.Fatal("idle read is not an empty poll", n, err)
	}
	if time.Since(start) > 200*time.Millisecond {
		t.Fatal("idle read blocked")
	}
	data := []byte{0, 10, 13, 17, 19, 24, 127, 128, 255}
	request("send", map[string]any{"hex": hex.EncodeToString(data)})
	var got []byte
	deadline := time.Now().Add(2 * time.Second)
	for len(got) < len(data) && time.Now().Before(deadline) {
		n, err := p.Read(b)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, b[:n]...)
		time.Sleep(time.Millisecond)
	}
	if !bytes.Equal(got, data) {
		t.Fatalf("incoming bytes changed: %x", got)
	}
	if n, err := p.Write(data); err != nil || n != len(data) {
		t.Fatal(n, err)
	}
	if got := request("receive", map[string]any{"count": len(data)}); got != hex.EncodeToString(data) {
		t.Fatalf("outgoing bytes changed or terminal echoed input: %s", got)
	}
	if err = p.Close(); err != nil {
		t.Fatal(err)
	}
	if err = p.Close(); err != nil {
		t.Fatal(err)
	}
	if _, err = p.Read(b); !errors.Is(err, os.ErrClosed) {
		t.Fatal(err)
	}
	if _, err = p.Write(data); !errors.Is(err, os.ErrClosed) {
		t.Fatal(err)
	}
	p, err = OpenSimulatorPTY(device)
	if err != nil {
		t.Fatal("lease/exclusive mode not released", err)
	}
	defer p.Close()
	request("close-master", nil)
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		_, err = p.Read(b)
		if err != nil {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if err == nil {
		t.Fatal("master hangup never reached polling reader")
	}
	// Linux may report EIO, BSD EOF; both are terminal, unlike an empty poll.
	t.Log(fmt.Sprintf("anonymous PTY hangup: %v (EOF=%v)", err, errors.Is(err, io.EOF)))
}
