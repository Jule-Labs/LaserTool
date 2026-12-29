# Per-layer kerf compensation

Choose **Cut** in **Layers & repeats** or **Layer operation**. Enter the full measured cut width in millimetres. Zero leaves the beam on the drawing. The planner moves the beam centre by half the width before generating passes. The source artwork stays editable at its nominal size.

| Beam side | Outer loop | Nested hole | When to use it |
| --- | --- | --- | --- |
| Auto · keep part | Outside | Inside | Part and holes share one layer |
| Reverse · keep waste | Inside | Outside | Keep the complementary shape |
| Outside · punch | Outside | Outside | Keep each enclosed piece |
| Inside · die | Inside | Inside | Keep each opening at its drawn size |

Auto and Reverse alternate again for islands. Nesting is evaluated within each cut layer. For holes on their own layer, use **Inside · die** and put that layer before the outer profile. Fixed modes affect every loop on the layer, including nested ones. These refer to the enclosed geometry regardless of winding.

**Reverse travel** in Layer operation reverses the planned point order without changing the compensated outline. It does not change hole ordering. In Preview, open **Compare outlines & bounds**, enable **Cut direction** and compare the planned paths with original artwork. The chevron marks travel direction on a long segment of each cut.

A 30 mm square with 0.20 mm full kerf has a 30.200 mm outside or 29.800 mm inside beam-centre span. These are commanded dimensions. Finished size depends on the actual kerf. Use a width measured with the same material and cutting conditions.

Compensation needs closed contours. Resolve open ends and topology errors before output. Check clearances and stock boundaries in Preview. Score and fill layers do not use kerf.

The LightBurn offset converter doubles the offset magnitude and selects Auto for positive or Reverse for negative offsets. Older signed-width studies retain those same conventions. Fixed sides and reversed travel require study format 10 so older applications cannot silently drop them.
