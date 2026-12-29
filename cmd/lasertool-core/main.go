package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"lasertool/internal/artwork"
	"lasertool/internal/grbl"
	"lasertool/internal/preview"
	"lasertool/internal/serialport"
	"lasertool/internal/simulator"
	"os"
)

type request struct {
	ID     int    `json:"id"`
	Action string `json:"action"`
}
type response struct {
	ID       int                `json:"id"`
	Snapshot simulator.Snapshot `json:"snapshot"`
	Error    string             `json:"error,omitempty"`
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--gray16" {
		result, err := decodeDepth(os.Stdin)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		json.NewEncoder(os.Stdout).Encode(result)
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "--usb-grbl" {
		port, err := serialport.OpenUSB(os.Args[2])
		if err == nil {
			err = grbl.RunUSB(port, os.Stdin, os.Stdout)
			port.Close()
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "--transport-info" {
		json.NewEncoder(os.Stdout).Encode(serialport.Capabilities())
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "--virtualcnc-pty" {
		if e := grbl.RunSerialLab(os.Args[2], os.Stdin, os.Stdout); e != nil {
			fmt.Fprintln(os.Stderr, e)
			os.Exit(1)
		}
		return
	}

	if len(os.Args) == 2 && os.Args[1] == "--job-lab" {
		lab := grbl.NewLab()
		scanner := bufio.NewScanner(os.Stdin)
		scanner.Buffer(make([]byte, 4096), 20*1024*1024)
		output := json.NewEncoder(os.Stdout)
		for scanner.Scan() {
			var req struct {
				ID     int              `json:"id"`
				Action string           `json:"action"`
				JobID  string           `json:"jobId"`
				Code   string           `json:"code"`
				Start  *[2]float64      `json:"start"`
				Jog    *grbl.JogRequest `json:"jog"`
			}
			if err := json.Unmarshal(scanner.Bytes(), &req); err != nil {
				output.Encode(map[string]any{"id": req.ID, "error": "invalid lab request"})
				continue
			}
			snapshot, err := lab.Request(req.Action, req.JobID, req.Code, req.Jog, req.Start)
			res := map[string]any{"id": req.ID, "snapshot": snapshot}
			if err != nil {
				res["error"] = err.Error()
			}
			if output.Encode(res) != nil {
				os.Exit(1)
			}
		}
		if scanner.Err() != nil {
			fmt.Fprintln(os.Stderr, scanner.Err())
			os.Exit(1)
		}
		return
	}

	if len(os.Args) == 2 && os.Args[1] == "--import-artwork" {
		data, err := io.ReadAll(io.LimitReader(os.Stdin, 24*1024*1024+1))
		if err == nil && len(data) > 24*1024*1024 {
			err = fmt.Errorf("artwork request exceeds limit")
		}
		var assets []artwork.Asset
		if err == nil {
			err = json.Unmarshal(data, &assets)
		}
		var doc *artwork.Document
		if err == nil {
			doc, err = artwork.ParseAssets(assets)
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		json.NewEncoder(os.Stdout).Encode(doc)
		return
	}

	if len(os.Args) == 2 && (os.Args[1] == "--audit-linear" || os.Args[1] == "--preview" || os.Args[1] == "--export-arcs" || os.Args[1] == "--export-gcode" || os.Args[1] == "--frame-lab") {
		data, err := io.ReadAll(io.LimitReader(os.Stdin, preview.MaxBytes+1))
		if err == nil && len(data) > preview.MaxBytes {
			err = fmt.Errorf("preview request exceeds size limit")
		}
		var req preview.Request
		if err == nil {
			err = json.Unmarshal(data, &req)
		}
		var result preview.Result
		if err == nil {
			result, err = preview.Build(req)
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		if os.Args[1] == "--audit-linear" {
			text, e := preview.Encode(result)
			if e != nil {
				fmt.Fprintln(os.Stderr, e)
				os.Exit(1)
			}
			audit, e := grbl.AuditLinear(result, text)
			if e != nil {
				fmt.Fprintln(os.Stderr, e)
				os.Exit(1)
			}
			json.NewEncoder(os.Stdout).Encode(audit)
		} else if os.Args[1] == "--export-arcs" {
			text, report, e := preview.EncodeArcs(result)
			if e != nil {
				fmt.Fprintln(os.Stderr, e)
				os.Exit(1)
			}
			json.NewEncoder(os.Stdout).Encode(map[string]any{"gcode": text, "planId": result.ID, "arcReport": report})
		} else if os.Args[1] == "--export-gcode" || os.Args[1] == "--frame-lab" {
			text, err := preview.Encode(result)
			if os.Args[1] == "--frame-lab" {
				text, err = preview.EncodeFrame(result)
			}
			if err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
			json.NewEncoder(os.Stdout).Encode(map[string]string{"gcode": text, "planId": result.ID})
		} else {
			json.NewEncoder(os.Stdout).Encode(result)
		}
		return
	}

	if len(os.Args) == 2 && os.Args[1] == "--import-dxf" {
		data, err := io.ReadAll(io.LimitReader(os.Stdin, artwork.MaxBytes+1))
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		doc, err := artwork.Parse(data)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		json.NewEncoder(os.Stdout).Encode(doc)
		return
	}
	s := simulator.New()
	if len(os.Args) == 2 && os.Args[1] == "--self-test" {
		if err := s.Execute("connect"); err != nil {
			panic(err)
		}
		if s.Execute("M3 S1000") == nil || s.HardwareEnabled {
			panic("hardware boundary failed")
		}
		json.NewEncoder(os.Stdout).Encode(s.Snapshot)
		return
	}
	if len(os.Args) != 1 {
		fmt.Fprintln(os.Stderr, "Stage 0 accepts no device options")
		os.Exit(2)
	}
	input := bufio.NewScanner(os.Stdin)
	input.Buffer(make([]byte, 4096), 16384)
	output := json.NewEncoder(os.Stdout)
	for input.Scan() {
		var req request
		if err := json.Unmarshal(input.Bytes(), &req); err != nil {
			output.Encode(response{Error: "invalid request", Snapshot: s.Snapshot})
			continue
		}
		res := response{ID: req.ID}
		if req.Action != "snapshot" {
			if err := s.Execute(req.Action); err != nil {
				res.Error = err.Error()
			}
		}
		res.Snapshot = s.Snapshot
		if err := output.Encode(res); err != nil {
			os.Exit(1)
		}
	}
	if input.Err() != nil {
		fmt.Fprintln(os.Stderr, input.Err())
		os.Exit(1)
	}
}
