# LaserTool 0.19 · Miyachi offline tools

This Mac development build runs on Apple silicon and Intel. It is locally signed and has not been notarized. The examples are synthetic. Do not send test exports to a physical controller. The app does not fire the laser. Controller file transfers are a separate operation that can change remote storage.

## Choose a lens

1. Select the Miyachi DAT machine in the top bar. Open **Setup → Lens tables** or **Workshop → Lens Tables and DAT Settings**.
2. Keep the .ctb and .txt files together with the same base name. Select either file, both, or multiple pairs. The app looks for the other file beside its mate, ignoring extension case. Each pair is validated before copying it into the local library. A missing or malformed pair cancels the batch.
3. Review the lens name, focal length, aperture, calibration in bits/mm and nominal span. The grid viewer draws every fourth row and column of the stored 65 × 65 grid. Hover for raw sample values. Magnification exaggerates only the displacement from an ideal grid.
4. Choose **Apply to DAT profile**. This associates the selection with the active DAT post processor on this computer. Use **No lens** to detach it. Removing a local copy leaves the original files unchanged. Extended 3D tables are for inspection only.

For a study reference, open **Miyachi red dot → Lens & correction → Copy profile lens into study settings**, then **Apply to study** and save. This records the CTB filename, aperture, focal length and K factor. The binary table and post settings stay local. Select the profile again when moving a study between computers.

## Coordinate scale and limits

Keep **Managed · 1,000 units/mm** for the supplied example and normal offline experiments. The managed library's model-space conversion differs from the scanner's field addressing. Selecting a lens alone does not change the scale.

**Experimental · lens bits/mm** changes both outline import and test export for the active DAT profile. A 10 mm span at 590 bits/mm becomes 5,900 field units. Coordinates outside −32,768 to +32,767 are rejected. There is no reliable automatic scale detection. Switch back to managed units before opening a managed reference. A non-DAT profile uses the default managed scale.

The grid is never used to pre-distort artwork, sent to a scanner or embedded as a machine configuration. Nominal span is not the usable field. Configure the workspace separately in Machine Setup after confirming the installed optics.

## Compare DAT files

Open **Setup → DAT inspector**. Open an unchanged reference as A, then **Compare with** a second DAT as B. The viewer does not replace the current study. Choose a record, filter by group or property and toggle Differences. Click either value to page through native vector triples or raw bytes. Vector operands are not always positions.

The inspector matches records by index and properties by group, slot, name and occurrence. It reports additions, removals, ordering, header and payload changes, plus the first changed byte or vector triple. Record types and signatures are shown separately. Review reports for private job content before sharing.

**Save exact copy of A** rebuilds the packed directory, retaining unknown payloads and ordering. The inspector verifies byte equality before offering this action. It accepts structurally valid F00D and experimental C0DE containers up to 10 MiB. For unfamiliar or malformed files use Controller Files → Inspect local DAT for a diagnostic report.

**File → Open DAT** imports supported F00D outlines as editable geometry. This is a lossy operation. The editor does not reproduce arbitrary transforms, text, fills, signals, automation or unknown properties. Retain the original.

## Output

The default writer creates managed-style synthetic polyline records with a job, layer settings, identity transforms, motor properties and eight profiles. Unknown defaults are placeholders. Compact mode retains the earlier reduced schema. Both modes keep the marking flags off, but those flags are not safety interlocks. Neither firmware compatibility nor equivalence to native GUI output is established.

Use a genuine reference of known size to check object order, profiles, scaling and coordinate origin. A matching read-back verifies the local codec only.
