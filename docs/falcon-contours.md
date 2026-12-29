# Falcon line quality

In the USB workshop select **Engrave · live output**, then **Continuous contours**. Preview offline or review the inspected job. Expand the segment count to see where short moves cluster. Blue and amber distinguish moves above and below 10 ms at the requested speed. Pink circles mark interior stops that **Verified groups** would require. The 10 ms threshold illustrates sensitivity to delays. It is neither a controller limit nor an estimate of actual feed.

Changing transfer mode clears the review. The previous grouped method remains available for comparisons. Neither mode changes power, feed, the artwork, its approximation tolerance or the original marked endpoints. Long lines may receive extra collinear points rounded to 0.001 mm. This affects the USB line engraving worker only.

## Why this matters

A curve is typically many short moves. A controller needs upcoming moves in its planner to maintain velocity through them. A compulsory stop or a late delivery can change velocity and energy deposition on an otherwise smooth curve. The previous version waited for a reply on each line, slept 10 ms on empty reads and required an output-off stop at each group boundary. Dark marks at the scale of individual segments need a separate explanation from those less frequent scheduled stops. The photo alone cannot distinguish planner starvation, firmware behaviour, mechanical vibration or material response.

[LightBurn documents buffered transfer as its default](https://docs.lightburnsoftware.com/latest/Reference/DeviceSettings/BasicSettings/). The [GRBL interface](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Interface) describes serial credit and the distinction between parsing a command and finishing motion. LaserTool uses its own bounded implementation. It does not depend on a vendor-reported receive capacity.

* On Windows a [first-byte read](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-commtimeouts) returns as soon as data arrives. A burst is at most 112 ASCII bytes including line endings. Each line requires its own acknowledgement before the next burst.
* Each section spans up to 6 moves or 4.98 mm. At most two are outstanding. Before refilling, the worker requires a desktop checkpoint and checks controller state, power and reported position. It retires a section only when the earliest plausible position along the pending path has passed it or it verifies Idle at the final endpoint. An overlapping path can delay refill.
* Each move retains explicit G53 G1. The first move sets feed and [dynamic M4](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode) for marking or M5 S0 for travel. The worker sends M5 S0 and verifies stopped position and reported zero power between strokes, before travel, on pause and at completion. Resume rechecks the machine. A failed transfer ends the job without retrying moves. A reset is best effort. Queued moves can still run after communications fail.
* The running panel shows refills following a moving report and Idle samples between sections of a mark. A nonzero Idle count indicates gaps worth investigating. Zero cannot rule out brief pauses or slowdowns. Hover for burst details. The log records FLOW followed by moving mark refills, mid-mark Idle samples, bursts, motion blocks, peak burst bytes, verified barriers and elapsed milliseconds. Counters are cumulative. No optical output is measured.

## Reproduce the comparison offline

Run `node scripts/engraving-benchmark.mjs` from the repository root with the usual build dependencies. It loads examples/Moonfox.svg, computes the complete 16-stroke preview, passes it through the desktop review and exercises the Go worker with a simulated serial device. No serial port or machine is used.

| Complete study, 40 mm/s | Verified groups | Continuous contours |
| --- | ---: | ---: |
| Marked segments before long-line splits | 834 | 834 |
| Stops inside marked strokes | 98 | 0 planned |
| Stops including stroke ends | 114 | 16 |
| Stops including transfers | 206 | 33 |

The 842.91 mm marked route includes 138 segments below 10 ms and 593 below 20 ms. The shortest takes 6.25 ms at nominal speed. The simulation advances on status requests and at barriers. Its runtime and queue statistics cannot predict real USB timing, acceleration or engraving quality.

For hardware qualification, first verify the route under supervision with module power physically isolated. The engraving worker still emits real M4 commands. Keep the same artwork, material, settings and camera scale for any subsequent supervised comparison. Record the final Idle count and compare the crescent, outer ears and straight lines separately. Do not infer completion or zero optical power from a USB acknowledgement.
