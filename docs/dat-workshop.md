# LaserTool 0.19 · Miyachi offline tools

This Mac development build runs on Apple silicon and Intel. It is locally signed and has not been notarized. The examples are synthetic. Do not send test exports to a physical controller. The app does not fire the laser. Controller file transfers are a separate operation that can change remote storage.

## Choose a lens

1. Select the Miyachi DAT machine in the top bar. Open **Setup → Lens tables** or **Workshop → Lens Tables and DAT Settings**.
2. Keep the .ctb and .txt files together with the same base name. Select either file, both, or multiple pairs. The app looks for the other file beside its mate, ignoring extension case. Each pair is validated before copying it into the local library. A missing or malformed pair cancels the batch.
3. Review the lens name, focal length, aperture, calibration in bits/mm and nominal span. The grid viewer draws every fourth row and column of the stored 65 × 65 grid. Hover for raw sample values. Magnification exaggerates only the displacement from an ideal grid.
4. Choose **Apply to DAT profile**. This associates the selection with the active DAT post processor on this computer. Use **No lens** to detach it. Removing a local copy leaves the original files unchanged. Extended 3D tables are for inspection only.

For a study reference, open **Miyachi red dot → Lens & correction → Copy profile lens into study settings**, then **Apply to study** and save. This records the CTB filename, aperture, focal length and K factor. The binary table and post settings stay local. Select the profile again when moving a study between computers.

## Coordinate scale and limits

Keep **Assume 1,000 bits/mm for editing** for the supplied example and normal offline experiments. The managed library's model-space conversion differs from the scanner's field addressing. Selecting a lens alone does not change the scale.

**Experimental · lens bits/mm** changes both outline import and test export for the active DAT profile. A 10 mm span at 590 bits/mm becomes 5,900 field units. Coordinates outside −32,768 to +32,767 are rejected. There is no reliable automatic scale detection. Switch back to managed units before opening a managed reference. A non-DAT profile uses the default managed scale.

The grid is never used to pre-distort artwork, sent to a scanner or embedded as a machine configuration. Nominal span is not the usable field. Configure the workspace separately in Machine Setup after confirming the installed optics.

## Compare DAT files

Open **Setup → DAT inspector**. Open an unchanged reference as A, then **Compare with** a second DAT as B. The viewer does not replace the current study. Choose a record, filter by group or property and toggle Differences. Click either value to page through native vector triples or raw bytes. Vector operands are not always positions.

The inspector matches records by index and properties by group, slot, name and occurrence. It reports additions, removals, ordering, header and payload changes, plus the first changed byte or vector triple. Record types and signatures are shown separately. Review reports for private job content before sharing.

**Save exact copy of A** rebuilds the packed directory, retaining unknown payloads and ordering. The inspector verifies byte equality before offering this action. It accepts structurally valid F00D and experimental C0DE containers up to 10 MiB. For unfamiliar or malformed files use Controller Files → Inspect local DAT for a diagnostic report.

**File → Open DAT** imports supported F00D outlines as editable geometry. This is a lossy operation. The editor does not reproduce arbitrary transforms, text, fills, signals, automation or unknown properties. Retain the original.

## Output

The default writer creates managed-style synthetic LECVector records with a job, layer settings, identity transforms, motor properties and eight profiles. Unknown defaults are placeholders. Compact mode shares the vector header, bounds and identity transform and omits most default properties. Both modes keep the marking flags off, but those flags are not safety interlocks. Neither firmware compatibility nor equivalence to native GUI output is established.

Use a genuine reference of known size to check object order, profiles, scaling and coordinate origin. A matching read-back verifies the local codec only.

## First connection report

Open **Setup → Controller files**, enter the controller's known private IPv4 address and choose **Save first-visit report**. Choose a new local JSON filename. Leave the machine idle and keep emission and external starts inhibited. No test job, FTP login or USB stick is needed. The report starts before connection and is replaced atomically after each reply. A failed or partial report is useful. If the application closes unexpectedly, look for the last snapshot at the chosen path.

The recorder connects only to the entered address on TCP 12500. It issues up to 20 fixed read requests, beginning with version identification. It stops after an unknown version or a transport failure. It never requests exclusive control, loads jobs, changes I/O, resets errors or starts marking. No background monitoring or automatic upload is involved.

