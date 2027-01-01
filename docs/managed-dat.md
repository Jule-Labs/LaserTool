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

LaserTool writes PowerReset and UseVariablePolydelay as four-byte profile flags for the CE target. WinLase Practice stand-alone polygon exports used one byte for both, including an explicit PowerReset change on pass 2. The reader accepts both widths. Comparing all eight profiles plus mode and count across four exports gave 186 byte-identical values and 16 flags equal after width conversion per object. This comparison excludes geometry, job properties and marking enables. BackgroundColor accepts #RRGGBB and is stored as a little-endian 0xFFRRGGBB word. The four-byte width was observed, the channel order is a local convention.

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

## Pen profile replay

Run `python3 scripts/lec-replay/profiles.py "$firmware"` with the same dependencies as above. The test passes disabled synthetic DAT data directly from Node to Python through a pipe, verifies the batch hash, and runs 36 isolated replays. Only the guest memory copy has internal outline processing enabled. It checks read-back in LaserTool, decoded firmware profile values, final setup and motion buffers, and agreement between the compact and managed writers. The original marking.py command still requires zero profile power.

The following are observations on 2.2.30.4 with synthetic LsrTiming 50 and LsrPowerMap 0. Values are raw test inputs and encoded fields. They do not establish physical units or suitable operating settings.

| Pen 0 setting | Input change | Packed result |
| --- | --- | --- |
| MarkSpeed | 150 → 275 | Pair (13, 2) → (10, 3) |
| JumpSpeed | 500 → 725 | Pair (10, 5) → (11, 8) |
| LaserPower | 0 → 12.5 | Two fields (0, 0) → (12, 200) |
| T1Frequency | 5 → 20 | Period field 200 → 50 |
| T2PulseWidth | 10 → 14 | Width field 10 → 14 |
| LaserOn and LaserOff | 80 → 96 and 120 → 137 | Both values carried directly |
| JumpDelay | 100 → 134 | Jump delay 100 → 134 |
| MarkDelay | 200 → 241 | All four ordinary mark delays 200 → 241 |

Changing LsrTiming to 25 doubled the combined case's period and width fields to 100 and 28. With LaserPower 12.5 and EightBitWord 7, simulated power maps 0, 1 and 2 yielded (12, 200), (12, 112) and (7, 200), respectively. The actual power map and timing on the target machine remain unknown.

Two negative controls matter when editing settings. With UsePens off, a Pen 1 power change reached profile memory but left this Pen 0 path unchanged. PolyDelay also reached profile memory but ordinary opcode 3 segments used MarkDelay. In a separate synthetic control, replacing one interior segment with opcode 4 changed that segment's delay to PolyDelay 53. These particular exports use the default independent segment mode. See the connected stroke option below.

This checks command preparation only. Runtime helpers including numeric conversion are modeled. No FPGA execution, physical speed, pulse train or optical output was measured.

## Connected stroke replay

Run `python3 scripts/lec-replay/curves.py "$firmware"` with the same dependencies. The fixtures include a 96-segment ring, a 16-segment open curve, a two-segment path and one isolated line. The four paths remain separate. The example WinLase 6 sample.job contained 1,068 runs starting with 4 and ending with 6 across three LECVector outlines. Intermediate segments used 5, while isolated marks used 3.

With connected timing selected, both writers use 0 for each jump and 4, zero or more 5s, then 6 for each multi-segment stroke. Single segments keep opcode 3. The 2.2.30.4 replay found identical packed coordinates, order and command types in both modes. Of 119 moves, 111 internal joins took PolyDelay, four final marks took MarkDelay and four jumps took JumpDelay. The compact writer now emits the same zero Pen 0 VariJumpLength as the managed writer when omitted. Twelve replays compare omitted, explicit zero and 500 thresholds across both writers and stroke modes. At 500 the first jump retains delay 134 and the three subsequent jumps use zero. At zero all four use 134. These are fixture values, not recommended machine settings.

The test compares compiled buffers. It cannot measure mirror settling or laser pulse continuity. A shorter join delay can also change corner fidelity. See WinLase LAN User Guide, chapter 6, Optimizing the Poly Delay.

## Combined fill replay

Run `python3 scripts/lec-replay/fills.py "$firmware"` with the same pinned environment. Eight zero-power fixtures pass through the application writer. A closed frame and two alternating hatch strokes compile to nine moves. Native fill and flattened records have identical packed motion for a given order. MarkFillFirst moves both hatch strokes before the frame. Changing NumPasses and MarkFillNumPasses together from 1 to 2 did not duplicate the prepared commands. Later execution and pass scheduling remain unverified. Only the emulator's transient memory copy has mark flags enabled.

## Pen selection controls

Run `python3 scripts/lec-replay/pens.py "$firmware"`. Each synthetic profile has its own mark and jump delays. With UsePens both false and true, opcode 7 with X from 0 through 7 immediately before or after a jump gave identical setup and motion buffers on 2.2.30.4. The observed jump and mark delays were 200 and 100 (slot zero). These 32 zero-power controls do not establish the behaviour of other sequences, firmware or later execution. Both application writers leave UsePens off. In the red-dot panel choose Pen 1–7 to exchange a complete stored profile with Pen 0 on one layer. This exchanges unset fields too. Swap again to reverse, or close and discard before applying.

## Emulated driver dispatch

[Read the trace](lec-driver-trace.json) or reproduce it with `python3 scripts/lec-replay/dispatch.py "$firmware" --json`. The output contains segment lengths, hashes of reassembled payloads, decoded coordinates, power field differences and exit status. It contains no executable job or vendor binaries.

