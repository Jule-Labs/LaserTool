package grbl

import "lasertool/internal/serialport"

func openPTY(path string) (serialport.Port, error) { return serialport.OpenSimulatorPTY(path) }
