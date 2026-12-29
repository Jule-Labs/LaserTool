# Managed DAT record model

LaserTool generates synthetic, disabled vector records for offline analysis. A matching property sequence does not establish that the native GUI or firmware accepts a file. No machine was used to verify this model.

## Contents

The first record is `LECJob`. It has 17 scalar properties and a further 19 properties per included study layer. The layer index starts at zero and increases in study order, independent of how many polylines the planner creates. Excluded layers are omitted. Each included layer keeps its name, lock state and visibility. LaserTool uses its display color for the 15 layer color properties and sets Markable to false.

An outline-only `LECVector` has 273 properties in the following sequence.

| Properties | Count |
| --- | ---: |
| UsePens, disabled | 1 |
| Native outline and six-double affine transform | 2 |
| Shared mark scalars before motor settings | 41 |
| MotorSettingsProfile at rank zero | 18 |
| Profiles at ranks zero through seven | 200 |
| NumPasses and MarkPassMode | 2 |
| Base fields from ObjectName through Selected | 9 |

The record builder can insert an optional NativeFillList immediately after NativeOutlineList. Planned hatch lines in a flattened outline remain part of that outline. Laser and Lens configuration fields do not become job records.

## Design choices

Artwork coordinates already incorporate the placement transforms. LaserTool therefore emits the identity transform. The six doubles are ordered A, B, C, D, Xo, Yo. In the corresponding matrix helper, x′ = A·x + B·y + Xo and y′ = C·x + D·y + Yo. Whether a reader applies this transform again to a given native outline remains unverified.

Missing profile power is explicitly zero in both writers. The compact writer previously inherited a raw power of 50 from the emulated constructor. Managed profiles default to the observed constructor speeds of 150 for marking and 500 for jumps. Compact profiles leave unspecified speeds absent. These are comparison values, not recommended machine settings. Both writers reject explicit nonpositive speeds. Other missing scalars generally become zero, false or zero-length strings. The job has a default offline message, black, white and gray display colors and a zoom factor of one. These are comparison placeholders. They do not represent measured device parameters or verified WinLase defaults. To match a shared-field quirk, the regular reset jump delay supplies an omitted character reset delay. An explicitly supplied character delay stays independent.

InternalEnable, ExternalEnable, MarkOutline and MarkFill are always false. File flags are not safety interlocks. Keep generated files off physical machines.

## Offline LEC-1 replay

Both compact and managed exports use LECVector. In a bounded replay of the 2.2.30.4 ARM reader, the former LECPolyline type skipped construction and a polyline-only job returned 112. The vector type reached constructor selection. A separate replay of property setters on synthetic objects copied both outline buffers intact and read the four expected corners for a centred square at two scales. The three vector records in a WinLase 6 sample.job also passed the buffer and bounds checks.

PowerReset and UseVariablePolydelay are four-byte profile flags. The older single-byte form remains readable. BackgroundColor accepts #RRGGBB and is stored as a little-endian 0xFFRRGGBB word. The four-byte width was observed, the channel order is a local convention.

Only 262 of 271 nonempty managed vector properties and 8 of 36 job properties produced direct payload copies in the default square replay. Other fields may use different processing. This exercise skipped constructors and did not verify full job loading, units, hardware settings or marking. The installed controller version is unknown.

## Evidence and limits

| Reference | Finding | Confidence |
| --- | --- | --- |
| M1 · Managed MarkerLibrary.NET 6.1.1.8 job, layer, mark and base field catalog | Baseline for the 36 job entries and 272 shared outline entries. The vector writer adds UsePens and applies the wire widths described below. | Compared locally against the supplied static catalog |
| M2 · LECMark.SetAffineTransformArray and WLMatrix.SetMatrix, ApplyTransform, SetToIdentity | Affine storage order, coefficient convention and identity matrix | Static evidence in the managed assemblies |
| M3 · LECMark property serialization | Native fill depends on a non-null source and two delay properties use a common source. | Static evidence in the managed writer |
| M4 · Native save path and firmware | GUI defaults, required properties, layer association and actual device behavior | Unverified |

Run `node --test tests/managed-dat.test.mjs` for the standalone record checks. The commercial software and its extracted field catalog are not required.

## Job load regression

A subsequent offline ARM replay entered the job constructor at RVA 0x487a0 and the job load method at 0x490e0 in mrklibCE.dll from LEC-1 2.2.30.4. The replay used virtual files, synthetic controller configuration, modeled runtime helpers and disabled LaserTool fixtures. Both writers returned zero and preserved every outline byte for the two square scales and a three-object job. The original LECPolyline fixture returned 112. With legacy bounds on a vector, the loader prepended a new rectangle and retained the old data.

At 0x4d594 the loader checks the filename suffix. A .dat passed a factor of one. A .job passed the lens KFactor integer at configuration offset 0x360 multiplied by 0.001. Identical square bytes with raw half-width 10,000 produced half-widths of approximately 5,900, 8,000 and 10,000 in the .job case for simulated values 590, 800 and 1,000. The .dat stayed at 10,000 throughout. The configuration manager stores the LensConfig.xml object at +0x10 (0x4f86c–0x4f878). Its XML writer labels +0x360 as KFactor (0x55cf4–0x55d20). The installed value remains unknown. Whether the controller UI exposes .job loading is unknown.

The replay ends before registration with the controller manager. Disabled flags take a shorter postprocessing path. The separate outline test below exercises the longer path.

## Enabled outline preparation in isolation

The optional replay accepts six hash-pinned, disabled synthetic files. It changes InternalEnable and MarkOutline only in volatile guest memory. ExternalEnable and MarkFill stay off. The test stops at job load, before controller registration or execution. No hardware, driver, native DLL loading or connection is involved.

A prior managed fixture with zero jump and mark speeds reached 0/0 in the calculation at RVA 0x43388–0x4339c. The emulator stopped there. Real controller error handling is unknown. The revised test uses modeled CE runtime helpers, a synthetic lens KFactor of 590 and the laser configuration constructor's LsrTiming value of 50. It checks zero profile power, allocation bounds and the order, type and signed 16-bit coordinates of all 226 packed jumps and marks across ten objects. The mixed fixture uses a 96-segment ring. The speed and timing checks do not establish optical power, timing accuracy, physical scale or machine compatibility. No fill, external triggering or physical marking was tested.

To reproduce from the repository root, use a trusted local copy of the AMADA 2.2.30.4 LCF package and a Python environment with pefile 2024.8.26 and unicorn 2.1.4. Set the firmware variable to its path. No vendor files are in the repository.

```sh
out=$(mktemp -d)
node scripts/lec-replay/fixtures.mjs "$out"
python3 scripts/lec-replay/marking.py "$firmware" "$out"
```

The Python script checks the library and fixture hashes before replay. If an export changes, inspect the difference before updating the pinned hashes. Keep these files off physical machines.
