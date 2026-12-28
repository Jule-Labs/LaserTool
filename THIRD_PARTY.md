# Third-party notices

LaserTool's GPL applies to original project files. Each upstream component retains its own terms. See the lockfiles and go.mod for the pinned versions.

* The Go runtime and standard library use the [Go license](desktop/licenses/go.txt).
* github.com/ctessum/go.clipper and clipper-lib use the [Boost Software License 1.0](desktop/licenses/go-clipper.txt). Clipper copyright Angus Johnson 2010–2014 (Go port) and 2010–2017 (JavaScript port). Clipper's JavaScript port incorporates [JSBN by Tom Wu](desktop/licenses/jsbn.txt).
* The drawing bundle includes opentype.js, tiny-inflate, string.prototype.codepointat, bwip-js and the Inter, IBM Plex Mono and Roboto Slab font resources. The build collects their license notices into desktop/ui/draw-notices.txt. Fonts are decoded from Fontsource Latin subsets. Rebuild with npm run build:drawing.
* Electron distributions include the Electron MIT license and Chromium third-party notices. Retain the accompanying LICENSE and LICENSES.chromium.html files when packaging, including alongside a merged Mac application.

For binary distributions, include the project LICENSE and these notices alongside the application, the desktop/licenses directory and the generated draw-notices.txt. Provide the corresponding source for the distributed revision, including changes and build scripts. Preserve upstream notices and review the exact contents before distributing binaries.

Product names identify compatible or experimental formats and devices. No endorsement by a manufacturer is implied.
