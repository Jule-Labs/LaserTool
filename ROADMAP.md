# LaserTool roadmap

**Decision for Jule Labs** · 0.29.0-alpha.2 · [Workshop guide](docs/workshop-review.md)

Make it possible to open a real workshop job, see exactly what each machine will do, run the supported parts, and bring measurements back into the next job. Start with the Falcon 2 and keep the Miyachi work moving as evidence arrives.

The biggest gap is between **what we can plan and what we can run**. LaserTool can already plan six cutting runs, route four air sweeps and schedule five waits. Its experimental USB sender cannot execute that job. Resolve this before adding another controller family.

## 1. Recover the release history we can prove

At review time the [public repository](https://github.com/Jule-Labs/LaserTool) had two commits. The initial 0.18.0 source distribution was followed by [0.19.0 at af870e7](https://github.com/Jule-Labs/LaserTool/commit/af870e7ebc92a4097f64ee5199a30748e39a30f7). Local HEAD and remote main matched. No remote tags were advertised. The public checkout's package metadata said 0.26.0-alpha.1. Before this document, 32 files differed from HEAD and 46 were untracked. The separate development directory had no Git checkout.

- [x] **LT-01 · Preserve the baseline.** Review tracked changes and new files for local machine details, credentials, vendor assets and licensing. Build from a clean copy including the generated drawing library. Commit the reviewed 0.26 source and this plan. Keep a single honest catch-up commit unless an earlier snapshot is independently reproducible. Record earlier milestones in a changelog.
- [ ] **LT-02 · Make every build traceable.** Packaged builds record Git revision and dirty status in About and run evidence when built from a checkout. One reviewed commit per working increment. Run CI on each branch and push reviewed milestones. Tag only builds reproduced from a clean commit. Publish checksums, test evidence, known limitations and the tested hardware matrix. Do not tag earlier binaries retroactively.
- [ ] **LT-03 · Prove recovery.** The offline verification script records source and binary hashes, platform and workflow results. On a clean Mac and Windows runner, build the drawing bundle, run Go and JS tests, run virtual USB, camera and CAM smoke tests, open an older study and save/reopen version 9 and 10 studies. Verify the app against the recorded commit. Retain the current and previous qualified builds locally.

### Source milestones

- 0.20–0.22 introduced experimental Windows GRBL inspection, jogging and continuous unpowered motion.
- 0.23–0.25 added supervised engraving workflows, camera tools and buffered contour work.
- 0.26 added [cooling and relief](docs/cooling-relief.md) and [kerf direction](docs/kerf.md).
- 0.27 added [workshop review, measurement, tabs and workpiece registration](docs/workshop-review.md).
- 0.28 alpha 1 adds [raster jobs and scan calibration](docs/raster.md), [LightBurn vector import](docs/lightburn-import.md) and named process variants.
- 0.28 alpha 3 adds combined playback with nominal rates, signed relief inspection, LightBurn conversion review and text coverage checks.

## 2. Competitive review

Comparison baseline: the local 0.26 alpha, LightBurn's 2.2 documentation and PiLight's v1.3.0 release and source. These are capability claims and code observations, not a head-to-head hardware test. A feature in a driver or guide does not establish support for every controller. “Unverified” means this review did not establish it.

| Workflow | LightBurn | PiLight | LaserTool and decision |
| --- | --- | --- | --- |
| First connection | [Device types by controller, transport and license](https://docs.lightburnsoftware.com/latest/Reference/DeviceTypes/) | [USB/network discovery, model profiles and verification reports](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md) | [Windows USB gate](desktop/usb.cjs), one narrow Falcon profile. Guide users through detection and explain unavailable actions. |
| Existing work | [Artwork import](https://docs.lightburnsoftware.com/latest/GetStarted/CreatingAndImportingArtwork/) and native projects | [LightBurn projects, devices and materials](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md), editable text in [1.3](https://github.com/stevemakeseverything/PiLight/releases/tag/v1.3.0) | SVG, DXF and native studies. Prioritize a read-only LBRN2 importer with a conversion report. |
| Vector editing | [Center line trace and multiple pages](https://docs.lightburnsoftware.com/latest/NewFeatures/) | [Centerline engine](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/crates/core/src/centerline.rs), reusable art, box generation, design tabs | [Drawing tools](docs/drawing.md) already cover Béziers, booleans, counters, QR and barcodes. Add editable curve export and centerline tracing before more primitives. |
| Photographs | [Image modes, grayscale and dithering](https://docs.lightburnsoftware.com/latest/Reference/CutSettingsEditor/ImageMode/) and [scan correction](https://docs.lightburnsoftware.com/latest/Guides/ScanningOffsetAdjustment/) | [Dither algorithms](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/crates/core/src/dither.rs) and [raster planner](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/crates/core/src/plan.rs) | Bitmap tracing and depth slicing are different operations from photo engraving. Build a raster planner with scan calibration. |
| Part retention and ordering | [Tabs](https://docs.lightburnsoftware.com/latest/Reference/AddTabs/), [leads](https://docs.lightburnsoftware.com/latest/Reference/CutSettingsEditor/LineMode/), [start points, routing and overlapping lines](https://docs.lightburnsoftware.com/latest/Reference/OptimizationSettings/) | [Lead-in, overcut and corner-aware timing](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md), [arc fitting](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/crates/core/src/arcs.rs) | Kerf, inside-first ordering within cut stages and duplicate warnings exist. Add explicit release order, tabs and a route comparison. Benchmark arcs separately. |
| Material use | [True Nest uses contours and requires Pro](https://docs.lightburnsoftware.com/latest/NewFeatures/) | [Outline packing reserves holes](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/crates/core/src/nest.rs) | [Convex envelopes, irregular stock and quarter-turns](desktop/ui/nesting.mjs). Measure wasted area on concave parts before adding rotation search and contour packing. |
| Camera and repeat placement | [Print and Cut](https://docs.lightburnsoftware.com/latest/Reference/PrintAndCut/) plus [head-camera registration in Labs](https://docs.lightburnsoftware.com/latest/NewFeatures/) | [Camera alignment and print-and-cut, model-dependent](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md) | [Bed mapping](desktop/ui/bed-calibration.mjs) and snapshot placement exist. Register the actual workpiece after it moves and report local error. |
| Repetition and cooling | [Sub-layers](https://docs.lightburnsoftware.com/latest/Reference/CutSettingsEditor/SubLayers/) and operation passes | [Sub-layers and periodic relief cleanup](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md) | [Nested runs, optional reversed air sweep and timed dwell](docs/cooling-relief.md) in GRBL export and simulation. Exact equivalent combined workflow unverified in either competitor. Promote only after execution tests. |
| Tests and repeatability | [Material](https://docs.lightburnsoftware.com/latest/Reference/MaterialTest/) and [interval tests](https://docs.lightburnsoftware.com/latest/Reference/IntervalTest/) | [Machine-specific test presets and result photos](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md) | [Grids and slot tests](desktop/ui/material-tests.mjs), material records and calibration staircase. Link actual measurements to a machine, material lot, settings and revision. |
| Relief | [Multiple mesh formats, orientation and depth map creation](https://docs.lightburnsoftware.com/latest/Reference/Import3DModelCreateDepthMap/) and [cleanup passes](https://docs.lightburnsoftware.com/latest/Guides/3DSlicedImage/) | [Galvo image slicing, periodic cleanup and virtual buildup](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md) | [STL top projection](desktop/ui/surface.mjs), depth maps, editable masks and stepped samples. Turn measured pass counts into qualified depth estimates. |
| Motion and rehearsal | [Rotary](https://docs.lightburnsoftware.com/latest/Reference/RotaryMode/), multiple controller families | [Virtual machine with rotary visualization, concurrent workspaces and driver test tools](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md) | Run lab, fault simulation and [bounded contour sender](docs/falcon-contours.md). Record actual versus planned timing and qualify one complete route first. |
| Legacy galvo | [Device families](https://docs.lightburnsoftware.com/latest/Reference/DeviceTypes/) include EZCAD and BSL | [JCZ and BSL drivers and field calibration](https://github.com/stevemakeseverything/PiLight/blob/v1.3.0/README.md) | [Miyachi DAT](docs/dat-workshop.md) and [CTB/TXT inspection](docs/ctb.md) are unusual assets. Generic galvo support does not establish compatibility with the ML-7320D. |
| Extensibility | [2.2 release notes cover REST changes](https://docs.lightburnsoftware.com/latest/NewFeatures/) | [Plugins, assistant integration and explicit operator control](https://github.com/stevemakeseverything/PiLight/releases/tag/v1.3.0) | Start with a stable offline plan schema and read-only inspection tools. Postpone plugin hosting and AI job preparation. |

## 3. Delivery order

Version numbers are proposals, not release dates. Each milestone should be independently useful. Hardware work can wait for an operator without blocking offline work.

### Drawing and CAM work alongside 0.27

- [x] **LT-24 · Side and travel.** [Per-layer kerf](docs/kerf.md) supports automatic nesting, its inverse, punch and die. Reversing travel preserves compensation. A 30 mm square with 0.20 mm kerf produced 30.200 and 29.800 mm beam spans in Mac preview and exported GRBL. Physical validation remains open.
- [x] **LT-25 · [Editable splines](docs/curves.md).** Click through multiple points, preview the next span, close or finish, then adjust Bézier handles independently or as a smooth pair. Reopen the study and confirm the anchors, handles and generated geometry survive.
- [ ] **LT-26 · Typography.** Alpha 3 adds Text on path beside Text, direct creation from a guide and tests for moving and editing curved lettering. 0.28 alpha 3 adds straightening, explicit font alternatives and character coverage for the selected data row. An optional live guide link remains open. Test changed guides, mirrored text, overflow and reopening on another OS.
- [ ] **LT-27 · Cut preparation.** Automatic holding tabs landed in alpha 1. Preview shows potential release order and supports manual tab patterns. Add lead placement, pierce and overcut with clearance checks against neighbouring parts. Compare compensated output, transfer moves and retained bridges before posting.

### CamCraft collaboration

Keep the sender, controller interrogation and live camera in LaserTool. CamCraft already has a laser profile, kerf, leads, tabs, piercing and a GRBL post. Use shared design notes and independently authored tests to compare behaviour. Keep implementations native to each project and respect CamCraft's clean-room process. No CamCraft changes are implied by this plan.

| Priority | Workflow | First comparison |
| --- | --- | --- |
| 1 | Multi-pass profiles and cooling | Two nested profiles, three runs and two beam-off waits. Compare cut order, time and power transitions. Represent beam-off feed explicitly before supporting air sweeps. |
| 2 | Hatch engraving and outlines | A ring and island at two scan angles. Compare holes, overscan, scan spacing and outline order. |
| 3 | Thermal sequencing | Compare contour order and local revisit times on repeated thin-sheet parts. Keep inside-first and tab constraints. |
| 4 | Material measurements and graphite relief | Compare measured pass-depth bands on a stepped coupon before using the rotor. Keep units, orientation and calibration range explicit. |

### 0.27 · Know what can run

- [x] **LT-04 · Capability report.** Show the selected machine, transport, firmware, bed and origin in one place. Give each operation a status for preview, export and live execution. A blocked job links to its exact failing layer and the supported alternative. No silent omissions.
- [ ] **LT-05 · Single plan for review and execution.** Alpha 1 compares linear exports with Run Lab offline, including waits and tab gaps. Keep stable IDs for moves, cooling, air changes, passes and run boundaries. Compare exported and simulated motion including power state, coordinate mode and timing. Reject unsupported operations before arming.
- [x] **LT-06 · Motion evidence.** Save a redacted diagnostic bundle with build, profile, plan hash, measured duration, pauses, Idle samples, queue high-water mark and final state. Make the current flow diagnostics available after disconnect. Keep photos and source artwork opt-in.
- [ ] **LT-07 · Mac connection diagnosis.** Alpha 1 compares passive USB registry and serial inventories and reports visible open handles. A direct controller inspection is still separate. Test direct and hub configurations. Do not promise a software fix for a device the OS cannot enumerate.

**Exit test** — Open Moonfox, the rotor and the cooling study on both platforms. Predict each supported output accurately without connecting. Replay delayed and missing acknowledgements, stale position, alarm and disconnect. No automatic replay after ambiguous delivery. Compare Moonfox on the actual Falcon only in a separate attended session. Preserve before/after photos and inspect dot spacing, elapsed time and dimensions. Zero planned stops alone is insufficient evidence.

### 0.28 · Make cooling useful at the machine

- [ ] **LT-08 · Scheduled execution.** Start with beam-off waits between otherwise eligible score runs. Test pause during a wait, cancellation before the next run and revalidation after interruption. Extend to air commands and sweeps only on individually qualified profiles. Keep unsupported combinations export-only.
- [ ] **LT-09 · Sheet cutting.** Alpha 1 retains automatic tabs on every pass of compensated outer profiles. 0.28 alpha 2 adds click placement and manual tab percentages on compensated loops. Add explicit release order, start-point selection and leads. Alpha 2 highlights potential releases with subsequent work on or inside a closed cut. Compare inner-first, short-travel and spatially separated ordering. Never delete repeated exposure without explicit review.
- [x] **LT-10 · Revisit map.** Color paths by elapsed time since the last nearby exposure. Let users compare two plans by shortest revisit time, transfers and total duration. Label this a timing model. It cannot infer metal temperature or whether a particular laser can cut a given sheet.

**Exit test** — The 30 mm square fixture uses three layer runs, two program runs, ten seconds between layer runs and five seconds between program runs. Expect six work cycles, four sweeps, five waits and no trailing cooldown. At the fixture's virtual sweep feed the four sweeps take 48 seconds in addition to 45 seconds waiting. Verify zero requested power through all cooling motion and compare every boundary in the plan, file and virtual trace. Require separate machine evidence before enabling a new live operation.

### 0.29 · Bring existing projects across

- [ ] **LT-11 · LBRN2 importer.** 0.28 alpha 1 reads a vector subset, reviewed against synthetic fixtures and a public project. Alpha 3 exercises twelve analytical synthetic fixtures, reports source output and gates partial conversions. Expand with a user-owned fixture set containing asymmetric geometry, transforms, units, layer colors, disabled layers, text, holes and sub-layers. Import as a new study. Preserve the source. Flag substituted fonts, dropped settings and unsupported constructs. Never import connection secrets or activate output automatically.
- [ ] **LT-12 · Project fidelity.** 0.28 alpha 1 preserves editable paths, rectangles and ellipses and reports source and relocated bounds. Named process variants now travel with v12 studies. Alpha 3 can keep original XY or center artwork on the bed. Geometry variants remain separate studies. Follow with legacy LBRN and material libraries if the fixtures show demand.

**Exit test** — Ten reference projects with an explicit supported subset. Compare layer order, dimensions, origins and output flags. Require maximum deviation of 0.05 mm on supported reference geometry. Unsupported operations must be visible and blocked. Score partial imports separately from successful ones.

### 0.30 · Photographs and accurate registration

- [ ] **LT-13 · Image engraving.** 0.28 alpha 1 adds a standalone editable raster job and GRBL file export. A separate raster interpreter checks the emitted coordinates and per-cell power. Alpha 2 embeds one editable image per study and emits image-first mixed GRBL files. Alpha 3 integrates scan playback, row selection and estimated transfers into mixed preview. Multi-image composition remains open. Introduce a non-destructive image object with crop, rotation, tonal controls, physical size, line interval, threshold, grayscale and two error-diffusion modes. Preview the actual raster and account for overscan at bed edges.
- [ ] **LT-14 · Scan calibration.** 0.28 alpha 1 exports paired uncorrected bands and stores signed reverse shifts per profile and exact speed. Physical validation remains open. Add a bidirectional offset test at multiple speeds and compare forward-only and alternating scans. Store corrections per machine and speed. Keep raster delivery separate from the current short vector trial.
- [ ] **LT-15 · Workpiece registration.** Alpha 2 supports manual and snapshot picking, a two-mark fit, a separate check and reusable drawing marks. Validate with physical fixtures and add automatic recognition. Use two or more identified marks, reserve independent check points and show residuals in millimetres. Reject mirrored, ambiguous and stale captures. Provide a manual fallback and a way to save a fixture.

**Exit test** — Check ramp, checkerboard, transparency and edge-of-bed fixtures against deterministic raster output. Compare placement at the center and corners on different days. Report the worst independent error and block work outside the user's tolerance.

### 0.31 · Calibrated relief for graphite

- [x] **LT-16 · Measured depth library.** Record band depths, repeated measurements, material lot, optics, focus reference, scan recipe and machine identity. Plot depth versus passes. Flag non-monotonic or noisy samples. Never extrapolate beyond measured depths.
- [ ] **LT-17 · Depth-driven CAM.** Alpha 1 maps requested depths to measured pass counts for STL and images and reports maximum quantization error and observed reading spread. Independent coupon validation remains open. Keep mesh orientation, source identity and slicing settings editable. Add periodic cleanup masks, separate from beam-off cooling.
- [ ] **LT-18 · Electrode inspection.** Alpha 1 compares target and planned X/Y sections at the stock surface. 0.28 alpha 3 adds adjustable reference planes, signed depth and height, sample probing, CSV, dimensioned PNG sheets and stacked STL warnings. A complementary electrode overlay remains open. Alpha 2 imports numeric 16-bit grayscale PNG maps. Show where a top projection loses geometry. Investigate STEP through a tessellation adapter after STL validation.

**Exit test** — Use the [rotor](examples/Spiral-rotor.stl) for geometry regression. Reserve an independent coupon for validation. Compare requested and measured depths against a declared tolerance. Only describe a recipe as calibrated within the measured range and matching setup. No automatic focus or Z claims.

### Parallel investigations and later releases

| Work | Start when | Deliverable |
| --- | --- | --- |
| **LT-19 · Miyachi ML-7320D** | A known-good controller job or diagnostic report is available | Preserve its hash and provenance, decode the circle, compare dimensions, center, lens scale and settings. Obtain a second independent job before generalizing. Keep controller acceptance separate from parser round trips. |
| **LT-20 · Contour nesting** | A benchmark sheet of concave parts is available | Report stock utilization, clearance and solve time against the existing solver. Keep nesting into holes opt-in with release-order checks. |
| **LT-21 · Rotary and additional controllers** | A specific machine, operator and fixtures are available | One tested adapter and a virtual equivalent, with documented supported operations and recovery. No compatibility claim by product family alone. |
| **LT-22 · Curve efficiency** | [Alpha 4 file export](docs/arc-export.md) verified offline | Moonfox went from 834 G1 moves to 100 lines and 70 arcs. Verify controller acceptance, motion and finish before considering live arc streaming. |
| **LT-23 · Usability** | Alongside each milestone | Alpha 2 surfaces active-layer editing, explains blocked playback and invalidates previews on placement input. Keep advanced tools in contextual panels. Add keyboard navigation, unit-aware inputs, recovery and actionable errors. Test a small screen and an empty study. |

### LT-28 · [Model Context Protocol](docs/mcp.md)

- [x] Read project, machine field, layer settings, geometry and plan diagnostics. Use revision checks and bounded results.
- [x] Headless stdio session with editable vector drawing, typography, transforms, shelf packing, operations, tabs, kerf, cooling, offline planning, linear audit and non-overwriting study and job exports.
- [x] Opt-in desktop session with separate read and edit access, visible feedback, conflict checks and ordinary Undo.
- [x] Reposition embedded images and compare named vector recipes without changing the open job.
- [ ] Expand CAM coverage with contour nesting and new image import. Evaluate user-selected calibration snapshots separately. Keep camera access, controller commands and live execution outside this interface.

### LT-29 · [Workshop handoff](docs/handoff.md)

- [x] Publish editable snapshots to a shared folder. Verify file integrity, compare profiles and local plans, disable output on mismatch and support optional pickup receipts.
- [ ] Qualify a Mac-to-Windows SMB transfer on separate hosts including offline shares and reconnects. Keep local job review and execution separate from delivery.

## 4. How to decide what ships

Track progress by completed workflows, not the number of supported models. For each profile record **planned**, **exported**, **simulated**, **motion-tested** and **process-tested** independently. Record version and evidence at every step. Keep hardware test reports separate from CI. A contributor should be able to reproduce every offline failure without a laser.

The first three technical issues after baseline recovery are LT-04, LT-05 and LT-06. A contributor without hardware can begin LT-11's fixture reader or LT-16's measurement format in parallel. Defer a general plugin marketplace, simultaneous powered jobs and broad device discovery until the core workflow can explain every supported operation and failure.

## LT-19 · ML-7320D implementation track

These work items can proceed offline alongside the reference-job work above. Keep the sender separate from reusable CAM code. Preserve disabled DAT output and distinguish simulated command preparation from measured machine behaviour.

| Order | Work | Acceptance evidence |
| --- | --- | --- |
| 19.1 | Expand paired compact and managed regression replays | Compare jump defaults, stroke boundaries, coordinate conversions, profiles and negative controls across writers on pinned firmware. |
| 19.2 | Curve processing | Bound simplification error, preserve corners, closures and jumps, preview the exact result. Investigate adaptive source sampling and corner timing separately. |
| 19.3 | Fills, pens and passes | Compare native and flattened hatch paths, check pen selection and pass order. Explore parallel, alternating, crossed, rotating, contour, spiral, island and interlaced fills with edge offsets. |
| 19.4 | Machine evidence | Show origin and confidence for firmware, active files, optical calibration, timing, power routing, orientation and scale. Never substitute assumed settings for measurements. |
| 19.5 | Galvo simulation | Show jumps, marks, join delays, pulse spacing, overlap, relative exposure and a time breakdown with explicit assumptions. |
| 19.6 | Industrial batches | Variable text, serials, dates, CSV, QR and Data Matrix, registered fixture arrays and PLC-friendly manifests. Check duplicates and field limits. |
| 19.7 | Relief | Slice depth maps into ordered passes, vary hatch angle and evaluate exposure. Require measured removal data for depth predictions. |
| 19.8 | Independent validation | Preserve original circle and second job, compare geometry, scale, orientation and driver evidence. Physical validation requires an attended separate review. |

[Reference validation](docs/dat-workshop.md#validate-a-disabled-reference-square) now covers a pinned disabled square, simulated Remote API load and readback, and three guest-only firmware preparation cases. LT-19.8 still needs independent controller evidence and physical measurements.

Open firmware questions include circular interpolation, transforms, correction order, delay support, ignored properties and configuration backup. Record evidence and firmware version for each conclusion.

### LT-19 progress on main

| Item | Delivered offline | Still open |
| --- | --- | --- |
| 19.1 | [Six replay groups](docs/managed-dat.md#full-offline-regression) covering 116 synthetic cases on 2.2.30.4. Omitted Pen 0 jump thresholds agree across writers. | Independent loader builds and controller-created jobs. |
| 19.2 | [Tolerance fitting and source overlay](docs/dat-workshop.md#optional-stroke-fitting), retained sharp corners and independent stroke timing. | Adaptive sampling at source for general curves, corner-specific delay evidence and native arc behaviour. |
| 19.3 | [Native combined fills](docs/dat-workshop.md#combined-workshop-fills) match flattened commands in both orders. Generated parallel, alternating and crossed hatches, jump thresholds, wobble tables and per-pass setup now have emulator checks. | Native pen switching did not change prepared motion in 32 controls. Repeat mode and Cut & Clean expand the prepared motion. Verify physical execution separately. Island scheduling remains open. |
| 19.4 | [Session comparison](docs/dat-workshop.md#session-evidence) labels controller responses, lens metadata, XML and assumptions. | Persistent measured calibration, driver provenance and machine orientation. |
| 19.5 | [Time and coverage views](docs/dat-workshop.md#motion-studies) use explicit independent assumptions. | Calibrated exposure, scanner dynamics and optical measurements. |
| 19.6 | [Batch artwork and fixture JSON](docs/drawing.md#marking-batch) support serials, fixed dates, CSV, text, QR, Code 128 and Data Matrix. | Fixture registration, native barcode serialization, independent scan verification and PLC integration. |
| 19.7 | [Rotating and interlaced relief](docs/cooling-relief.md#scan-order) clips passes to masks. Existing measured recipes remain limited to their original patterns. | New calibration data and recipe support for additional scan orders. |
| 19.8 | [Circle measurements](docs/dat-workshop.md#circle-reference) and paired reports include raw fit data. | Original circle, known dimensions, second independent job and attended physical validation. |

No controller hardware was used for these results. The firmware suite checks command preparation and the desktop exports keep marking disabled.
