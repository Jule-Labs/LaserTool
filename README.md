# LaserTool

**Jule Labs · 0.19.0 · Alpha · GPL-3.0-only**

Draw a part, assign operations to layers and inspect the resulting laser paths locally. LaserTool combines an Electron desktop editor with a Go geometry and simulation engine. You can try it without a controller.

![LaserTool workspace showing the drawing ribbon, study bed and layer controls](docs/workspace.png)

## What works

- Draw shapes, edit Bézier nodes, trace bitmaps and create text, QR codes and barcodes.
- Import SVG and DXF artwork. Arrange parts on stock, offset outlines, repair small gaps and preview kerf compensation.
- Set speed, power, passes and other operation parameters by layer. Inspect travel and cutting order in an offline rehearsal.
- Save editable studies and export SVG, GRBL-oriented output and JSON plans. Experimental Miyachi DAT support covers a limited job format.

**Physical execution is disabled.** Controller tools can still connect over Ethernet and transfer files. The DAT preview and read-back tests do not establish controller compatibility or safe machine behavior. Keep the synthetic examples and unverified exports off physical equipment.

## Run from source

Use Git, Node.js with npm and Go. The tested versions are in [.node-version](.node-version) and [.go-version](.go-version). Start with a Mac for the best-tested experience. Windows and Linux builds need further qualification.

```sh
git clone https://github.com/Jule-Labs/LaserTool.git
cd LaserTool
npm ci
npm run build:drawing
npm test
npm start
```

Initial setup downloads dependencies. Electron downloads its runtime on first use. The drawing bundle is generated locally and excluded from Git. Repeat the drawing build when its inputs change.

## Try a first drawing

Choose **File → New Study**, drag a rectangle and select its layer in the sidebar. Use **Edit → Transform** for precise dimensions. Expand the triangle beside the layer to see individual objects. Save a study to retain editable geometry. The [drawing guide](docs/drawing.md) covers shortcuts, tools and limitations.

## Miyachi DAT and lens tools

Use **Setup → Lens tables** to import matching CTB/TXT pairs. **Setup → DAT inspector** compares local files and preserves unknown records when saving an exact copy. Read the [offline workflow](docs/dat-workshop.md), [CTB map](docs/ctb.md), [managed record model](docs/managed-dat.md) and [vector interpretation](docs/dat-vectors.md) before using experimental data. No vendor tables are included.

## Development

- [Build, test and contribute](CONTRIBUTING.md)
- [Reporting security issues](SECURITY.md)
- [Third-party notices](THIRD_PARTY.md)

LaserTool is free software under the [GNU General Public License, version 3 only](LICENSE). It comes without warranty.
