# Managed DAT record model

LaserTool generates synthetic, disabled polyline records for offline analysis. A matching property sequence does not establish that the native GUI or firmware accepts a file. No machine was used to verify this model.

## Contents

The first record is `LanmarkControls.LECJob`. It has 17 scalar properties and a further 19 properties per included study layer. The layer index starts at zero and increases in study order, independent of how many polylines the planner creates. Excluded layers are omitted. Each included layer keeps its name, lock state and visibility. LaserTool uses its display color for the 15 layer color properties and sets Markable to false.

An outline-only `LanmarkControls.MarkerLib.NET.LECPolyline` has 272 properties in the following sequence.

| Properties | Count |
| --- | ---: |
| Native outline and six-double affine transform | 2 |
| Shared mark scalars before motor settings | 41 |
| MotorSettingsProfile at rank zero | 18 |
| Profiles at ranks zero through seven | 200 |
| NumPasses and MarkPassMode | 2 |
| Base fields from ObjectName through Selected | 9 |

The record builder can insert an optional NativeFillList immediately after NativeOutlineList. Planned hatch lines in a flattened outline remain part of that outline. Laser and Lens configuration fields do not become job records.

## Design choices

Artwork coordinates already incorporate the placement transforms. LaserTool therefore emits the identity transform. The six doubles are ordered A, B, C, D, Xo, Yo. In the corresponding matrix helper, x′ = A·x + B·y + Xo and y′ = C·x + D·y + Yo. Whether a reader applies this transform again to a given native outline remains unverified.

Missing scalar values become zero, false or zero-length strings. The job has a default offline message, black, white and gray display colors and a zoom factor of one. These are comparison placeholders. They do not represent measured device parameters or verified WinLase defaults. To match a shared-field quirk, the regular reset jump delay supplies an omitted character reset delay. An explicitly supplied character delay stays independent.

InternalEnable, ExternalEnable, MarkOutline and MarkFill are always false. File flags are not safety interlocks. Keep generated files off physical machines.

## Evidence and limits

| Reference | Finding | Confidence |
| --- | --- | --- |
| M1 · Managed MarkerLibrary.NET 6.1.1.8 job, layer, mark and base field catalog | Positional field names and fixed widths match all 36 job entries and 272 polyline entries for a single included layer and an outline-only object. | Compared locally against the supplied static catalog |
| M2 · LECMark.SetAffineTransformArray and WLMatrix.SetMatrix, ApplyTransform, SetToIdentity | Affine storage order, coefficient convention and identity matrix | Static evidence in the managed assemblies |
| M3 · LECMark property serialization | Native fill depends on a non-null source and two delay properties use a common source. | Static evidence in the managed writer |
| M4 · Native save path and firmware | GUI defaults, required properties, layer association and actual device behavior | Unverified |

Run `node --test tests/managed-dat.test.mjs` for the standalone record checks. The commercial software and its extracted field catalog are not required.
