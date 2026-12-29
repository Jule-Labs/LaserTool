# LaserTool

**Jule Labs · 0.29.0-alpha.2 · Alpha · GPL-3.0-only**

[LightBurn import](docs/lightburn-import.md) · [Raster engraving](docs/raster.md) · [Workshop review, tabs and measured relief](docs/workshop-review.md) · [Roadmap](ROADMAP.md) · [Kerf and travel](docs/kerf.md) · [Cooling and relief](docs/cooling-relief.md)

Draw a part, assign operations to layers and inspect the resulting laser paths locally. LaserTool combines an Electron desktop editor with a Go geometry and simulation engine. You can try it without a controller.

![LaserTool workspace showing the drawing ribbon, study bed and layer controls](docs/workspace.png)

## What works

- [Send an editable study to a workshop PC](docs/handoff.md) with a shared folder, pickup receipt and local plan comparison.

- Use the [MCP server](docs/mcp.md) to create and inspect offline studies, plan jobs and export to a dedicated workspace.

- Rehearse a raster followed by vector work. Seek to an active scan, inspect reverse offsets and switch between a quick overview and nominal speeds. Mixed output supports GRBL files only.
- Inspect [relief sections](docs/cooling-relief.md) against a reference plane and export a dimensioned PNG or CSV.
- Review [LightBurn vector conversion](docs/lightburn-import.md) losses and choose the artwork position. Check [font coverage](docs/drawing.md) before committing text.

- Draw [splines and text on paths](docs/curves.md), edit Bézier handles, trace bitmaps and create QR codes and barcodes.
- Import SVG and DXF artwork. Arrange parts on stock, offset outlines, repair small gaps and preview kerf compensation.
- Set speed, power, passes and other operation parameters by layer. Inspect travel and cutting order in an offline rehearsal.
- Save editable studies and export SVG, GRBL-oriented output with optional [G2/G3 arc fitting](docs/arc-export.md) and JSON plans. Experimental Miyachi DAT support covers a limited job format.

**Windows USB engraving is experimental and can fire a real laser.** Controller tools can still connect over Ethernet and transfer files. The DAT preview and read-back tests do not establish controller compatibility or safe machine behavior. Keep the synthetic examples and unverified exports off physical equipment.

## Run from source

Use Git, Node.js with npm and Go. The tested versions are in [.node-version](.node-version) and [.go-version](.go-version). Start with a Mac for the best-tested experience. Windows and Linux builds need further qualification.

```sh
git clone https://github.com/Jule-Labs/LaserTool.git
cd LaserTool
npm ci
npm run build:drawing
npm test
npm start
```

Initial setup downloads dependencies. Electron downloads its runtime on first use. The drawing bundle is generated locally and excluded from Git. Repeat the drawing build when its inputs change.

## Try a first drawing

Choose **File → New Study**, drag a rectangle and select its layer in the sidebar. Use **Edit → Transform** for precise dimensions. Expand the triangle beside the layer to see individual objects. Save a study to retain editable geometry. The [drawing guide](docs/drawing.md) covers shortcuts, tools and limitations.

## Miyachi DAT and lens tools

Use **Setup → Lens tables** to import matching CTB/TXT pairs. **Setup → DAT inspector** compares local files and preserves unknown records when saving an exact copy. Read the [offline workflow](docs/dat-workshop.md), [CTB map](docs/ctb.md), [managed record model](docs/managed-dat.md) and [vector interpretation](docs/dat-vectors.md) before using experimental data. No vendor tables are included.