The [dispatch test](../scripts/lec-replay/dispatch.py) accepts the pinned managed square only. It loads the job into the 2.2.30.4 ARM guest and calls the internal ProcessJob worker with a synthetic one-shot manager. The job manager follows its own object dispatch, SendData and SendDataEx paths. At the Windows CE WriteFile boundary the harness reads the shared pool and forwards the segment descriptor to [a second ARM guest](../scripts/lec-replay/driver.py) running the same package's FPGA.dll MEC_Write. That driver checks and queues descriptors. Both DLL hashes are pinned.

| Case | Write sizes in bytes | Queued | Result |
| --- | --- | ---: | --- |
| Original disabled square | 44, 4, 4 | 52 | Start handling, begin and end framing only |
| Enabled in guest, zero power | 44, 4, 56, 92, 4 | 200 | Adds profile and motion |
| Enabled in guest, power 12.5 | 44, 4, 56, 92, 4 | 200 | Only two profile words differ |
| Same powered job, 32-byte segments | 32, 12, 4, 32, 24, 32, 32, 28, 4 | 200 | Reassembled payloads identical |
| Second segment unavailable | 44, 4 attempted | 44 | Begin failed, driver error 1132, no object dispatch |

The 44-byte block comes from the external-start handling path. The four-byte begin and end blocks carry 0x41 and 0x42 respectively. The 56-byte setup and 92-byte motion payloads matched the previously captured preparation buffers byte for byte. With the synthetic map 0 and timing 50, setup words at offsets 46 and 52 changed from zero to 12 and 200. The five moves decode to a jump to (−10000, −10000) and four sides returning to that point. All dimensions are raw.

**A zero ProcessJob return is insufficient evidence of completion.** The rejected write also returned zero from the worker. The test checks the actual exit branch, driver result and queued segments independently.

The harness supplies the manager and shared pool, models CE calls and locks, and intercepts the queue notification before hardware consumption. It does not run the Remote API, OS scheduler, physical start inputs, FPGA logic or laser source. This test cannot establish delivered power, time at each point, physical motion or interlock behavior. The desktop application still has no LEC execution command.

## Full offline regression

Run `python3 scripts/lec-replay/suite.py "$firmware"` to check all seven groups. The runner generates the six disabled outline fixtures in a temporary directory, removes them afterwards, and keeps profile, curve, fill, pen, strategy and dispatch inputs in anonymous pipes. A failed group stops the run. The firmware and fixture hashes remain pinned. No vendor firmware ships with LaserTool.

## Hatch, jump, wobble and pass preparation

Run `python3 scripts/lec-replay/strategies.py "$firmware"` with the same environment. The 16 pinned zero-power fixtures use managed DAT and synthetic strokes. The existing guest-only flag changes still apply. The test stops at prepared commands. Physical timing, movement, calibration and controller compatibility remain unverified.

- WinLase Practice circle exports at 500-bit spacing had 20 parallel strokes, 20 alternating strokes or 40 crosshatch strokes. A fill-first crosshatch with slopes 30° and −60°, shortening 25 and gap tolerance 10 had 38 strokes. Positive shortening was stored directly in FillLineGrowth. The four-pass and wobble variants kept the same native hatch bytes. The replay verifies supplied stroke coordinates and order, including fill first. It does not generate hatches from style metadata.
- At a threshold of 500 bits the initial jump kept the ordinary delay. Subsequent 499- and 500-bit jumps used the ordinary delay, 501 used the variable delay. Diagonal displacements (300,400) and (400,400) used ordinary and variable respectively.
- Frequency alone left setup and motion unchanged. Width alone set the motion flag without providing a table. Together they added 516 setup bytes. At 250 and 500 Hz the rate words were 3 and 6. Widths 40 and 80 gave 256 quarter-wave samples matching truncated sine at radii 20 and 40. The emulator supplies the imported sine function with host math. These examples do not establish FPGA output.
- Mode 1 with NumPasses 7 repeated the motion block seven times. Modes 2–4 embedded independent setup and motion per pass, including the selected delays and fourth speed. The combined test uses angled fill first, four profiles and wobble plus variable delay on the first pass only. The earlier fill-only count test kept the mode at zero.

### Local WinLase Practice circle comparison

A separate local check decoded six stand-alone polygon exports with native fill included. It rebuilt their strokes with the managed writer at the assumed model scale, preserving fill order, speeds, jump and mark delays, variable jump, wobble and pass settings. Power and marking enables were zero in every rebuilt file. Neither originals nor reconstructed files are distributed. The comparison excluded the LaserTool bounds header. All six native fill lists had zero maximum coordinate difference. The emulator checked packed coordinates and order using the original hatch triples truncated to integer bits.

| Case | Fill strokes | Prepared moves | Setup bytes | Motion bytes |
| --- | ---: | ---: | ---: | ---: |
| Parallel | 20 | 141 | 56 | 2268 |
| Crosshatch | 40 | 181 | 56 | 2908 |
| Bidirectional | 20 | 141 | 56 | 2268 |
| Angled crosshatch, fill first | 38 | 177 | 56 | 2844 |
| Same with variable jump and wobble | 38 | 177 | 572 | 2844 |
| Same with four-pass Cut & Clean | 38 | 708 | 8 | 12060 |

Each pass included 101 outline moves. This checks preservation of existing hatch strokes. Reproducing WinLase clipping and spacing from an outline alone remains separate work.

The fill group also tests the generator on a synthetic 2,000-bit square with 25-bit edge clearance. Six additional inputs cover both orderings for each of the three styles. Independent expected endpoints are checked against the guest's emitted moves and final signed coordinate words.
