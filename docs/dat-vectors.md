# DAT vector lists

The inspector reads each complete 12-byte record as three little-endian binary32 numbers. The first is a numeric opcode. The other two are raw operands. Their meanings depend on the opcode. The decoder names the 47 observed opcodes and keeps unknown values inspectable. Preserve the source bytes for exact copies. Rebuilding geometry can discard non-geometric records.

## Coordinate hypotheses

The managed writer and the controller's addressing model describe different stages. The managed display converter uses **1,000 world units per millimetre**. Its drawing-file import also passes a scale of 1,000 to the DXF converter, where millimetre coordinates have unit factor 1. The managed writer copies an outline's float array directly into its payload. Together these support 1,000 units/mm as the default working model for this managed path.

The WinLase LAN manual describes a signed **−32,768 to +32,767** scan field, scaled using projection optics. In an explicit field-unit experiment a calibration factor of 590 bits/mm maps 25 mm to 14,750. The managed model maps the same distance to 25,000. Both store floats. This conversion is a linear scaling hypothesis only. It applies no lens distortion or table interpolation. No automatic detection from file size, opcode or coordinate magnitude is reliable.

To distinguish the hypotheses, compare an unchanged reference job with a known physical span and a recorded lens factor. Compare differences of absolute positions to eliminate origin offsets. Check a second non-collinear span, the object's transformation and its applied scale before drawing conclusions. A successful synthetic round trip verifies neither native GUI equivalence nor firmware behavior.

## Geometry preview

- 0 begins a new unmarked jump. 3–6 continue an absolute polyline. A jump with no subsequent segment adds no geometry.
- In LECVector NativeOutlineList, LaserTool writes a leading rectangle with codes 32–35. Only the complete ordered rectangle at the beginning is treated as bounds. The LEC-1 2.2.30.4 bounds routine recovered these coordinates as integers. A control using 1000–1003 returned zero bounds in the same routine.
- In legacy outlines, 1000–1003 describe object bounds in left-bottom, left-top, right-top, right-bottom order with Y increasing upwards. The bounds are metadata. They add no marked segments.
- A 27 center followed by 28 (radius, side count) produces a closed regular polygon. A 27 center followed by 31 (turns, radial growth per radian) produces a sampled spiral with ten angular samples per turn. Both preview approximations are subject to point budgets.
- Pen changes, timing and other supported controls contribute to the ignored count. A change to a control cannot move a vertex. End_List terminates geometry.
- Unknown or ambiguous geometry, pixels, isolated firing spots, motor moves, malformed triples and incomplete shape pairs are unavailable in strict line import. Raw inspection remains independent.
- Geometry export emits only jumps and straight absolute marks, optionally preceded by bounds. It does not execute controller actions.

## Evidence ledger

All static observations concern WinLase LAN 5.1.11.14. Line numbers refer to the local analysis extracts used during development. Vendor sources and binaries are outside this repository.

| Evidence | Observation | Confidence and boundary |
| --- | --- | --- |
| V1 · Common library 1562–1611 | Opcode values 0–42 and 1000–1003 | Direct enum mapping. Opcode names alone do not define all operands. |
| V2 · Marker library 4331–4335, 26384–26422, 45796–45809, 56620–56741 | Direct array serialization, import scale, display conversion | Direct observations. Applying this model to every native GUI export remains unverified. |
| V3 · WinLase LAN User Guide v1.5, PDF pages 63 and 90 | Lens-dependent 16-bit field coordinates | Documented field model. The mapping to each DAT variant is unresolved. |
| V4 · Marker library 4720–4787, 4837–4845, 32692–32763 | Absolute segments, travel, firing spots, polygon and spiral previews | Managed drawing behavior only. |
| V5 · Marker library 5670–5679, 65817–65875 and common library 12361–12484 | Optional bounds prefix and Y-up corner order | Confirmed for the managed vector setter. Other setters may accept arrays directly. |

Run `node --test tests/dat-vectors.test.mjs` to check the synthetic examples.
