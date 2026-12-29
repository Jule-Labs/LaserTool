# Cooling and relief CAM

## Layers & repeats

Start on the Layers tab. Choose **Layers & repeats…**. Each count includes the first execution.

* **Passes** keeps the previous behaviour. Line operations repeat each contour before moving on. Fill passes repeat the fill.
* **Runs** finishes the entire layer, including all passes and any combined outline stage, before starting it again.
* **Cool (s)** inserts a beam-off wait between layer runs. **Cool air** requests air during that wait independently of the cutting air setting.
* **Sweep mm/min** optionally retraces the complete layer backwards with output off and air requested, including the links between contours. This returns to the start of the layer. The stationary wait follows the sweep. Leave the field blank for a stationary wait alone or use zero seconds for just the sweep.
* **Whole program** repeats all included layers in order with their own runs and cooling. The program wait happens after the last included layer and before the next program run. No delay or sweep follows the final run. Hidden layers still run if Output is enabled.

For example, set Passes to 1, layer Runs to 3 and Cool to 10 seconds. With two whole-program runs separated by 5 seconds, this produces six layer executions and 45 seconds of waiting, plus any sweep time. Setting both Passes and Runs to 3 would multiply them to nine passes per program.

Use Preview to inspect the sequence before exporting. Cyan dashed motion denotes a sweep. The estimate includes nominal sweep and wait time. The GRBL post requests M5 S0 before cooling, M8 for air and M9 for air off. G4 P uses seconds, split into chunks of up to 60 seconds. Air control is binary. Flow and physical pump mapping require separate verification. These delays are open loop with no temperature measurement.

Repeat settings require study format 9 so older releases reject the file instead of silently omitting cooling. Limits are 100 runs per level, 3600 seconds per wait, 20000 traversals and 500000 planned points. Use the GRBL post, JSON plan or virtual Run lab. Experimental direct USB engraving and Miyachi DAT reject scheduled repeats. The existing USB trial limits and machine checks are unchanged.

## Relief CAM

Choose **Relief CAM…** in Layers. Use **Try a dome** or choose a grayscale PNG or JPEG containing depth data. Ordinary photograph brightness represents lighting as well as geometry.

1. Choose width, maximum sample spacing and up to 48 slices. The grid preserves image aspect ratio. Dark pixels receive more passes by default. Invert for the opposite convention. Transparent areas receive no exposure.
2. Scrub from the shaded preview to individual masks. A pixel with removal count 5 appears in the first five masks. The scan direction alternates by row. Alternating X and Y across slices is optional.
3. Enter shared speed and power or leave them blank. Add the slices as editable score layers. All new layers start with Output off. Move the selected stack together, check placement, exclude any unrelated artwork and assign settings before enabling output.
4. Save the study to retain the generated paths. Keep the original depth image separately for resampling.

This is 2.5D threshold slicing. It does not control Z, compensate for focus shift or predict depth in millimetres. Measure removal on the actual material before assigning physical depths. The 10000-item study budget includes existing artwork and disconnected scan spans. For complex maps reduce the slice count, crop the source or increase spacing.

## STL surfaces and calibration

Choose a single ASCII or binary STL up to 16 MB and 200,000 triangles, such as [Spiral rotor](../examples/Spiral-rotor.stl). Orient the intended face toward +Z in CAD. Set the physical width explicitly. The importer takes the highest intersection at each XY sample centre. It normalizes the visible height range to the slice count. By default the lowest visible points receive the most passes. Choose **Remove high areas** to invert this relationship. Empty areas receive no passes. Undercuts and features finer than the sampling grid may disappear.

Drag **3D surface** or use arrow keys to inspect the quantized result. Double-click to reset the camera. The preview exaggerates height and uses at most 100 samples per axis for display. Camera rotation leaves the toolpath unchanged. **Slice viewer** shows the planned masks at full sampling resolution.

**Calibration steps** generates a 3:1 rectangular sample. With one layer pass, no repeats, and every slice enabled, the left band receives one exposure and the right band receives as many exposures as there are slices. Measure each band relative to an untouched reference. This tool does not assume linear removal or automatically apply a depth correction. The study retains the generated scan paths. Reopen the original STL to reslice.

## Developer verification

Run `npm test` and `node scripts/cam-smoke.mjs`. The latter runs the desktop in a separate test profile and checks saved repeats, GRBL dwell output, relief compilation and reopening the study.

### Inspect a section

In **Relief CAM → Inspect cross-section**, select the direction and move the section slider. Click the plot or use the lower slider with the arrow keys to inspect an individual cell. The origin is at the bottom left. The reference is a positive distance below the top, in passes or in µm for a measured recipe. Positive up reverses signed values and differences. These controls leave the toolpaths unchanged.

Save the PNG for a dimensioned workshop sheet or CSV for numerical comparisons. Each CSV row includes local X and Y in mm, target, plan, signed plan minus target, a multiple-surface flag, reference depth and sign. Blank depth fields indicate a missing sample. To recover depth below the top, multiply the signed value by down_sign and add the reference.

Pink ticks flag STL cells where a vertical ray found at least three distinct heights. A solid slab normally has two. This sampling can miss narrow features, overhangs or open surfaces, and overlapping bodies can also trigger it. Inspect the original geometry. A measured mean is a planning estimate. Check an independent coupon before using it as a process prediction.

### Scan order

Relief CAM can rotate scans through 0°, 45°, 90° and 135° in successive depth slices. Diagonal sweeps are clipped at each mask boundary, including holes. Interlacing visits even scan lines first and odd scan lines second. Both options change the exposure sequence and may change total travel. The existing coupon format cannot represent these choices, so measured mapping and coupon saving require the original X-only or alternating XY order. Review paths in Preview and check the intended layer order. No depth is inferred from a scan angle.
