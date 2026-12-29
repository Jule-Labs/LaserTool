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
