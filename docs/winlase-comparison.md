# WinLase research compared with LaserTool

**Implementation update.** The four recommendations below now have [diagnostic and offline comparison support](dat-workshop.md#controller-inspection-and-standalone-readiness). The comparison below records the original baseline. The USB save restriction is unchanged. The six firmware replay groups test DAT preparation. Remote API behavior was checked separately using loopback fixtures, without hardware.

Baseline [9a7a9a6](https://github.com/Jule-Labs/LaserTool/tree/9a7a9a6). Compared WINLASE_LASER_PROTOCOL_SPEC.md v1.0 §14 with the Lanmark Remote API Programming Manual 20.015 (command entries below), LEC firmware release notes and the implementation. The research draws on WinLase 6 material. The desktop editor version alone cannot identify the target controller.

**For the ML-7320D, establish the controller generation first.** LEC-1 / Platform 4.2 is a working hypothesis. No controller was contacted. The application version used in firmware replay (2.2.30.4) is not evidence of the installed version.

## Coverage of the 15 proposed work items

Seven have partial overlap and eight have no corresponding integration. Counting each proposal including its optional parts leaves none fully covered. This measures scope, not usefulness. The proposed scope includes machine operation and administration that a diagnostic tool can intentionally omit.

| §14 | Proposal | What exists at this revision | Remaining scope |
|---|---|---|---|
| 1 | Transport | TCP 12500, LF framing, sequential replies, session and response timeouts | No persistent Echo keepalive |
| 2 | Control | Ownership checks, acquisition and release handling | No automatic retry on loss of control. Preserve this behavior |
| 3 | Discovery | No discovery service | Manual endpoint only |
| 4 | Job lifecycle | Flash and USB inventories, optional conditional flash load, active job verification, restricted USB backup | No general activation, execution or abort workflow |
| 5 | Errors | Raw replies, selected checks and historical last error | Missing comprehensive decoder |
| 6 | Object editing | No live editor | Inspection reads type, bounds, center and profiles for up to 16 objects |
| 7 | Vectors | Offline DAT geometry, fill and profile work | No live vector-list writer. DAT records and API triples require separate validation |
| 8 | Optics | Active lens, laser filename, K factor, offline CTB/TXT import | Missing catalogs, switching and table authoring |
| 9 | PLC | No live integration | I/O, external start and interlock status |
| 10 | Moving parts | No integration | Mark on the fly |
| 11 | Motion | No LEC motion integration | Motor and Z control |
| 12 | Administration | No integration | Controller configuration |
| 13 | Windows bridge | No integration | COM and dynamic streaming |
| 14 | Controller fonts | No native laser-font authoring | Offline text geometry is a separate capability |
| 15 | Simulation | Scripted TCP tests and offline firmware replay | No reusable stateful TCP simulator |

See [inspection](../desktop/lec-inspect.mjs), [file transfer](../desktop/lec-transfer.mjs), [offline DAT](managed-dat.md), [optics](dat-workshop.md), [loopback tests](../tests/lec-inspect.test.mjs) and [firmware replay](../scripts/lec-replay/suite.py).

## Findings that change implementation decisions

- **Version fields.** Manual entry 43 returns FPGA firmware, OS, then application version. LaserTool correctly checks the third field for USB backup. Keep all three in evidence reports.
- **Host ownership.** The research's blanket exemption for getters conflicts with entries 103, 104, 105 and 116. These require control. Bounds and center also require idle state. Preserve both loading and execution checks (209 and 214). After a conditional load (205), verify active identity (218) since the manual also discusses explicit activation. Avoid automatic retries after ownership changes.
- **Profile indexing.** Entry 116 specifies vector list 0 with slots 0–7 for 4.2. Platforms 6 and 7 use slot 0 on lists 0 (outline) and 1 (fill). The current loop assumes eight outline slots everywhere. It can miss fill and report incomplete profiles on newer platforms. Keep raw replies and validate field layouts separately. Do not reuse a bits/mm conversion for native micrometre fields.
- **Readback.** Entry 139 retrieves outline vectors in chunks on Platform 7 only. It cannot reconstruct an entire job file. Entries 38 and 44 list lens and laser filenames and display names following a success code. Neither supplies calibration bytes or driver XML. No general XML download was established by this review.
- **Files.** Entries 205 and 220 include .job examples alongside the manual's .dat usage. This does not establish interchangeability on a particular board. Keep the .dat transfer filter pending device-specific evidence. Entry 220 saves the active job to USB under \LEC\Jobs. LaserTool restricts this to an already active flash job on application 2.2.30.4, checks for name collisions and lists the result. A directory entry cannot establish vector integrity. Inspect the saved file offline.

## Recommended next work

1. Add version-specific loopback fixtures before changing the reader. Assert the exact list/slot pairs above, unknown-version handling, control release on error and preservation of partial inventory when an optional command closes the socket.
2. Add optional catalogs (38, 44) with leading status and paired names. Match active filenames (49, 50) and preserve K factor (10) separately. Release 2.2.22.10 lists the catalogs, active job and USB job commands. Release 2.2.24.12 lists profile reading. Use these as evidence for the 2.2 branch only.
3. For confirmed 4.2, read object mark mode (120). Distinguish once, repeat and two-, three- or four-pass Cut & Clean. Request pass count (118) for repeat mode only. Compare with offline DAT profiles without treating requested power as measured output.
4. Retain the current USB backup restriction. The 2.2.30.4 notes describe a fix for missing marking vectors on subsequent saves. Compare a recovered circle against controller bounds, profiles and actual vector presence before broadening support.

## Verification

From the repository root, run `node --test tests/lec-inspect.test.mjs tests/dat-*.test.mjs tests/managed-dat.test.mjs tests/miyachi.test.mjs`. All 58 tests passed at the baseline. This verifies existing behavior against local fixtures. It does not exercise the proposed commands, rerun firmware replay or establish hardware compatibility.
