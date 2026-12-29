# Raster engraving

Choose a GRBL machine and open **File → Raster engraving**. This standalone editor keeps the vector study separate. Start with **Test tones** or open a PNG or JPEG up to 16 MB and 25 megapixels. **Save raster job** embeds the original image, including any metadata, and the settings in a local `.ltraster` file. Save before replacing the image or quitting. Closing the panel keeps the job in memory until the app closes.

Crop percentages refer to the unrotated source. Rotation is clockwise. Width fixes the scale. The displayed row interval is the image height divided by the rounded-up row count, so it never exceeds the requested maximum. X and Y locate the lower left of the image in absolute work coordinates.

* **Grayscale** varies commanded power with darkness. It assumes no material response curve.
* **Threshold** selects cells whose ink value reaches the threshold, on a 0–255 scale.
* **Floyd–Steinberg** and **Atkinson** diffuse quantization error in alternating directions. Both produce full or zero requested power. Transparent cells remain blank.
* **1 pixel per cell** shows the processed grid. White means off. Black corresponds to the selected maximum. With power at zero the preview shows the tonal design only. **Bed & travel** draws the envelope including both overscan ends and the reverse shift.

## GRBL file constraints

The exported program uses absolute G54 millimetres, clears G92 and tool offsets, expects GRBL 1.1 laser mode with M4 and S range 0–1000, and does not return home. Scan lines start at the top. Blank rows are skipped, equal power cells are combined, and the beam is commanded off before rapid moves. Reverse shift applies only to right-to-left rows. Overscan is a feed move at S0 and must fit the configured field. No stock, clamp or starting travel check is performed. A fit check cannot predict acceleration or controller throughput.

The experimental export is independent of USB, DAT, the vector editor and its repeat settings. The file has not been qualified on a physical controller. Jobs are limited to four million cells, 16,000 per axis and 450,000 runs. A finer grid can exceed a controller's streaming capacity. Save the original job before changing machines or settings.

## Compare forward and reverse scans

**Scan calibration** produces an independent file. Enter one to six distinct speeds in mm/min. Test positions use the current X, Y, overscan, air and maximum power. The three bars span a 40 mm scan. Pairs start 8 mm apart, in the order entered from bottom to top. Each lower band uses eight forward rows. The upper band alternates, starting forward at the top. The test deliberately ignores compensation. The speed list is an example, not a material recommendation.

At the corresponding editor speed, enter reverse edge X minus forward edge X in mm. A positive measured error stores a negative shift. Save, then explicitly apply. Corrections are local to the profile identity, name, bed size and exact speed. No interpolation is assumed. Editing speed clears the job shift. Saved jobs include the machine profile identity. Switching profiles or opening an older unbound raster job resets power and reverse shift to zero and switches air off. Review speed and placement before exporting. Use **Restore previous** to undo the last image replacement or settings reset in the current session.

## Export verification

Before saving, a separate reader reconstructs every scan from the generated program. It checks row coordinates, direction, pixel power, feed, air, beam-off overscan and the final shutdown sequence. It checks each calibration band before assembly. These are digital checks against the processed grid. They cannot establish actual laser power, controller compatibility, timing or material response.

The export message estimates the data rate for the densest row from its encoded feed moves at the selected speed. A 115200-baud serial line with 8N1 framing carries at most 11,520 bytes per second before overhead. Short bursts, buffer size, controller processing and acceleration can affect results even below this value.

## Mixed studies in 0.28 alpha 2

Set the GRBL machine first. Prepare the image, then use **Add to study**. One image up to 4 MiB can accompany the vector artwork. A version 13 study retains its original image bytes (including metadata) and the processed cells. The Layers panel shows an image entry above the vectors. **Edit image** restores the original and the recipe. X and Y in the raster editor position the image independently of vector selections and transforms. Replacement and removal support Undo. Adding or replacing starts with image output off.

Enable **Output first**, choose absolute bed placement and build Preview. Keep program runs at one. Vector layers can have their own repeats. Review the image on the canvas and the vector stage in Preview. Scrub or play the combined timeline to see scan direction, commanded S values, overscan and beam-off links. Enter an active scan number and press Enter to jump to its start. The displayed row counts blank rows too. **Vectors** jumps to the second stage. The 20-second overview covers the full program. Switch to ¼×, 1×, 10× or 100× to follow nominal time. Job fit includes overscan. The bounds table, frame, release order and revisit analysis remain vector-only. Transfer times use an estimated rapid feed (default 3000 mm/min). Initial positioning, controller latency and acceleration are excluded. Image bounds and reverse correction must fit enabled stock. Overscan must fit the machine field. Inspect clearances separately.

**Export G-code** or the GRBL post writes the audited image first, turns power and air off, then runs the vector program with a fresh absolute preamble. Mixed export requires eligible vector geometry. Use **Export image only** in the raster editor for image-only work. Mixed jobs cannot use USB, Run Lab, DAT, vector JSON or SVG export. Excluding the image allows vector-only work.