Check the JSON before sharing. It contains build and OS versions, optional notes, raw controller replies including stored job names, elapsed times, parsed I/O levels, driver and lens names, storage and historical errors. No FTP account is used. Interlock history can predate the visit. The two I/O snapshots show sampled bit levels only. They cannot determine wiring, PLC logic, transient events or physical safety. Extended bits only have meaning with the optional board fitted. The report is distinct from the separate, exclusive-control object inspection.

## ML-7320D with LEC-1

Use **Setup → Controller files → Internal flash → Check firmware & jobs** to read the application version and job names. Record all three version strings. For the 8-79-xLx-xxx family AMADA lists 2.2.30.4 (4-66397-01). The [machine manual, 4-14](https://amadaweldtech.com/wp-content/uploads/2019/03/990-561J.pdf#page=115) specifies MFG-364 and warns that updates erase local files. The [posted MFG-372 procedure](https://amadaweldtech.com/wp-content/uploads/2019/02/MFG-372A.pdf) excludes LEC-1.

**Save active job to controller USB** is separate from inspection. It currently requires application 2.2.30.4, which includes a fix for missing vectors in subsequent RemoteAPI saves. Choose the active DAT by name, insert a blank compatible USB drive into the controller and review the local confirmation. The load checkbox applies only to inspection. Command 220 saves the current in-memory job under a generated name in `\LEC\Jobs`. A directory listing confirms only the filename. Check the file contents and keep the original flash job intact. If a reply is lost, check local control and the drive before retrying. Tested on a simulated endpoint only.

**Setup → DAT inspector** also accepts WinLase 6 FEED .job files for comparison and exact copying. The three examples from 6.1.1.65 use a packed property directory with extra zero padding. Their suitability for LEC-1 execution is unknown. Keep these files offline. The unrelated TruView text JOB format is unsupported.

## Controller inspection and standalone readiness

**Check firmware & jobs** additionally requests the flash lens and driver catalogs on application 2.2.22.10 and later in the 2.2 branch, and on 6.0 and 7.0. A check mark identifies an active filename match. The catalog contains names only. Recheck before sharing a saved report because it includes these names.

**Inspect job** temporarily requests control. For application 2.2.24.12 and later within 2.2, LaserTool infers Platform 4.2, requests outline slots 0–7, and reads marking mode. Repeat count comes from command 118 only for mode 1. Cut & Clean uses the mode itself. Applications 6.0 and 7.0 use outline and fill at slot 0, with coordinates in µm. Unrecognized branches skip profile and strategy queries. Inspect the raw replies in the saved JSON for partial results. The platform mapping is inferred from the application string, pending hardware confirmation.

**Compare a saved inspection with a DAT offline** in Controller files accepts a controller inspection JSON followed by a single-object DAT with a decodable outline. It compares raw outline dimensions, center, pass settings and selected outline profile values. A question mark indicates missing data. Differences can come from coordinate conventions, transforms, rounding or different jobs. The comparison excludes fill and does not check every vector, verify a backup or predict delivered power.

### Validate a disabled reference square

Open **Setup → Controller files → Validate a disabled reference square**. Choose **Rehearse offline** to walk through one successful USB load with simulated controller replies. No address, firmware file or network is needed. The screen, JSON validation.simulated field and suggested report name identify a simulated run. The separate ARM regression below exercises the firmware reader.

**Save reference DAT** writes a new LT2D16B2.dat without overwriting an existing file. The file is the managed replay fixture with a single centered square, disabled marking flags and zero power in all eight profiles. The 20,000-unit span is a raw dimension. Physical size depends on the controller. A SHA-256 check binds local validation to the fixture in the replay suite.

**Controller workflow (tested on loopback only)**

- The operator must independently isolate emission, keep SYSTEM ENABLE off and inhibit external starts. The Remote API cannot establish those conditions. Leave existing jobs intact. Do not clear an active job to make the check proceed.
- The operator supplies the same file on the selected medium. For USB the directory is `\LEC\Jobs`. Nothing is uploaded automatically. Choose the matching storage in Controller files, then **Check firmware & jobs**. The review button appears only with application 2.2.30.4 and the reference filename listed.
- Choose **Verify local copy and review load**. A local file picker verifies the exact bytes before a separate confirmation. The controller listing establishes only a name. The remote file could differ, even on a matching readback.
- The session requires idle loading and execution, LANStream ownership, confirmed exclusive control and two checks for no active job. It makes at most one RAM load request, 205 for internal flash or 206 for USB. It never requests execution, activation of another job, motion, I/O changes or storage writes. It checks active name and index consistency, requests release and checks for LANStream ownership again. A timeout does not retry the load.
- Save the report. **Readback matched** means the expected vector type, bounds, center, marking mode and eight raw profiles agreed. **Mismatch** lists observed differences. **Inconclusive** includes errors, unexpected objects, incomplete responses and unconfirmed release. Neither outcome nor filename certifies the path, file identity, physical calibration or safety.
- After any attempted load assume the job may remain active. Verify machine state locally before resuming operation. No automatic unloading, restoration or control takeover is attempted on failure.

**Firmware evidence** — The 2.2.30.4 [ARM replay](../scripts/lec-replay/marking.py) loads the same pinned file in three isolated guest instances. The unchanged instance retained its outline with no prepared setup or motion buffer. With internal enable and outline flags set only in RAM, the zero-power instance prepared five moves. With synthetic power 12.5, power map 0 and timing 50, the 56-byte setup changed only at two 16-bit fields (offsets 46 and 52, values 12 and 200). The 92-byte motion buffer was identical. The separate [driver dispatch regression](managed-dat.md#emulated-driver-dispatch) follows the square through the emulated Windows CE FPGA driver queue. Neither test emulates optical output, physical start inputs or the Remote API server.

### After removal of a PLC

See the [AMADA ML-7300 operation manual](https://amadaweldtech.com/wp-content/uploads/2019/03/990-561J.pdf), chapter 3 section V, chapter 5 and appendix B. In WinLase, **Marker → Settings → Job Selection** maps input combinations to stored jobs. Applying this mode can immediately transfer job selection to external signals. **Job → Settings → External Start** belongs to the job. Automation objects can also wait for inputs or change user outputs. A recovered DAT cannot reconstruct the removed PLC program or demonstrate the current input assignments. Dedicated status and safety circuits have separate functions.

For standalone operation the manual describes Remote API control with flash or USB jobs as an alternative to PLC selection. It specifies WinLase for initial setup. Preserve the existing configuration and original job. Before any powered commissioning:

1. Have the integrator verify the machine enclosure, interlocks, emergency stop, external starts and I/O state after removal of the PLC. Keep external starts inhibited during inspection.
2. Identify the installed application, active driver and lens, verify field scale and orientation, and establish the actual power mapping and timing. Preserve a reference report and a copy of the original job where possible.
3. Validate a separate candidate with emission physically inhibited, including controller acceptance, loaded bounds, pass settings and intended path. A file listing alone provides no evidence of rendering or execution.
4. A powered mark still requires a validated marking job and supervised control path. LaserTool exports disabled jobs that may retain nonzero profile settings. LaserTool has no LEC run command. Never rely on file flags for safety.

## Checking a known circle

In DAT inspector open the original file, select the vector record and click the value of NativeOutlineList. For supported line paths or a circle pair, the inspector shows the raw width and height across the entire list. Enter the known design width in mm (the diameter for a circle) to estimate stored units/mm. A width of 11,800 for a 20 mm circle suggests 590 units/mm. Use the width of the whole outline if it has several strokes. The estimate ignores placement transforms and never changes the profile. Unsupported commands suppress the estimate.

Keep the filename extension intact. The tested LEC-1 loader uses different coordinate conversions for .job and .dat even with identical bytes. Exact copies retain the original extension type. The default 1,000 units/mm remains an offline model convention. Verify the actual scale independently before interpreting a physical size.

## Reading the controller configuration

In **Setup → Controller files**, choose **Check firmware & jobs**. After listing jobs LaserTool requests the active driver filename (49), lens filename (50) and KFactor (10). These read-only commands are documented in the ML-7300 series manual, Appendix D. They require no FTP credentials and LaserTool does not request host control for this check. Optional metadata failures leave the job list available. A saved job inspection report includes this earlier inventory snapshot. Recheck after a configuration change.

The documented Remote API identifies the active laser driver by name. It does not expose a getter for LsrPowerMap or LsrTiming. Command 116 describes the job profile. It cannot establish the driver's power routing or timing. If a copy of the active driver is available, choose **Check a local laser driver XML**. LaserTool reads these two fields locally and compares the filename against the inventory. A matching filename does not prove that the contents are current. Local XML values are neither applied to the controller nor included in the report.

## Experimental stroke timing

Choose **Setup → Lens tables → Stroke timing → Connected** and apply to the active DAT profile. The default remains Mark delay per segment. Connected mode preserves the line geometry, uses Pen 0 PolyDelay between successive segments and keeps MarkDelay at each stroke end. Pen 0 settings are raw values. An unset PolyDelay is serialized as zero by the managed writer. Jumps remain separate and no smoothing or curve fitting is applied. These settings affect only disabled offline exports. See [the emulator comparison](managed-dat.md#connected-stroke-replay).

## Optional stroke fitting

In **Setup → Lens tables**, choose a stroke tolerance from 0 to 0.1 mm. Zero leaves every sample intact. The tolerance applies to the sampled path before DAT coordinate rounding, independently of stroke timing. Review the amber source under the green read-back in Miyachi red dot. The comparison covers transformed outlines or the selected workshop paths, including hatch lines.

The fitter never joins strokes. It preserves endpoints, axis extrema, reversals and turns of 30° or more. Smaller features can change within tolerance. The original points are retained if the bounded search runs out of work or would collapse a closed contour. The field check uses the complete source bounds. This cannot recover detail missing from the source sampling or establish physical accuracy.

## Combined workshop fills

In Setup → Lens tables, the managed writer can separate a combined fill and outline into two native lists. Choose Workshop toolpaths in Miyachi red dot. Single-kind objects keep the outline representation. Interleaved groups or contradictory MarkFillFirst settings stop native export. Flattening remains the default. The preview includes both lists in workshop order. Open DAT offers an explicit choice to include separate fill strokes as editable lines. Avoid hatching those lines again. No native pass expansion is assumed.

## Session evidence

After Check firmware & jobs, expand Compare controller and local DAT profile. The comparison labels controller responses, the imported CTB description, export conventions and local XML separately. It flags differing CTB names, driver names, KFactors and export scales. A missing profile stays unknown. Physical orientation and size still need independent evidence. The comparison is cleared on address or storage change and on close. It never writes settings or stores XML.

## Motion studies

In Miyachi red dot, choose Time study or Coverage. Expand Simulation assumptions to change nominal mark and jump speeds, frequency, spot diameter and delays. These independent inputs never change exported DAT fields. The time model starts at the first point and traverses the decoded paths once. Jump settling occurs after each inter-stroke transfer. Connected mode uses join delay inside strokes. Other endpoints use end delay. Pitch is speed divided by pulse frequency and overlap is the fraction of a spot shared with the next nominal pulse along a straight mark.

Coverage adds translucent strokes at the chosen width (at least one pixel). Separate passes brighten overlapping regions until display saturation. It cannot resolve subpixel detail or self-overlap within one stroke. It does not model optical energy, acceleration, initial travel, physical pulse timing, thermal diffusion or material removal.

## Circle reference

In DAT inspector, select NativeOutlineList. The first page now identifies explicit 27/28 parameters or fits a single closed traversal of 12–50,000 segments. The fit requires one consistent turn with no angular step above 60° and maximum vertex deviation within 1% of the radius. A regular polygon can satisfy this test. Direction assumes Y up. The radial path error includes the straight chords between vertices. A known diameter yields a scale estimate from the diameter, independent of vertex alignment. Raw measurements ignore placement, lens correction and firmware transforms. No measurements become machine settings. Save report includes rawOutlines for both files alongside the existing hashes. An original job and independent dimensions are still required.

The red-dot panel flags raw coordinates outside the signed 16-bit range observed in the prepared command stream. World-unit files remain available for offline inspection. Field-unit export already rejects coordinates outside that range. Explicit nonpositive Pen 0 speeds now stop export to avoid undefined speed arithmetic. After fixing the fields use Rebuild preview.

## Namespaced F00D reference files

The reader recognizes a reserved eight-byte zero entry after the first LanmarkControls.LECJob property table. This is separate from the FEED padding convention. Exact copies retain the entry and any existing marking flags. The inspector displays polygon, rounded rectangle and font metadata. LECFont baseline, ascender and descender guides are excluded from editable geometry. Use Open DAT to choose outlines alone or include native fill strokes. Text becomes paths and cannot be edited as a font object.

Local comparisons with three reference files reproduced the original motion opcode sequences using connected strokes and separate combined fill lists. This checks vector geometry after centering. The source object classes, coordinate calibration and execution behaviour remain distinct questions. The original files are private and the repository tests use synthetic records.

## Reading WinLase rulers and editing profiles

In Miyachi red dot, choose **Bits × 100** to compare scanner coordinates to the WinLase ruler. A range of −50 to +50 means a width of 10,000 bits. With a matching KFactor K in bits/mm the nominal width is 10,000 / K mm. A mark speed of 150 bits/ms means 150,000 / K mm/s. A hatch interval of 75 bits means 75 / K mm. The default 1,000 is a model assumption only. Selecting a different ruler never changes output. To import using an independently identified lens, set the experimental lens scale before opening the original DAT. Existing studies are not rescaled. The red-dot preview centers artwork. DAT inspector shows the original outline span.

**Marking profiles** shows native units and mode choices. Mark multiple times stores a pass count. The two-, three- and four-pass Cut & Clean choices expose individual profile slots in pass order. WinLase Practice stand-alone circle exports confirm modes 2–4 use one cycle (`NumPasses=1`) with pass 1 in slot 0, pass 2 in slot 1 and so on. The writer also corrects the redundant count in older studies on export. Mode 1 with seven repeats stores `NumPasses=7` and retains unused profiles. In a two-pass comparison, changing the second profile changed only slot 1 for speed, power, frequency, pulse width, laser-on delay, polygon delay, wobble frequency and power reset. These checks cover file storage. Controller execution remains unverified. The profile panel assumes percent power as shown in the reference configuration. Other drivers can use watts. No example power is auto-filled. Time study uses independent assumptions.

**Fill** stores style, mark order, spacing, slopes, signed line growth and gap tolerance. On a layer already assigned Fill or Fill + line, choose Parallel lines and copy spacing, slope and order into the workshop operation. Check the stated scale before confirming. Apply to study changes the shared operation, including other posts. The copy leaves speed, power and pass counts untouched. Workshop copy leaves the remaining advanced fields as metadata. Import outlines only when regenerating hatches. Native fill export and flattened output remain disabled for marking.

### Measuring native hatches

The comparison report includes `rawHatches` for both files. The structural report puts the same measurements under `vectors.hatch`. These measurements use stored jump/mark pairs, independent of style labels. A recognized LECVector bounds header is skipped. Complex command lists are omitted.

Lengths are in raw coordinates. Travel excludes entry to the first stroke and exit from the last. Directions are rounded to 0.1°, with at most 16 direction counts shown in first-seen order. Adjacent reversals count successive strokes that differ by 180° at that precision. Neither distance includes wobble or repetitions.

For a centered 10,000-bit WinLase Practice circle with 500-bit spacing, parallel and bidirectional each stored 20 strokes. Travel between strokes fell from 153,331 to 13,395 bits when alternating direction. Crosshatch stored 20 strokes at 0° followed by 20 at 90°. These results depend on the geometry.

### Inspector coverage

**Raw only** filters to properties that still display bytes on either side. File counts include repeated property slots. A vector list counts as one recognized container even when an instruction inside it is unknown. A readable enum number does not establish its meaning. An exact copy preserves unknown values. Inspection of an external command, file reference, serial setting or control property never invokes it. Reports may contain sensitive text and file paths.

WinLase Practice used CodeType 8, 10, 11, 12 and 17 for Code 39, Code 93, Code 128, Interleaved 2 of 5 and QR Code respectively. CodeType 16 was shared by several formats. Data Matrix and PDF417 had distinctive Preferences values of 66577 and 12289 in this sample set. These are sample matches only. Codabar, POSTNET, UPC and EAN all used the same pair (16, 1). The inspector leaves these ambiguous. Barcode geometry imports as ordinary outlines with optional native fill. It has no live barcode generator or scan verification. In a local experiment each symbol contained the same five digits. Managed zero-power rebuilds with disabled marking produced 67, 336 and 745 fill strokes respectively. After allowing for translation, maximum fill coordinate differences were below 0.001 raw units. LEC-1 preparation verified 309, 982 and 2,650 moves on the rebuilt vectors. This does not test native barcode class execution.

For LECDrill, choose the point record in the inspector. The preview highlights the first site, numbers small patterns and limits display to 64 sites. The report includes raw bounds and a delay range for the whole list. Three examples used two duplicate positioning triples followed by one 22/20/2/21 group per site. The delay operand was 100, 86 or 1,300 in examples with 1, 2 or 7 pulses respectively. Settings differed between examples. No general timing conversion is assumed. The five-point 3 × 2 example reversed direction on its second row and left the last cell empty. Unknown sequences stay available for byte inspection. Point jobs remain excluded from editable line import.

### Generating a native hatch from artwork

1. Open a drawing of closed contours. When importing a DAT for regeneration, choose outlines only.
2. In Miyachi red dot, select **Fill**. Choose a style and positive spacing in bits for each included layer. Enter angles from −90° to 90°. The first angle defaults to 0° and the second crosshatch angle to 90°.
3. Choose **Native hatch + outlines** as the path source. This experimental option uses managed output with separate lists for this preview and test export only. It also processes hidden included layers. Exclude open strokes. The layers use even-odd filling, so overlap within a layer can produce holes.
4. After changing fill settings choose **Rebuild preview**. Inspect the result before saving a disabled test DAT. Apply saves layer values to the study. Reopening the dialog resets the source. Normal post processing is unchanged.

This reconstruction scans downwards from one bit below the rounded top of the rotated outline. Nonnegative shortening is a perpendicular clearance at each intersected edge. Bidirectional rows reverse the stroke sequence and direction. The generator rejects gap bridging, multiple native fill passes, variable spacing and unsupported path styles. Tight corners, coincident edges, self-intersections and multiple contours may differ from WinLase. Keep stroke fitting off for direct comparisons.

Eight offline comparisons regenerated strokes from the outline alone. Parallel, crosshatch, bidirectional and three angled circle variants produced 20, 40, 20, 38, 38 and 38 strokes. A 17°/90° rectangle at 467-bit spacing and 15-bit clearance produced 48 strokes. A rounded rectangle at −28° and 353-bit spacing produced 37 alternating strokes. The maximum difference per coordinate after serialization was 0.00744 bits or less. All eight disabled, zero-power reconstructions passed LEC-1 preparation checks for packed order and coordinates. This is sample agreement in scanner coordinates. It does not measure optical accuracy.

### Repeating the coverage audit

Run `node scripts/dat-coverage.mjs sample1.dat sample2.dat` from the repository root with local files. The JSON uses one-based input positions. It lists record classes, property counts, instruction counts and the record/group/key combinations left raw. It omits filenames and property values. Field names can still be proprietary. A container or preservation failure sets a nonzero exit status. Inspection-only input remains a valid result.

The initial local corpus comprised 18 WinLase Practice DAT files spanning seven object classes plus the job header. Inspection preserved 18 of 18 files exactly. There were 10,981 property entries, 817 distinct record/group/key combinations, 57 vector lists and 19 observed opcode numbers. All entries had a formatted value or recognized container shape. The count includes repetitions across samples, slots and objects. Editable geometry decoding succeeded on 16 files with or without native hatches. Two files containing point sequences were inspection-only.

All eleven barcode menu choices were sampled. Each symbol was independently rebuilt as disabled zero-power managed vectors and replayed through LEC-1 preparation. In addition to the three initial symbols, Codabar, Code 93, Code 128, Interleaved 2 of 5, POSTNET, UPC, EAN and PDF417 produced 232, 228, 228, 169, 310, 270, 254 and 3,864 prepared moves respectively. POSTNET was scaled and centered in Practice to fit the field. The test did not preserve the original placement or exercise a live barcode encoder.

Remaining areas include controller-generated DAT variants, unobserved vector operations, raster payloads, array and external control semantics, point timing, transforms, native dynamic text and barcode editing, and other firmware builds. The corpus is local and is not distributed with the project.
