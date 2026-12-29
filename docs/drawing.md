# Drawing in LaserTool 0.19

## Using the workspace

The Mac menu bar includes File, Edit, View, Draw and Workshop. Use File for studies, imports and artwork export. Open Edit → Transform for precise X/Y placement, resizing, naming and layer assignment. Workshop contains stock, materials, machine settings and controller tools.

Each ribbon button repeats the last tool used in its group. Click its arrow to change tools. For example, open Rectangle for Ellipse, Arc, Polygon and Star. Open Text for QR, Barcode and Trace. Use Modify for selection commands and ⌘K for the full drawing command search.

Expand a layer using its triangle to see objects. Click an object to select it or Shift-click to toggle several. Locked and hidden objects remain listed. Click the layer itself to make it active. View can expand or collapse all layers. Press ⌘\ to hide or restore the sidebar. Use View → Study Details for the latest placement message and import warnings.

## Drawing

1. Start a new study. Choose a tool above the bed. Drag a rectangle or ellipse, hold Shift for equal sides or Alt to draw from the center. Click for precise dimensions. Coordinates are millimetres with Y increasing upwards.
2. Click vertices with Polyline or drag tangent handles with Pen. Return finishes an open path. Click its start to close. Backspace removes the last point. Escape cancels the draft.
3. Switch to Select. Shift toggles objects and Alt cycles overlaps. Drag right to enclose or left to include crossings. Space-drag pans. Scroll to zoom. Hold Command while drawing to bypass snaps.
4. Press ⌘K and search for commands such as Preview import, Offset, Union or Trace. Drag guides from the rulers. For nested editing, ungroup first and regroup afterwards. Use Nodes to reshape paths. Keep a duplicate before converting a primitive into a path.
5. Check operation layers and build Preview to inspect the actual job. Guides and reference bitmaps are excluded. Use a fill operation for solid codes. A shaded drawing alone does not define the toolpath.
6. Save a study to keep editable parameters. Studies with drawing features use version 8. Export artwork produces flattened SVG outlines. Keep a separate study before sharing with older versions.

## Limits

Bitmap tracing produces vector contours, without raster engraving. Text uses bundled fonts with limited glyph coverage. Use {n} for a counter or {value} for a row of pasted values. Text on a path captures the guide at placement. Reapply after editing the guide. Trim uses section numbers and a preview. Tangent snaps use sampled curves. Actual scale assumes 96 dpi. Machine output has not been validated on hardware.

## Development

The bundled library and notices ship offline. To rebuild them, run `cd draw-deps && npm ci --ignore-scripts && node bundle.cjs`. With the desktop worker built, run `node scripts/drawing-smoke.mjs`, `node scripts/draw-tools-smoke.mjs` and `node scripts/draw-interaction-smoke.mjs`.

## Integration map

| Requirement | Route |
| --- | --- |
| Single canvas, camera, guides, shortcuts | Extend artwork.js and its canvas. Retain the host's millimetres and Y-up coordinates. |
| Primitive tools, Béziers, pen, freehand, text, codes | Add drawing rail and contextual controls. Store editable parameters and resolved outlines on existing groups. |
| Nodes, repair, offsets, masks, trace, booleans | Add path tools to the selection commands. Reuse edit, undo and diagnostics. |
| Move, rotate, mirror, arrange, nesting | Extend existing Transform and Arrange tools. Reuse the stock and placement model. |
| Artwork persistence, copy, export | Extend study and clipboard validation. Add SVG artwork export. Reuse legacy import, DAT, preview and GRBL through flattened paths. |
| Machines, materials, worksheets and output | Reuse existing profiles, tests, operation layers, rehearsal and post processors. Hardware activation and changes to machine delivery are outside this drawing request. |

### Review lettering

Text properties check the current expanded text, including the selected data row. Missing characters are listed once with Unicode codes. Choose a suggested compatible typeface or change the text or style. No replacement is automatic. Check each data row you intend to use. Glyph availability alone cannot guarantee correct script shaping.

To detach existing curved lettering, select the lettering, open Properties and choose **Straighten at guide start**. Preview the result before applying. This resets alignment to left, clears baseline and offset, and starts at the first guide point (last when reversed). The text object retains its transform. The original construction curve stays excluded. Undo restores the previous shape.

## Marking batch

Search Tools (⌘K or Ctrl+K) → Marking batch. Choose Text, QR, Data Matrix or Code 128 barcode. Enter cell dimensions and the bottom-left grid origin in drawing millimetres. Parts run left to right, then upward. The size is cap height for text or total symbol width including side margins for codes. Barcode height is a third of that width.

Try `{lot}-{part}-{n}` with two parts, three minimum digits and this pasted CSV.

```csv
lot,part
A07,003
A07,004
```

The counter starts at First serial. The optional {date} token uses the displayed fixed date. Use a single physical line per record, comma separators and unique column names. Quoted commas and doubled quotes are supported. A batch stops on missing fields, duplicate content, oversized marks or cells outside the drawing field.

Save fixture JSON before Apply to record contents and cell centers. The manifest is a design reference only. Placement, moving the group and DAT centering can change final coordinates. Apply creates one group of static paths. Keep the CSV separately. Use workshop fill for solid bars or modules and verify readability independently. Previously saved QR and barcode outlines may retain incorrect heights from earlier builds. Recreate them and check dimensions.

## Galvo paths

Search Tools → Contour-parallel fill insets closed selected contours, preserving holes with the even-odd rule. Choose edge offset, spacing and whether to start at the innermost offsets. A zero first inset includes the original outline. Avoid keeping a duplicate original on an output layer. The operation converts the preview into editable lines and can split or eliminate narrow regions.

Search Tools → Circular spiral creates a single open Archimedean path with adjustable turn spacing and chord tolerance. Its approximation gets finer around the outside. These are geometry tools. Use a line operation and check order in Preview. Subsequent DAT fitting can add its own error, so set stroke tolerance to zero to retain the generated samples.
