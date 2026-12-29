// Package preview produces bounded, offline line rehearsals from source DXF.
// It has no transport, G-code, readiness or manufacturing authority.
package preview

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"lasertool/internal/artwork"
	"lasertool/internal/geometry"
	"math"
	"regexp"
	"sort"
	"strings"
)

const MaxBytes = 24 * 1024 * 1024

type Operation struct {
	Tabs          *Tabs    `json:"tabs,omitempty"`
	AirAssist     bool     `json:"airAssist"`
	Order         string   `json:"order"`
	OutlineSpeed  *float64 `json:"outlineSpeed"`
	OutlinePower  *float64 `json:"outlinePower"`
	OutlinePasses int      `json:"outlinePasses"`
	KerfSide      string   `json:"kerfSide,omitempty"`
	ReverseCut    bool     `json:"reverseCut,omitempty"`
	Kerf          float64  `json:"kerf"`
	FillRule      string   `json:"fillRule"`
	Interval      float64  `json:"interval"`
	ScanAngle     float64  `json:"scanAngle"`
	Overscan      float64  `json:"overscan"`
	Kind          string   `json:"kind"`
	Speed         *float64 `json:"speed"`
	Power         *float64 `json:"power"`
	Passes        int      `json:"passes"`
}
type Layer struct {
	Repeat    *Repeat   `json:"repeat,omitempty"`
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Color     string    `json:"color"`
	Visible   *bool     `json:"visible"`
	Locked    *bool     `json:"locked"`
	Include   *bool     `json:"include"`
	Operation Operation `json:"operation"`
}
type Item struct {
	Index  int       `json:"index"`
	DX     float64   `json:"dx"`
	DY     float64   `json:"dy"`
	Matrix []float64 `json:"matrix"`
}
type Group struct {
	RepairTolerance float64 `json:"repairTolerance"`
	ID              string  `json:"id"`
	Name            string  `json:"name"`
	LayerID         string  `json:"layerId"`
	Items           []Item  `json:"items"`
	DX              float64 `json:"dx"`
	DY              float64 `json:"dy"`
}
type Placement struct {
	Mode   string  `json:"mode"`
	Anchor string  `json:"anchor"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
}
type Stock struct {
	Outline []artwork.Point `json:"outline,omitempty"`
	Enabled bool            `json:"enabled"`
	X       float64         `json:"x"`
	Y       float64         `json:"y"`
	Width   float64         `json:"width"`
	Height  float64         `json:"height"`
}
type Project struct {
	Repeat    *Repeat   `json:"repeat,omitempty"`
	Stock     *Stock    `json:"stock,omitempty"`
	Placement Placement `json:"placement"`
	Version   int       `json:"version"`
	Layers    []Layer   `json:"layers"`
	Groups    []Group   `json:"groups"`
}
type Field struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type Request struct {
	Field   *Field          `json:"field,omitempty"`
	Sources []artwork.Asset `json:"sources"`
	Source  string          `json:"source"`
	Layout  Project         `json:"layout"`
}

// Locations use resolved plan coordinates; editor navigation subtracts ResolvedOffset.
// A missing group (e.g. unioned fill) deliberately targets the whole layer.
type DiagnosticTarget struct {
	LayerID       string          `json:"layerId,omitempty"`
	GroupID       string          `json:"groupId,omitempty"`
	SourceIndices []int           `json:"sourceIndices,omitempty"`
	Points        []artwork.Point `json:"points,omitempty"`
	Setting       string          `json:"setting,omitempty"`
}
type Diagnostic struct {
	Target  *DiagnosticTarget `json:"target,omitempty"`
	Level   string            `json:"level"`
	Code    string            `json:"code"`
	Message string            `json:"message"`
}
type Path struct {
	Tab           bool `json:"tab,omitempty"`
	Hole          bool `json:"hole,omitempty"`
	Sweep         bool `json:"sweep,omitempty"`
	connector     bool
	ProgramRun    int             `json:"programRun,omitempty"`
	LayerRun      int             `json:"layerRun,omitempty"`
	Cooling       *Cooling        `json:"cooling,omitempty"`
	SourceIndices []int           `json:"sourceIndices,omitempty"`
	Closed        bool            `json:"closed"`
	TravelFeed    float64         `json:"travelFeed"`
	Kind          string          `json:"kind"`
	Powered       bool            `json:"powered"`
	LayerID       string          `json:"layerId"`
	GroupID       string          `json:"groupId"`
	Name          string          `json:"name"`
	Color         string          `json:"color"`
	SourceIndex   int             `json:"sourceIndex"`
	Pass          int             `json:"pass"`
	Operation     Operation       `json:"operation"`
	Points        []artwork.Point `json:"points"`
}
type Stats struct {
	SweepSeconds     float64 `json:"sweepSeconds,omitempty"`
	CoolingSeconds   float64 `json:"coolingSeconds,omitempty"`
	Contours         int     `json:"contours"`
	EstimatedMinutes float64 `json:"estimatedMinutes"`
	Outlines         int     `json:"outlines"`
	Traversals       int     `json:"traversals"`
	LengthMM         float64 `json:"lengthMm"`
	TravelMM         float64 `json:"travelMm"`
	Layers           int     `json:"layers"`
}
type Result struct {
	Originals        []OriginalPath  `json:"originals"`
	ReviewBounds     ReviewBounds    `json:"reviewBounds"`
	StockOutline     []artwork.Point `json:"stockOutline,omitempty"`
	Frame            []artwork.Point `json:"frame"`
	Placement        Placement       `json:"placement"`
	ResolvedOffset   [2]float64      `json:"resolvedOffset"`
	Compiler         string          `json:"compiler"`
	Bounds           [4]float64      `json:"bounds"`
	SourceHash       string          `json:"sourceHash"`
	ID               string          `json:"id"`
	HardwareEnabled  bool            `json:"hardwareEnabled"`
	ExecutionAllowed bool            `json:"executionAllowed"`
	RehearsalAllowed bool            `json:"rehearsalAllowed"`
	Paths            []Path          `json:"paths"`
	Diagnostics      []Diagnostic    `json:"diagnostics"`
	Stats            Stats           `json:"stats"`
}

var identifier = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
var color = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func finite(n float64) bool     { return !math.IsNaN(n) && !math.IsInf(n, 0) }
func coordinate(n float64) bool { return finite(n) && math.Abs(n) <= 1e7 }
func name(s string) bool        { return len(strings.TrimSpace(s)) > 0 && len([]rune(s)) <= 80 }
func validate(p Project, doc *artwork.Document) error {
	if (p.Version != 3 && p.Version != 4 && p.Version != 5 && p.Version != 6) || len(p.Layers) < 1 || len(p.Layers) > 64 || len(p.Groups) > 2000 {
		return fmt.Errorf("invalid project layers or groups")
	}
	if p.Placement.Mode != "" && p.Placement.Mode != "bed" && p.Placement.Mode != "relative" {
		return fmt.Errorf("invalid placement mode")
	}
	if !coordinate(p.Placement.X) || !coordinate(p.Placement.Y) {
		return fmt.Errorf("invalid declared head position")
	}
	if p.Placement.Mode == "relative" {
		if _, ok := anchors[p.Placement.Anchor]; !ok {
			return fmt.Errorf("invalid placement anchor")
		}
	}
	if p.Stock != nil {
		s := p.Stock
		if p.Version < 5 && s.Outline != nil {
			return fmt.Errorf("stock outlines require study version 5")
		}
		if _, err := stockPolygon(s); err != nil {
			return err
		}
		if !coordinate(s.X) || !coordinate(s.Y) || !finite(s.Width) || !finite(s.Height) || s.Width <= 0 || s.Width > 400 || s.Height <= 0 || s.Height > 415 {
			return fmt.Errorf("invalid stock envelope")
		}
	}
	if !p.Repeat.valid() || p.Repeat != nil && p.Repeat.Sweep != 0 {
		return fmt.Errorf("invalid program repeat")
	}
	layers := map[string]bool{}
	groups := map[string]bool{}
	items, points := 0, 0
	for _, l := range p.Layers {
		if !l.Repeat.valid() {
			return fmt.Errorf("invalid layer repeat")
		}
		op := l.Operation
		if op.Tabs != nil && (op.Kind != "cut" || !op.Tabs.valid()) {
			return fmt.Errorf("invalid cut tabs")
		}
		if op.Order != "" && op.Order != "fill-first" && op.Order != "outline-first" {
			return fmt.Errorf("invalid stage order")
		}
		if op.OutlineSpeed != nil && (!finite(*op.OutlineSpeed) || *op.OutlineSpeed <= 0 || *op.OutlineSpeed > 100000) || op.OutlinePower != nil && (!finite(*op.OutlinePower) || *op.OutlinePower < 0 || *op.OutlinePower > 100) || op.Kind == "fill-line" && (op.OutlinePasses < 1 || op.OutlinePasses > 100) {
			return fmt.Errorf("invalid outline settings")
		}

		if !identifier.MatchString(l.ID) || layers[l.ID] || !name(l.Name) || !color.MatchString(l.Color) || l.Visible == nil || l.Locked == nil || l.Include == nil {
			return fmt.Errorf("invalid or duplicate layer")
		}
		layers[l.ID] = true
		if (op.Kind != "unassigned" && op.Kind != "cut" && op.Kind != "score" && op.Kind != "fill" && op.Kind != "fill-line") || op.Passes < 1 || op.Passes > 100 || op.Speed != nil && (!finite(*op.Speed) || *op.Speed <= 0 || *op.Speed > 100000) || op.Power != nil && (!finite(*op.Power) || *op.Power < 0 || *op.Power > 100) {
			return fmt.Errorf("invalid operation")
		}

		if (op.ReverseCut || op.KerfSide != "") && op.Kind != "cut" {
			return fmt.Errorf("cut direction requires a cut layer")
		}
		if op.KerfSide != "" && ((op.KerfSide != "inside" && op.KerfSide != "outside") || op.Kerf <= 0) {
			return fmt.Errorf("invalid kerf side or width")
		}
		if !finite(op.Kerf) || math.Abs(op.Kerf) > 5 || !finite(op.Interval) || op.Interval < .01 || op.Interval > 10 || !finite(op.ScanAngle) || math.Abs(op.ScanAngle) > 180 || !finite(op.Overscan) || op.Overscan < 0 || op.Overscan > 100 || (op.FillRule != "source" && op.FillRule != "evenodd" && op.FillRule != "nonzero") {
			return fmt.Errorf("invalid kerf/fill settings")
		}
	}
	for _, g := range p.Groups {
		if !identifier.MatchString(g.ID) || groups[g.ID] || !name(g.Name) || !layers[g.LayerID] || !coordinate(g.DX) || !coordinate(g.DY) || len(g.Items) < 1 || !finite(g.RepairTolerance) || g.RepairTolerance < 0 || g.RepairTolerance > 1 {
			return fmt.Errorf("invalid group or placement")
		}
		groups[g.ID] = true
		for _, item := range g.Items {
			if item.Index < 0 || item.Index >= len(doc.Paths) || !coordinate(item.DX) || !coordinate(item.DY) || len(item.Matrix) != 4 {
				return fmt.Errorf("invalid outline or transform")
			}
			for _, v := range item.Matrix {
				if !finite(v) || math.Abs(v) > 10000 {
					return fmt.Errorf("invalid transform")
				}
			}
			if math.Abs(item.Matrix[0]*item.Matrix[3]-item.Matrix[1]*item.Matrix[2]) < 1e-12 {
				return fmt.Errorf("degenerate transform")
			}
			items++
			points += len(doc.Paths[item.Index].Points)
			if items > 10000 || points > 250000 {
				return fmt.Errorf("study geometry budget exceeded")
			}
		}
	}
	return nil
}
func distance(a, b artwork.Point) float64 { return math.Hypot(a.X-b.X, a.Y-b.Y) }

// Coincident sampled outlines are compared in both directions. This is an exact
// duplicate check, not a general curve intersection / overlap certificate.
func fingerprint(points []artwork.Point) string {
	a, _ := json.Marshal(points)
	rev := make([]artwork.Point, len(points))
	for i := range points {
		rev[i] = points[len(points)-1-i]
	}
	b, _ := json.Marshal(rev)
	if string(b) < string(a) {
		a = b
	}
	sum := sha256.Sum256(a)
	return hex.EncodeToString(sum[:])
}

func transform(p artwork.Point, g Group, i Item) artwork.Point {
	m := i.Matrix
	return artwork.Point{X: m[0]*p.X + m[2]*p.Y + g.DX + i.DX, Y: m[1]*p.X + m[3]*p.Y + g.DY + i.DY}
}

var anchors = map[string][2]float64{"bottom-left": {0, 0}, "bottom": {.5, 0}, "bottom-right": {1, 0}, "left": {0, .5}, "center": {.5, .5}, "right": {1, .5}, "top-left": {0, 1}, "top": {.5, 1}, "top-right": {1, 1}}

func Build(req Request) (Result, error) {
	r := Result{Compiler: "offline-vector-v7", Paths: []Path{}, Diagnostics: []Diagnostic{}, Bounds: [4]float64{math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)}}
	field := Field{400, 415}
	if req.Field != nil {
		field = *req.Field
		if !finite(field.Width) || !finite(field.Height) || field.Width < 1 || field.Height < 1 || field.Width > 400 || field.Height > 415 {
			return Result{}, fmt.Errorf("invalid machine field")
		}
	}
	assets := req.Sources
	if len(assets) == 0 && req.Source != "" {
		assets = []artwork.Asset{{Name: "legacy.dxf", Format: "dxf", Text: req.Source}}
	}
	doc, err := artwork.ParseAssets(assets)
	if err != nil {
		return Result{}, err
	}
	if err = validate(req.Layout, doc); err != nil {
		return Result{}, err
	}

	maxScale := 1.0
	for _, g := range req.Layout.Groups {
		for _, item := range g.Items {
			m := item.Matrix
			trace := m[0]*m[0] + m[1]*m[1] + m[2]*m[2] + m[3]*m[3]
			det := m[0]*m[3] - m[1]*m[2]
			scale := math.Sqrt((trace + math.Sqrt(math.Max(0, trace*trace-4*det*det))) / 2)
			maxScale = math.Max(maxScale, scale)
		}
	}
	if maxScale > 1+1e-12 {
		doc, err = artwork.ParseAssetsWithTolerance(assets, artwork.Tolerance/maxScale)
		if err != nil {
			return Result{}, err
		}
		if err = validate(req.Layout, doc); err != nil {
			return Result{}, err
		}
	}

	r.Placement = req.Layout.Placement
	if r.Placement.Mode == "" {
		r.Placement = Placement{Mode: "bed", Anchor: "center", X: field.Width / 2, Y: field.Height / 2}
	}
	shiftX, shiftY := 0.0, 0.0
	if r.Placement.Mode == "relative" {
		bounds := [4]float64{math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)}
		for _, g := range req.Layout.Groups {
			included := false
			for _, l := range req.Layout.Layers {
				if l.ID == g.LayerID {
					included = *l.Include
					break
				}
			}
			if !included {
				continue
			}
			for _, item := range g.Items {
				for _, point := range doc.Paths[item.Index].Points {
					p := transform(point, g, item)
					bounds[0] = math.Min(bounds[0], p.X)
					bounds[1] = math.Min(bounds[1], p.Y)
					bounds[2] = math.Max(bounds[2], p.X)
					bounds[3] = math.Max(bounds[3], p.Y)
				}
			}
		}
		if !math.IsInf(bounds[0], 0) {
			a := anchors[r.Placement.Anchor]
			shiftX = r.Placement.X - (bounds[0] + a[0]*(bounds[2]-bounds[0]))
			shiftY = r.Placement.Y - (bounds[1] + a[1]*(bounds[3]-bounds[1]))
		}
	}
	r.ResolvedOffset = [2]float64{shiftX, shiftY}
	if stock := req.Layout.Stock; stock != nil && stock.Enabled {
		outline := stock.Outline
		if outline == nil {
			outline = []artwork.Point{{X: 0, Y: 0}, {X: stock.Width, Y: 0}, {X: stock.Width, Y: stock.Height}, {X: 0, Y: stock.Height}}
		}
		for _, q := range outline {
			r.StockOutline = append(r.StockOutline, artwork.Point{X: q.X + stock.X + shiftX, Y: q.Y + stock.Y + shiftY})
		}
		r.StockOutline = append(r.StockOutline, r.StockOutline[0])
	}
	r.SourceHash = doc.SHA256
	raw, _ := json.Marshal(struct {
		Compiler, Source string
		Layout           Project
		Field            Field
	}{r.Compiler, doc.SHA256, req.Layout, field})
	hash := sha256.Sum256(raw)
	r.ID = hex.EncodeToString(hash[:])
	diagnosticKeys := map[string]bool{}
	suppressed := 0
	var context *DiagnosticTarget
	add := func(level, code, message string, targets ...*DiagnosticTarget) {
		target := context
		if len(targets) > 0 {
			target = targets[0]
		}
		encoded, _ := json.Marshal(target)
		key := level + code + message + string(encoded)
		if diagnosticKeys[key] {
			return
		}
		diagnosticKeys[key] = true
		if level != "error" && len(r.Diagnostics) >= 200 {
			suppressed++
			return
		}
		r.Diagnostics = append(r.Diagnostics, Diagnostic{Target: target, Level: level, Code: code, Message: message})
	}
	add("info", "offline-only", "Offline plan only; physical machine bounds, reference, material settings and optical behavior are unqualified. Only the private VirtualCNC pseudo-terminal can receive plans; physical devices remain disabled.")
	for _, w := range doc.Warnings {
		add("warning", "import-warning", w)
	}
	points := 0
	type boundaryKey struct{ code, layer, group string }
	boundaryIssues := map[boundaryKey]bool{}
	stockBudget := 20000000
	var stockShape []artwork.Point
	if req.Layout.Stock != nil {
		stockShape, _ = stockPolygon(req.Layout.Stock)
	}
	seen := map[string]bool{}
	var last *artwork.Point
	if r.Placement.Mode == "relative" {
		head := artwork.Point{X: r.Placement.X, Y: r.Placement.Y}
		last = &head
	}
	appendPath := func(p Path) error {
		points += len(p.Points)
		if points > 500000 || len(r.Paths) >= 20000 {
			return fmt.Errorf("preview exceeds 500,000 points or 20,000 traversals; reduce complexity, passes or fill density")
		}
		boundary := func(code, message, setting string, i int) {
			key := boundaryKey{code, p.LayerID, p.GroupID}
			if boundaryIssues[key] {
				return
			}
			boundaryIssues[key] = true
			previous := p.Points[i]
			if i == 0 && len(p.Points) > 1 {
				previous = p.Points[1]
			}
			if i > 0 {
				previous = p.Points[i-1]
			}
			target := &DiagnosticTarget{LayerID: p.LayerID, GroupID: p.GroupID, Points: []artwork.Point{previous, p.Points[i]}, Setting: setting}
			if p.SourceIndex >= 0 {
				target.SourceIndices = p.SourceIndices
				if len(target.SourceIndices) == 0 {
					target.SourceIndices = []int{p.SourceIndex}
				}
			}
			add("error", code, fmt.Sprintf("%s: %s First affected segment is marked; rebuild after correcting it.", p.Name, message), target)
		}
		for i, q := range p.Points {
			outsideStock := false
			if stock := req.Layout.Stock; stock != nil && stock.Enabled && p.Kind != "travel" {
				x, y := q.X-shiftX, q.Y-shiftY
				if x < stock.X-1e-7 || y < stock.Y-1e-7 || x > stock.X+stock.Width+1e-7 || y > stock.Y+stock.Height+1e-7 {
					outsideStock = true
				} else if len(stockShape) > 0 && !boundaryIssues[boundaryKey{"outside-stock", p.LayerID, p.GroupID}] {
					local := artwork.Point{X: x - stock.X, Y: y - stock.Y}
					previous := local
					if i > 0 {
						previous = artwork.Point{X: p.Points[i-1].X - shiftX - stock.X, Y: p.Points[i-1].Y - shiftY - stock.Y}
					}
					covered, err := stockCoversSegment(previous, local, stockShape, &stockBudget)
					if err != nil {
						return err
					}
					if !covered {
						outsideStock = true
					}
				}
			}
			if outsideStock {
				boundary("outside-stock", "Cut/engraving paths extend beyond the stock outline; kerf is included.", "stock", i)
			}

			r.Bounds[0] = math.Min(r.Bounds[0], q.X)
			r.Bounds[1] = math.Min(r.Bounds[1], q.Y)
			r.Bounds[2] = math.Max(r.Bounds[2], q.X)
			r.Bounds[3] = math.Max(r.Bounds[3], q.Y)
			if q.X < -1e-7 || q.Y < -1e-7 || q.X > field.Width+1e-7 || q.Y > field.Height+1e-7 {
				boundary("outside-bed", fmt.Sprintf("Planned paths or overscan extend outside the %g × %g mm field.", field.Width, field.Height), "placement", i)
			}
			if i > 0 {
				length := distance(p.Points[i-1], q)
				if p.Kind == "travel" {
					r.Stats.TravelMM += length
					feed := p.TravelFeed
					if feed <= 0 {
						feed = 3000
					}
					r.Stats.EstimatedMinutes += length / feed
				} else {
					r.Stats.LengthMM += length
					if p.Operation.Speed != nil {
						r.Stats.EstimatedMinutes += length / *p.Operation.Speed
					}
				}
			}
		}
		r.Paths = append(r.Paths, p)
		end := p.Points[len(p.Points)-1]
		last = &end
		if p.Kind != "travel" {
			r.Stats.Traversals++
		}
		return nil
	}
	emit := func(p Path) error {
		if p.Kind == "travel" && len(p.Points) == 2 && distance(p.Points[0], p.Points[1]) < 1e-10 {
			return nil
		}
		if len(p.Points) < 2 {
			return nil
		}
		if last != nil && distance(*last, p.Points[0]) > 1e-10 {
			travel := p
			travel.connector = true
			travel.Kind = "travel"
			travel.TravelFeed = 0
			travel.Powered = false
			travel.Points = []artwork.Point{*last, p.Points[0]}
			if e := appendPath(travel); e != nil {
				return e
			}
		}
		return appendPath(p)
	}
	type planned struct {
		c geometry.Contour
		g Group
		l Layer
	}
	stages := []Layer{}
	for _, l := range req.Layout.Layers {
		if l.Operation.Kind != "fill-line" {
			stages = append(stages, l)
			continue
		}
		fill, line := l, l
		fill.Operation.Kind = "fill"
		line.Operation.Kind = "score"
		line.Operation.Speed = l.Operation.OutlineSpeed
		line.Operation.Power = l.Operation.OutlinePower
		line.Operation.Passes = l.Operation.OutlinePasses
		line.Operation.Kerf = 0
		if l.Operation.Order == "outline-first" {
			stages = append(stages, line, fill)
		} else {
			stages = append(stages, fill, line)
		}
	}
	countedLayers := map[string]bool{}
	for _, l := range stages {
		context = &DiagnosticTarget{LayerID: l.ID, Setting: "operation"}
		if !*l.Include {
			add("info", "excluded-layer", fmt.Sprintf("Layer %q is excluded from output.", l.Name), &DiagnosticTarget{LayerID: l.ID, Setting: "layers"})
			continue
		}
		groups := []Group{}
		for _, g := range req.Layout.Groups {
			if g.LayerID == l.ID {
				g.DX += shiftX
				g.DY += shiftY
				groups = append(groups, g)
			}
		}
		if len(groups) == 0 {
			continue
		}
		firstStage := !countedLayers[l.ID]
		countedLayers[l.ID] = true
		if firstStage {
			r.Stats.Layers++
		}
		if l.Operation.AirAssist {
			add("warning", "air-unqualified", "Air assist uses the simulator M8/M9 convention. Falcon pump mapping and pressure feedback remain unqualified; intensity is set on the cutter.")
		}

		if !*l.Visible {
			add("warning", "hidden-included", fmt.Sprintf("Layer %q is hidden in the editor and included in the plan.", l.Name), &DiagnosticTarget{LayerID: l.ID, Setting: "layers"})
		}
		if l.Operation.Kind == "unassigned" {
			add("error", "unassigned", fmt.Sprintf("Layer %q needs an operation.", l.Name))
		}
		if l.Operation.Speed == nil || l.Operation.Power == nil {
			add("error", "missing-settings", fmt.Sprintf("Layer %q needs speed and power; no material defaults are assumed.", l.Name))
		}
		if l.Operation.Power != nil && *l.Operation.Power == 0 {
			add("warning", "zero-power", fmt.Sprintf("Layer %q has zero power.", l.Name))
		}
		plans := []planned{}
		for _, g := range groups {
			context = &DiagnosticTarget{LayerID: l.ID, GroupID: g.ID}
			lines := []geometry.Line{}
			for _, item := range g.Items {
				source := doc.Paths[item.Index]
				world := make([]artwork.Point, len(source.Points))
				for i, p := range source.Points {
					world[i] = transform(p, g, item)
				}
				rule := source.FillRule
				if rule == "" {
					rule = "evenodd"
				}
				lines = append(lines, geometry.Line{Points: world, Closed: source.Closed, Source: item.Index, Rule: rule})
				key := fingerprint(world)
				if firstStage && seen[key] {
					add("warning", "duplicate-outlines", fmt.Sprintf("Part %q contains an exactly repeated sampled outline; review repeated exposure.", g.Name), &DiagnosticTarget{LayerID: l.ID, GroupID: g.ID, SourceIndices: []int{item.Index}})
				}
				if firstStage {
					seen[key] = true
					r.Stats.Outlines++
				}
			}
			analysis, e := geometry.Reconstruct(lines, g.RepairTolerance)
			if e != nil {
				add("error", "topology", fmt.Sprintf("Part %q: %s", g.Name, e))
				analysis = geometry.Analysis{}
				for _, line := range lines {
					analysis.Contours = append(analysis.Contours, geometry.Contour{Points: line.Points, Closed: line.Closed, Sources: []int{line.Source}, Rule: line.Rule})
				}
			}
			if analysis.Open > 0 {
				level := "warning"
				if l.Operation.Kind == "fill" || l.Operation.Kerf != 0 {
					level = "error"
				}
				for _, c := range analysis.Contours {
					if c.Closed || len(c.Points) < 2 {
						continue
					}
					ends := []artwork.Point{c.Points[0], c.Points[len(c.Points)-1]}
					add(level, "open-endpoints", fmt.Sprintf("Part %q has an open contour; endpoint separation %.6f mm. Gaps were not automatically closed.", g.Name, distance(ends[0], ends[1])), &DiagnosticTarget{LayerID: l.ID, GroupID: g.ID, SourceIndices: c.Sources, Points: ends, Setting: "repair"})
				}
			}
			if analysis.Repairs > 0 {
				add("warning", "explicit-repair", fmt.Sprintf("Part %q: %d explicit endpoint weld(s), largest separation %.6f mm. Each endpoint moves at most half that separation; review the rebuilt contour.", g.Name, analysis.Repairs, analysis.LargestRepair))
			}
			contours := analysis.Contours
			if firstStage {
				r.Stats.Contours += len(contours)
			}
			if l.Operation.Kerf != 0 && l.Operation.Kind != "cut" {
				add("error", "kerf-mode", "Kerf compensation is available only for cut operations.")
			}

			for _, c := range contours {
				plans = append(plans, planned{c, g, l})
			}
		}

		context = &DiagnosticTarget{LayerID: l.ID, Setting: "operation"}
		if l.Operation.Kind == "fill" {
			contours := make([]geometry.Contour, len(plans))
			for i, p := range plans {
				contours[i] = p.c
			}
			rule := l.Operation.FillRule
			var e error
			var area []geometry.Contour
			if rule != "source" {
				area, e = geometry.Union(contours, rule)
			} else {
				// Each SVG element paints independently, using its own compound
				// fill rule. Union the resolved paints, never XOR separate shapes.
				buckets := map[string][]geometry.Contour{}
				keys := []string{}
				for _, p := range plans {
					if p.c.Rule == "none" {
						continue
					}
					key := "dxf"
					if len(p.c.Sources) > 0 {
						source := doc.Paths[p.c.Sources[0]]
						if source.Compound != "" {
							key = p.g.ID + ":" + source.Compound
						}
					}
					if _, ok := buckets[key]; !ok {
						keys = append(keys, key)
					}
					buckets[key] = append(buckets[key], p.c)
				}
				paints := []geometry.Contour{}
				for _, key := range keys {
					cs := buckets[key]
					resolved, err := geometry.Union(cs, cs[0].Rule)
					if err != nil {
						e = err
						break
					}
					paints = append(paints, resolved...)
				}
				if e == nil {
					area, e = geometry.Union(paints, "nonzero")
				}
			}

			if e != nil {
				add("error", "fill", fmt.Sprintf("Layer %q: %s", l.Name, e))
			} else {
				scans, err := geometry.Hatch(area, l.Operation.Interval, l.Operation.ScanAngle, l.Operation.Overscan)
				if err != nil {
					add("error", "fill", fmt.Sprintf("Layer %q: %s", l.Name, err))
				} else {
					if l.Operation.Overscan == 0 {
						add("warning", "zero-overscan", fmt.Sprintf("Layer %q has zero overscan; acceleration/material behavior is unqualified.", l.Name))
					}
					for pass := 1; pass <= l.Operation.Passes; pass++ {
						for _, scan := range scans {
							base := Path{LayerID: l.ID, Name: l.Name, Color: l.Color, Pass: pass, Operation: l.Operation, SourceIndex: -1}
							base.Kind = "travel"
							if l.Operation.Speed != nil {
								base.TravelFeed = *l.Operation.Speed
							}
							base.Points = []artwork.Point{scan.LeadIn, scan.Start}
							if e = emit(base); e != nil {
								return Result{}, e
							}
							base.Kind = "fill"
							base.Powered = l.Operation.Power != nil && *l.Operation.Power > 0
							base.Points = []artwork.Point{scan.Start, scan.End}
							if e = emit(base); e != nil {
								return Result{}, e
							}
							base.Kind = "travel"
							if l.Operation.Speed != nil {
								base.TravelFeed = *l.Operation.Speed
							}
							base.Powered = false
							base.Points = []artwork.Point{scan.End, scan.LeadOut}
							if e = emit(base); e != nil {
								return Result{}, e
							}
						}
					}
					plans = nil
				}
			}
		}
		if l.Operation.Kerf != 0 && l.Operation.Kind == "cut" {
			contours := make([]geometry.Contour, len(plans))
			for i, p := range plans {
				contours[i] = p.c
			}
			offset, e := geometry.OffsetSide(contours, l.Operation.Kerf, l.Operation.KerfSide)
			if e != nil {
				add("error", "kerf", fmt.Sprintf("Layer %q: %s", l.Name, e))
			} else {
				for i := range plans {
					plans[i].c = offset[i]
				}
			}
		}
		// Reverse after offset so travel never changes which material is kept.
		if l.Operation.ReverseCut {
			for i := range plans {
				plans[i].c.Points = geometry.Reverse(plans[i].c.Points)
			}
		}
		// Containment order applies across all parts in this cutting stage.
		if l.Operation.Kind == "cut" {
			closed := []geometry.Contour{}
			indices := []int{}
			for i, p := range plans {
				if p.c.Closed {
					closed = append(closed, p.c)
					indices = append(indices, i)
				}
			}
			if e := geometry.ValidateSimple(closed); e != nil {
				add("error", "cut-topology", fmt.Sprintf("Layer %q: %s", l.Name, e))
			} else if e = geometry.SetDepth(closed); e != nil {
				add("error", "cut-topology", e.Error())
			} else {
				for j, i := range indices {
					plans[i].c.Depth = closed[j].Depth
				}
				sort.SliceStable(plans, func(i, j int) bool { return plans[i].c.Depth > plans[j].c.Depth })
			}
		}
		for _, p := range plans {
			source := -1
			if len(p.c.Sources) > 0 {
				source = p.c.Sources[0]
			}
			for pass := 1; pass <= l.Operation.Passes; pass++ {
				path := Path{Hole: p.c.Depth%2 == 1, Closed: p.c.Closed, Kind: "line", Powered: l.Operation.Power != nil && *l.Operation.Power > 0, LayerID: l.ID, GroupID: p.g.ID, Name: p.g.Name, Color: l.Color, SourceIndex: source, SourceIndices: p.c.Sources, Pass: pass, Operation: l.Operation, Points: p.c.Points}
				if e := emit(path); e != nil {
					return Result{}, e
				}
			}
		}
	}

	context = nil
	allCuts := []geometry.Contour{}
	cutLayers := map[string]bool{}
	for _, p := range r.Paths {
		if p.Kind == "line" && p.Operation.Kind == "cut" && p.Closed && p.Pass == 1 {
			allCuts = append(allCuts, geometry.Contour{Points: p.Points, Closed: true})
			cutLayers[p.LayerID] = true
		}
	}
	if len(cutLayers) > 1 {
		if e := geometry.ValidateSimple(allCuts); e != nil {
			add("error", "cut-clearance", "Compensated cuts across layers intersect or touch: "+e.Error())
		}
	}
	order := map[string]int{}
	for i, l := range req.Layout.Layers {
		order[l.ID] = i
	}
	checks := 0
	warned := map[string]bool{}
	auditStopped := false
	for _, cut := range r.Paths {
		if auditStopped {
			break
		}
		if cut.Kind != "line" || cut.Operation.Kind != "cut" || !cut.Closed || cut.Pass != 1 {
			continue
		}
		for _, later := range r.Paths {
			if later.Kind == "travel" || order[later.LayerID] <= order[cut.LayerID] || warned[cut.LayerID+later.LayerID] {
				continue
			}
			checks += len(cut.Points)
			if checks > 5000000 {
				add("error", "order-budget", "Cross-layer containment check exceeded its budget; simplify or separate the job.")
				auditStopped = true
				break
			}
			if geometry.Inside(later.Points[0], cut.Points) == 1 {
				warned[cut.LayerID+later.LayerID] = true
				add("warning", "layer-order", fmt.Sprintf("Cut layer %q runs before enclosed work in layer %q; consider engraving/inner work first.", cut.LayerID, later.LayerID), &DiagnosticTarget{LayerID: cut.LayerID, GroupID: cut.GroupID, Setting: "layers"})
			}
		}
	}
	if suppressed > 0 {
		r.Diagnostics = append(r.Diagnostics, Diagnostic{Level: "warning", Code: "diagnostic-limit", Message: fmt.Sprintf("%d additional warnings suppressed; split the job for a smaller review.", suppressed)})
	}
	if len(r.Paths) > 0 {
		b := r.Bounds
		head := artwork.Point{X: r.Placement.X, Y: r.Placement.Y}
		r.Frame = []artwork.Point{head, {X: b[0], Y: b[1]}, {X: b[2], Y: b[1]}, {X: b[2], Y: b[3]}, {X: b[0], Y: b[3]}, {X: b[0], Y: b[1]}, head}
		if head.X < 0 || head.Y < 0 || head.X > field.Width || head.Y > field.Height {
			add("error", "frame-head-outside", "Declared frame start/return position is outside the study bed.", &DiagnosticTarget{Points: []artwork.Point{head}, Setting: "placement"})
		}
	}
	if r.Placement.Mode == "relative" {
		add("warning", "declared-reference", "Relative placement uses the entered head position only. No physical position or reference was measured.", &DiagnosticTarget{Setting: "placement"})
	}
	if r.Stats.Traversals == 0 {
		add("error", "empty", "No included output paths to rehearse.", &DiagnosticTarget{Setting: "layers"})
	}
	if len(r.Paths) == 0 {
		r.Bounds = [4]float64{}
	}
	add("info", "time-estimate", "Time is a lower-bound estimate using configured feed and 3,000 mm/min transfers; acceleration, controller throughput and initial travel are omitted.")
	r.RehearsalAllowed = true
	for _, d := range r.Diagnostics {
		if d.Level == "error" {
			r.RehearsalAllowed = false
		}
	}
	if err := r.expand(req.Layout); err != nil {
		return Result{}, err
	}
	if r.RehearsalAllowed {
		if err := r.applyTabs(); err != nil {
			return Result{}, err
		}
	}
	r.review(req, doc)
	return r, nil
}
