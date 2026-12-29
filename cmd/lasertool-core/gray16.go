package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
)

// Keep the original unsigned sample values. Color-managed display pixels
// cannot represent the precision or the meaning of a numeric height map.
type grayMap struct {
	Width   int    `json:"width"`
	Height  int    `json:"height"`
	Samples []byte `json:"samples"`
}

func decodeDepth(r io.Reader) (grayMap, error) {
	var data []byte
	var empty grayMap
	if err := json.NewDecoder(io.LimitReader(r, 24<<20)).Decode(&data); err != nil || len(data) > 16000000 {
		return empty, fmt.Errorf("invalid depth image or file over 16 MB")
	}
	config, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.ColorModel != color.Gray16Model || config.Height <= 0 || config.Width > 12000000/config.Height {
		return empty, fmt.Errorf("use a 16-bit grayscale PNG without transparency, up to 12 megapixels")
	}
	decoded, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return empty, fmt.Errorf("unable to decode 16-bit depth image: %w", err)
	}
	img, ok := decoded.(*image.Gray16)
	if !ok || len(img.Pix) != 2*config.Width*config.Height {
		return empty, fmt.Errorf("expected 16-bit grayscale samples without transparency")
	}
	return grayMap{config.Width, config.Height, img.Pix}, nil
}
