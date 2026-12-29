# Workshop review in 0.27 alpha 1

## Check output before connecting

Build a preview and expand **Output checks**. Select a row to inspect that layer. The whole job must also pass the sender's combined restrictions, including one set of process settings. An offline review assumes a start at XY 0,0. A live review requires a new inspection and actual position. A successful GRBL file preflight does not authorize USB output.

## Compare passes

Open **Preview → Compare outlines, bounds & timing** and turn on **Revisit timing**. Pin the summary, change the layer or program runs and rebuild to compare. The pinned summary lasts until cleared or the window closes.

The model divides XY into fixed 1 mm cells and measures time from leaving a powered cell to entering it again. Consecutive chords inside one cell count as one exposure. Beam-off moves and waits advance the clock. Each segment shows its shortest gap. Red is under one second, amber is one to under five seconds, green is five seconds or longer and grey means first visit. The colors are comparisons only. They predict neither temperature nor adequate cooling. The estimate omits acceleration and communication latency. Initial travel is included only when present in the plan. Different cells can contain nearby points and one cell can contain different features.

## Keep tabs on a cut

In **Layer operation → Cut compensation → Holding tabs**, enter the count and commanded beam-off distance. Zero count disables tabs. A positive count requires closed contours. The planner measures spacing after compensation, shifts the pattern to avoid sharp corners and refuses layouts it cannot fit. Review the gold gaps in Preview. Nested holes within the same layer stay continuous. A hole placed on a separate layer is evaluated as an outer loop on that layer. Turn off tabs there if needed.

Each gap uses M5 S0 and a feed move along the profile. Tabs remain intact in the commanded path on every pass and repeat. No automatic release is scheduled. Actual bridge width depends on kerf and process conditions. DAT output refuses tabbed layers. Studies with tabs require version 11 readers.

## Map measured removal to passes

Open **Layers → Relief CAM → Measured depth library**. For each calibration band enter a line of repeated measurements in micrometres, separated by spaces. Row one represents one pass. Enter the material lot, machine, optics, focus reference and a unique name. The local record also retains speed, power, maximum spacing, slice count and scan direction. The chart shows mean removal and observed range. Overlapping ranges and non-increasing means are rejected. A spread above 10 percent of the mean is flagged.

For STL or image relief, select the matching record and set the target maximum removal. Mapping chooses the nearest measured mean, including the zero reference, with ties going to fewer passes. The target cannot exceed the largest mean. Check sample spacing after rounding the grid, coupon provenance and physical setup independently. Observed spread does not estimate future process accuracy. Validate against a separate coupon before relying on depth. The diagram represents pass counts. It cannot represent undercuts.

The library is local to this installation. Generated studies retain editable vector layers with output off. They do not embed the original mesh or measurement library. A new measured relief requires one program run. Changing the process, placement scale or repeats afterwards can invalidate the depth model.

## Save evidence locally

After a Windows engraving session, disconnect and expand **Last engraving → Save redacted JSON**. The report lasts for the current app session and is replaced by the next engraving. It records a plan hash, build information when available, a recognized firmware identifier, delivery mode, elapsed time, pause and Idle counts, final outcome and available queue statistics. Only the worker's explicit verified-return message records a verified return. This is a controller report, not optical verification. Missing telemetry is left out. A dropped connection never implies successful completion.

The export excludes images, filenames, coordinates, serial port names and raw controller text. A plan hash can still identify a known job. Review the file before sharing.

## Mac USB inventory

In Connection diagnostics, refresh with the device disconnected. Open **Compare USB connections**, pin that sample and refresh after connecting one device. For a hub test, pin with the hub already present. The comparison uses registry locations, serial device names and visible file handles. Location changes alone cannot identify the Falcon. A process holding either the tty or cu entry is a possible conflict. No visible handle does not prove availability. A passive inventory cannot distinguish an unresponsive GRBL board from an unrelated serial device. LaserTool's live USB path remains Windows-only.

## Compare a linear export

