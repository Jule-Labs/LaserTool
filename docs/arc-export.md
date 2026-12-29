# Experimental GRBL arc export

Choose GRBL in **Post process** and check **Fit G2/G3 arcs** before exporting. The same option is available in **Preview** after building the plan. It starts off. A new review or rebuilt preview resets it. Exports with the option selected suggest an `-arcs` filename. Read the result message for the number of replacements or a fallback explanation.

This changes exported files only. Preview displays the original planned segments. USB, Run Lab, frame simulation, JSON and DAT are unchanged. The fitted file can contain powered moves and has not been qualified on a Falcon.

## Geometry

- Each eligible Cut or Score polyline is processed separately after placement, kerf and travel direction. A spline can become a mix of clockwise G2, counterclockwise G3 and straight G1 moves. Cubic Bézier curves are approximated.
- Endpoint words use the job's absolute or incremental placement. I and J are signed XY offsets from the start of each arc. Minor arcs stay within a quadrant. A circle becomes several moves.
- The exporter attempts runs of 5–128 consecutive chords. It checks turn direction, endpoint radius agreement, monotonic travel and the radial extremes along each chord using six-decimal output coordinates. The fit limit is 0.015 mm against the planned polyline. Source flattening, firmware interpolation, mechanics and kerf contribute separate errors.
- Nonqualifying spans remain linear. Travel, fills, cooling sweeps and jobs with enabled stock boundaries retain their original moves. The fitter does not combine paths across power, feed, pass or cooling boundaries. Very small clearances still need independent review.

## Offline reference

For the bundled Moonfox fixture in absolute coordinates, 834 G1 moves became 100 G1 moves and 70 arcs. File size fell from 27,358 to 7,667 bytes. No change in elapsed time or surface finish has been measured.

Run `go test ./internal/preview -run 'Arc|ClosedCircle' -v` for coordinate, sequence and geometry tests. After building the host application, run `node scripts/arcs-smoke.mjs` to compare the two desktop export routes.

Upstream [GRBL laser mode](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Laser-Mode) includes G2/G3. Its [arc tolerance setting](https://github.com/gnea/grbl/wiki/Grbl-v1.1-Configuration#12--arc-tolerance-mm) controls internal chord subdivision. Falcon firmware behaviour remains unverified.

## Qualification still needed

Compare the two files in an independent G-code viewer. Check direction, bounds, endpoints, origin and off moves. Controller acceptance and supervised beam-isolated motion checks are separate from physical process testing. Record firmware, any parser errors, final position and measured run time. A later matched material comparison should examine the crescent, ears and tail under the same magnification. Keep the sender on its existing linear path until these checks and sender-specific tests are complete.