For the [Miyachi roadmap and evidence](ROADMAP.md#lt-19-progress-on-main), see the five offline firmware replay groups and remaining validation steps. Miyachi red dot includes timing and coverage studies. Search Tools offers [marking batches, contour fills and spirals](docs/drawing.md#marking-batch). Relief CAM supports [rotating and interlaced scans](docs/cooling-relief.md#scan-order).

## Development

- [Build, test and contribute](CONTRIBUTING.md)
- [Reporting security issues](SECURITY.md)
- [Third-party notices](THIRD_PARTY.md)

LaserTool is free software under the [GNU General Public License, version 3 only](LICENSE). It comes without warranty.

### Windows USB GRBL

In **Workshop → USB GRBL**, choose **Camera**, select a source and click **Start camera**. The first request may show only the default device until permission is granted. Switch cameras using the list. If the device is busy, close Windows Camera and retry. Video stays on this computer with no microphone, recording or upload. Switching to Toolpath or closing the panel releases the camera. The live feed can lag and does not control the machine. Stay with the machine. Camera loss does not stop a job.

#### Calibrated snapshots (Falcon 400 × 415 mm)
1. Disconnect USB and use absolute artwork bed coordinates. Open **Camera → Calibrate & position artwork**. Save four A4 PDF tiles or a full-size SVG. Print at actual size, measure the 100 mm test lines, trim and join without gaps or overlaps. The SVG is a print master, not a laser job.
2. Align the front left of the flat target with machine X0 Y0, X to the right and Y toward the back. Mount the camera rigidly with the entire bed visible. Calibrate at the top surface height of the material.
3. Start the camera and choose **Detect markers**. The app identifies the coded squares, fits perspective and radial lens distortion and checks each marker against the others. Results are internal fit errors. A shifted sheet, incorrect print scale or height can still cause misplacement. Check against known machine positions before use.
4. Remove the target, position the workpiece at the same height and confirm the setup. **Use bed snapshot** returns to the editor. Drag artwork or select it and choose **Place centre** then click the desired location. Undo works normally. The opacity slider fades the photo. The snapshot is a temporary reference only and never enters exported files.
5. The local calibration is tied to the camera, frame size and profile. Recalibrate after moving the camera, changing zoom or changing surface height. Refresh the photo after moving stock. Verify placement independently before running a job.

### USB motion setup

Build drawing assets first, then run `npm run package:windows` for an unsigned x64 folder. Use `npm run test:usb` after building the host backend to exercise the panel with a simulated serial handler.

**Physically isolate laser power before motion tests.** Keep the hardware stop within reach and check clearance, including the first approach and return. A position report cannot establish physical clearance, actual movement or optical output. Opening a port may restart a controller.

1. Choose the Falcon GRBL profile, then open **Workshop → USB GRBL**. Select the controller port and choose Connect. Inspection runs automatically once Idle. An early inspection waits for the next override report. The app expects an idle CV50-MASTER with 400 × 415 mm travel, laser mode, millimetre reporting, M5, S0 and zero reported feed and power. Only firmware V3.0.5 build 20231129-1110 permits standalone A:S with these checks.
2. Confirm isolation and clearance for each action. Home requests the controller's own homing cycle from Idle with homing enabled. It cannot be interrupted by jog cancel or disconnect. Use the physical stop if needed. Inspect again after homing. No alarm unlock is sent.
3. Move to uses absolute machine XY. Move by adds offsets to the current position. Blank axes stay unchanged. Set origin remembers the current machine XY for this connection only. Home or disconnect clears it. Hold repeats short increments for up to five seconds per press. Releasing finishes the current increment.
4. Choose absolute bed placement, current head position or session origin. For the latter two choose the job anchor. Review selection bounds or contours for selected editable artwork, excluding guides. Both return to the start. Full planned job compiles all included layers and follows preview points, passes and transfers, ending at the last point. It requires valid operation settings. USB placement overrides offline placement for this review only.
5. Review the map, then confirm and Run. Motion uses the selected 60–3000 mm/min speed and by default stops at each target. This checks geometry rather than job timing. Routes are limited to 50,000 points and 100 m. Closing, losing focus during motion or cancelling attempts jog cancellation and disconnects. Software cancellation can fail when communication is lost.

Motion only accepts bounded moves and excludes power commands. Engraving uses a separate review and arm workflow. [Falcon-motion.svg](examples/Falcon-motion.svg) contains a 100 × 50 mm rectangle and two inner contours.

### Buffered rehearsal (0.22 alpha)

Select GRBL, assign operation settings and connect the in-memory controller in Run Lab. Build a preview and load it into Run Lab. The preview compiler supplies the same command sequence used by the experimental export. The simulator checks that sequence before starting. The progress bar shows nominal motion time, while separate counts show received acknowledgements, queued lines and executed lines. The canvas crosshair uses machine coordinates. Blue indicates travel or a paused head and amber indicates a simulated marking command.

The simulation uses 16 queue slots and a 127-byte sender window. Each tick advances up to 100 ms of motion at programmed feed, with an assumed rapid rate of 3000 mm/min. This is a simplified model without acceleration, cornering, thermal effects or physical laser output. Power is a command percentage. It does not predict actual dynamic optical power. The in-memory controller starts at 10, 10 mm on connection. Relative plans use their declared head position. A final acknowledgement alone cannot complete a run. The queue must drain and the controller must report Idle.

Run `npm run test:rehearsal` after building the host backend. Run Lab always uses a simulator.

### Buffered USB motion test (0.22 alpha 2, Windows)

This opt-in experiment targets the Falcon CV50-MASTER-Release V3.0.5 20231129-1110 with homing enabled. Keep the module power physically isolated. Confirm homing, clearance and access to the hardware stop before reviewing a route. Choose Buffered groups under Motion before review and keep the window focused.

The first machine-coordinate jog runs alone. Later groups contain up to three jogs, 120 bytes and 12 mm of planned travel. Acceptance and arrival are displayed separately. The worker checks Idle, position and zero reported power before proceeding. Pause takes effect after a group. Resume requires a new inspection and an unchanged position. An unanswered checkpoint expires after three seconds, or two minutes while paused. A fault ends the session without retry. A group already sent may still move. Use the hardware stop for emergencies.

**Hardware test on one Falcon 2** — Windows x64 alpha 2 completed the 100 × 50 mm selection bounds of Falcon-motion.svg at a requested 600 mm/min with module power isolated. The route included travel to and from the rectangle (328.2 mm total, 36 groups). The controller reported Idle at X 84.200, Y 10.000 mm during pause. After resume all six targets completed and the final report matched the starting MPos (0.025, 0.025, 0.000 mm) with Idle and FS:0,0. Camera observation confirmed movement. These coordinates come from the controller. Physical accuracy, powered operation and live fault recovery remain untested.

### Continuous USB motion test (0.22 alpha 3, Windows)

In Workshop → USB GRBL use the same isolated Falcon setup as above. Motion defaults to **Stop at targets**. Choose **Continuous test** before Review to test rolling jog delivery on selection bounds, contours or a full planned route. Feed is the single USB speed in mm/min. Power and air commands are excluded.

The worker verifies the first short jog at rest. It then asks the desktop for permission before each jog, checks machine position and keeps up to three short jogs outstanding (at most 12 mm of planned travel). Reported position must remain within 0.08 mm of the outstanding path. When segments overlap, the earliest matching segment determines progress. Short paths or slow replies can still cause stops. The final message counts commands sent after a Jog status report. This measures queue refilling, not physical speed or accuracy.

Pause stops refilling and waits for queued moves to finish. Resume rechecks the controller and position. At the end of the route the last moves may finish before a pause can take effect. Use the physical stop for emergencies. Only a verified final Idle at the expected endpoint completes the route.

**Hardware test on the same Falcon 2** — With module power isolated, Alpha 3 completed the same 328.2 mm frame at a requested 600 mm/min. LaserTool issued 101 of 104 jogs immediately following a Jog report. The controller reported Idle at X 93.875, Y 10.000 mm during pause. Resume completed all six targets and returned to MPos 0.025, 0.025, 0.000 mm with Idle and FS:0,0. This test covered a rectangular route only. Smoothness, dimensional accuracy and powered operation were not measured.

**Moonfox contour test** — Import [Moonfox.svg](examples/Moonfox.svg) as a single selection. In Properties place the lower-left corner at X 150, Y 150 mm. The 83.04 × 76.47 mm drawing contains 16 paths. With the module physically isolated, the Windows Alpha 3 test used absolute coordinates, Selection contours and Continuous test at 600 mm/min. Starting at X 0.025, Y 0.025 mm, the Falcon completed 851 targets over 1,550.2 mm, including the return to start. Of 1,115 jogs, 1,063 followed a Jog report. Final status was Idle with FS:0,0. This was an unpowered motion test only.

### Windows USB engraving (0.24 alpha 1)

**Experimental. Hardware engraving and physical shutdown have not been verified.** This mode can fire the laser. It targets the inspected CV50 3.0.5 build only. A matching version does not prove laser state. Use an appropriate enclosure, eye protection, extraction and fire precautions. Keep the hardware stop within reach and stay at the machine. LaserTool has no monitored enclosure interlock, no optical sensor and no way to confirm a physical home or material suitability.

1. Choose GRBL, open a study and check absolute bed placement. Use one-pass scoring on visible included layers with identical whole-number settings. Trial limits are 1–10% power, 2400–6000 mm/min and air assist off. These limits are implementation bounds, not suggested material settings.
2. Open Workshop → USB GRBL. Motion only is the default. Choose Engrave and use Preview offline to inspect the route from an assumed XY zero. The machine-coordinate route returns to the starting XY. Estimated time excludes acceleration, communications and group stops.
3. Before any powered work, qualify the exact route with module power physically isolated. A powered-mode trial with the module physically isolated still sends real M4 commands. Ensure the machine is homed, the path is clear and the origin is correct. Opening a port may restart a controller. Never connect or disconnect module wiring under power.
4. Connect, wait for automatic inspection and choose Review job. A blocked review keeps the port open and explains the failed check. Live review uses the actual starting position. A fresh accessory report, default overrides, M5 S0, M9, laser mode, a 0–1000 power scale, hard limits, homing enabled and the 400 × 415 mm profile are required. On CV50-MASTER V3.0.5 build 20231129-1110 only, the status formatter always emits S when reporting accessories. LaserTool accepts a single A:S with default overrides and a verified engraving profile. It still checks reported power and rechecks M5, S0 and M9 before execution. The firmware identity comes from the controller. A:S gives no evidence of actual optical output.
5. The native Arm laser confirmation defaults to Cancel. Start engraving is separate. The worker rechecks the controller before beginning. The review expires after 60 seconds. Switching windows before Start disarms the job. Once started, engraving continues across window switches. Stay with the machine and use Pause or Abort explicitly. Resume requires focus. Closing the USB panel, locking Windows or suspending requests a stop. A dialog cannot verify that an operator is physically at the machine. Do not start over remote desktop.

The worker generates absolute G53 moves using dynamic M4 for marked segments only. It accepts no free-form G-code. [Continuous contours](docs/falcon-contours.md) is the default. It buffers up to 12 moves and approximately 10 mm, with position checks before refilling. Verified groups retains the earlier stop after each group. Both methods verify Idle, reported zero power and the endpoint at each stroke boundary. Pause drains queued moves. Resume rechecks position and configuration. The final progress update follows an output-off inspection. FS and S are controller reports, not measured optical output. Nominal speed can vary, especially on short segments.

Abort attempts a GRBL soft reset during active motion, disconnects and never automatically retries. Loss of communication can prevent this reset and queued motion may still execute. Use the physical stop for emergencies. Check output and re-home after interruption. Consult the [GRBL real-time command reference](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Commands) and [laser mode documentation](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode).

### Cooling and relief CAM

[Layers & repeats and Relief CAM](docs/cooling-relief.md) cover whole-layer runs, whole-program runs, timed cooling, beam-off air sweeps and editable depth-map slices. Scheduled jobs are supported by the GRBL file post and offline simulation. Direct USB engraving and DAT reject repeat schedules.

### Offline release checks

After installing dependencies and building the drawing library, run `node scripts/verify-offline.mjs` from the repository root in a desktop session. This builds the host backend and runs the Go and JavaScript suites plus isolated Electron workflows, including simulated USB and camera tests. Inspect `build/offline-evidence.json` for the checkout revision, dirty flag, backend and drawing hashes, platform and individual outcomes. A missing revision or a dirty tree cannot identify a reproducible commit. This command checks the source checkout. Packaged apps and real hardware need separate testing.
