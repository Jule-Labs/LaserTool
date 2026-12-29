package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"testing"
)

func TestNumericMap(t *testing.T) {
	decode := func(data []byte) (grayMap, error) {
		input, _ := json.Marshal(data)
		return decodeDepth(bytes.NewReader(input))
	}
	img := image.NewGray16(image.Rect(0, 0, 2, 2))
	copy(img.Pix, []byte{0, 1, 128, 0, 128, 1, 255, 255})
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatal(err)
	}
	got, err := decode(b.Bytes())
	if err != nil || !bytes.Equal(got.Samples, img.Pix) || got.Width != 2 || got.Height != 2 {
		t.Fatal(got, err)
	}
	if _, err := decode(b.Bytes()[:35]); err == nil {
		t.Fatal("truncated PNG")
	}
	b.Reset()
	png.Encode(&b, image.NewGray(img.Rect))
	if _, err := decode(b.Bytes()); err == nil {
		t.Fatal("8-bit")
	}
}
