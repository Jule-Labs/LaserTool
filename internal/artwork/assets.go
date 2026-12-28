package artwork

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
)

type Asset struct {
	Name   string `json:"name"`
	Format string `json:"format"`
	Text   string `json:"text"`
}

func ParseAssets(assets []Asset) (*Document, error) {
	return ParseAssetsWithTolerance(assets, Tolerance)
}
func ParseAssetsWithTolerance(assets []Asset, tolerance float64) (*Document, error) {
	if tolerance <= 0 || tolerance > Tolerance {
		return nil, fmt.Errorf("invalid import tolerance")
	}
	if len(assets) < 1 || len(assets) > 32 {
		return nil, fmt.Errorf("project requires 1–32 embedded artwork sources")
	}
	result := &Document{Units: "mm", Tolerance: tolerance, Paths: []Path{}, Warnings: []string{}}
	bytes, points := 0, 0
	for i, a := range assets {
		if len(a.Name) < 1 || len(a.Name) > 512 {
			return nil, fmt.Errorf("invalid source name")
		}
		bytes += len(a.Text)
		if bytes > 8*1024*1024 {
			return nil, fmt.Errorf("embedded sources exceed 8 MiB")
		}
		var doc *Document
		var err error
		switch a.Format {
		case "dxf":
			doc, err = parseDXF([]byte(a.Text), tolerance)
		case "svg":
			doc, err = parseSVG([]byte(a.Text), tolerance)
		default:
			return nil, fmt.Errorf("unsupported artwork format")
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %w", a.Name, err)
		}
		for _, p := range doc.Paths {
			if p.Compound != "" {
				p.Compound = fmt.Sprintf("source-%d-%s", i, p.Compound)
			}
			if p.Group != "" {
				p.Group = fmt.Sprintf("source-%d-%s", i, p.Group)
			}
			points += len(p.Points)
			if points > maxPoints || len(result.Paths) >= 2000 {
				return nil, fmt.Errorf("combined source geometry budget exceeded")
			}
			result.Paths = append(result.Paths, p)
		}
		for _, w := range doc.Warnings {
			result.Warnings = append(result.Warnings, a.Name+": "+w)
		}
	}
	raw, _ := json.Marshal(assets)
	result.SHA256 = fmt.Sprintf("%x", sha256.Sum256(raw))
	return result, nil
}