Use **Preview → Compare linear G-code with Preview** to generate the current linear program in memory and replay it through Run Lab. LaserTool checks endpoints, coordinate mode, power, air, nominal move durations and cooling waits against the plan. The initial absolute seek has an unknown starting position, so only its destination and output state are checked. The comparison excludes acceleration, experimental arcs and USB delivery. It does not open a port or inspect an edited file on disk.

## Inspect a relief before slicing

Open **Relief CAM → Inspect cross-section** and choose X or Y. Slide across the perpendicular axis to compare the requested profile with each planned step. Coordinates refer to the unplaced relief, measured from its lower left. The zero line represents unremoved stock. For a measured recipe the teal line uses the observed means in µm. Otherwise the vertical axis counts passes. Gray gaps indicate transparent pixels or missing top samples. A continuous profile cannot rule out hidden cavities. The plot predicts neither optical spot size nor actual cut depth.

## Align a workpiece in 0.27 alpha 2

Select the artwork and open **Modify → Register selection** while disconnected. A, B and C initially correspond to the lower left, lower right and upper left corners of the selection bounds. Replace these with actual drawing coordinates for three identifiable marks. Use a long baseline and keep C well away from line AB.

Enter the corresponding bed measurements or click A, B and C on a calibrated snapshot taken at workpiece height. Focus a bed coordinate to pick that mark again. The snapshot expires for registration after five minutes. Recapture immediately if anything moves. The app cannot detect physical movement. For manual entry without a snapshot, clear the photo first.

LaserTool aligns the midpoints and direction of AB without resizing. C checks the result independently. All three residuals must meet the chosen tolerance. The tolerance does not measure camera accuracy. Confirm the whole-study switch to absolute placement if prompted. Apply moves only the selection and supports Undo. Review the entire job, including stock and kerf, before output.

Named fixtures are stored locally by machine choice and bed dimensions. Loading one restores drawing coordinates only. Always remeasure the workpiece.

## Review potential releases

After building Preview, expand **Cut order**. Select a closure to zoom to the cut and the first subsequent powered path that touches, crosses or lies inside it. The timeline moves near the end of that cut. Repeated passes are included deliberately because software cannot tell which pass will break through. Move engraving or inside cuts earlier where needed.

The review checks individual powered closed cut paths. It counts holding gaps separately and cannot infer release from multiple open paths, kerf width, heat or stock movement. Large jobs show an incomplete review when the comparison limit is reached. The check never reorders or removes work.

## Use a numeric height map

Relief CAM accepts unsigned 16-bit grayscale PNG files without transparency up to 16 MB and 12 megapixels. Confirm the **16-bit grayscale** label after loading. The numeric reader ignores display gamma and averages raw values over each grid cell before pass selection. Zero represents maximum removal and 65535 represents untouched stock by default. **White removes more** reverses this. The target range comes from the chosen coupon or pass count. Pixel values do not encode physical units. The study retains the generated lines, so keep the original map to reslice later.

## Keep process variants in one study

Choose **Setup → Process variants**. Give the current settings a name before changing layer operations or cooling schedules. Capture up to 16 alternatives. The comparison lists changes from the current job to the selected variant. Applying or removing a variant supports Undo. Save the study to keep the variants, which require study format 12.

Variants store layer operations and layer and program repeats. They do not change output switches, geometry, stock, layer order, placement, machine or Miyachi-specific fields. They require the same layer identities in the same order. Rebuild Preview after applying a variant, particularly after editing geometry.

## Place tabs manually in 0.28 alpha 2

Choose a cut layer, open its operation and expand **Holding tabs**. Select **Manual · along travel** and choose **Load contours**. The blue arrow marks the start and travel direction. Click the compensated outline to place gold centres or click a gold centre to remove it. Enter percentages separated by spaces for precise placement. Gap width is in millimetres along the compensated path.

The same percentage pattern applies to each outer loop in the layer. Use the loop list to inspect them, or split parts onto separate layers for different patterns. The picker marks centres only. Rebuild Preview to check actual lengths. The planner refuses overlapping gaps or gaps near sharp corners or the seam. It does not silently move manual positions. Recheck after changing direction, compensation or artwork. Internal loops on the same layer stay continuous. Manual locations need study version 14.
