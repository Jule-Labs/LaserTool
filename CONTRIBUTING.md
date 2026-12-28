# Contributing to LaserTool

Follow the README to set up a checkout. Work on a branch and open a pull request describing the issue, observable changes, tests and remaining limitations. Include screenshots for UI changes. By submitting original work you agree to license it under GPL-3.0-only. Identify any third-party code and include its license.

## Project map

- cmd/lasertool-core and internal/ contain the Go backend, parsers, planning and simulation.
- desktop/ contains Electron's main process, file handling and controller integrations. desktop/ui/ contains the renderer.
- draw-deps/ builds the browser library and notices from pinned dependencies.
- tests/ and scripts/ contain unit tests, original fixtures and desktop checks.

## Verification

Run `npm test` to build the host backend and run Go and JavaScript tests. Some tests bind loopback ports. With a graphical session, run `npm run test:desktop`, `npm run test:drawing`, `npm run test:imports`, `npm run test:posts`, `npm run test:miyachi` and `npm run test:controller`. The latter uses a loopback fake controller. Keep hardware disconnected during development. Do not remove the physical execution gate.

Use `npm run build` for backend cross-builds. The optional `npm run package:mac` on macOS produces local development builds and requires Xcode command line tools. Packaging requires additional disk space. Read THIRD_PARTY.md before distributing binaries.

## Fixtures

Use synthetic examples with known units and expected results. The DXF and pattern SVG fixtures can be regenerated with `python3 scripts/fixtures.py`. To refresh the independent curve reference, run `python3 scripts/dxf-oracle.py` in a virtual environment with ezdxf 1.4.5. The checked-in oracle allows tests to run without Python.

Keep private studies, commercial software, machine dumps, credentials, customer artwork and identifying logs out of commits, screenshots and issues. Sanitize diagnostic reports and supply minimal reproductions.
