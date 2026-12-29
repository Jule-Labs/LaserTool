# LightBurn vector import

**File → Import LightBurn** reads an XML .lbrn2 or legacy .lbrn project up to 8 MB. Check the preview against the original. Source mirror flags initialize the two reflection controls. Different machine origins can change the intended orientation. Check a known asymmetric feature and the dimensions before accepting. Choose lower-left placement (default), center on the selected bed or keep source XY. All supported outlines move together without resizing. Mirrors reflect within the artwork bounds. Placement here controls artwork coordinates. Choose bed coordinates separately in Preview if absolute output is intended. Large artwork can remain outside the bed.

Expand **Source layers and output** for shape counts, visibility and original output flags. Partial conversions require acknowledgement of the reported losses. Masked groups and their contents are skipped together.

**Create new study** opens the converted geometry with every layer excluded from output. Save to a separate .ltstudy. The original XML, machine data and connection details are not embedded. Save the original separately for future edits.

- Rectangles, ellipses, lines and cubic Bézier nodes remain editable. Nested transforms are composed. Groups and disjoint subpaths become separate shapes. Inspect compound outlines and fill rules before machining.
- Layer colors are approximate. Hidden layers are dashed in the review. Tool layers are ordinary excluded layers after import.
- Text with a supported backup path becomes outlines. Other text, bitmap content and masks are omitted. No fonts are substituted. Unsupported XML features may be ignored. Sub-layers, sequencing and process settings must be rebuilt manually.
- The importer is experimental. Format observations were compared with a [public LightBurn project](https://github.com/mchlsmll/Quad-Cortex-Cover-Files/blob/main/quad%201.lbrn2) and [independent format notes](https://github.com/rdominelli/lightburn-mcp/blob/main/docs/FORMAT.md). The automated fixtures in this repository are synthetic. Do not infer full compatibility from successful parsing.
