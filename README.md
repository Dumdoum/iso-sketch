# Iso Sketch

Tablet app to sketch as-built piping isometrics on site.

Open it at https://dumdoum.github.io/iso-sketch/ and use "Add to home screen" / "Install app".
It works offline after the first visit. Sketches stay on the device; use File > Backup to save a .json copy.

When `index.html` changes, also change `VERSION` in `sw.js` so tablets pick up the update.

## Tests (run before every publish)

    node tests/run-all.js

It opens the app in headless Chrome and uses every tool: pipes, angled pipe, every valve and symbol,
olet branch, fittings, instrument, tag, dimension, weld numbers and weld type, press-and-hold text move,
Select tool (options, flip, duplicate, delete, hold to move, double-tap text), erase with undo/redo, reload, PDF, image and backup downloads, and the phone layout.
Set `PW_CORE` (path to playwright-core) and `CHROME` (path to Chromium) if they are not found.
