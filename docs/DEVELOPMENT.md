# Development guide

You need [Node.js](https://nodejs.org) 22 or later.

| Command | Does |
|---|---|
| `npm install` | Installs the tools |
| `npm run dev` | Runs the page locally and reloads it as you edit |
| `npm run lint` | Checks the code for mistakes |
| `npm run build` | Checks the types, then builds `dist/index.html` |

The build is one self-contained file. The stamp base, handles, fonts and geometry engine are all inside it, so it works
when double-clicked as well as from a web host.

## How a stamp is made

1. `main.ts` reads the controls.
2. `image-tracer.ts` or `svg-art.ts` turns the image into flat outlines.
3. `borders.ts` and `legend.ts` lay out the border and text.
4. `stamp-builder.ts` combines them into one flat design, checks it can be printed, and raises it into layers.
5. `viewer.ts` draws the layers as they are, which is quick.
6. On download, the layers and body are fused into one watertight solid, which is slower. `exporter.ts` zips it with the
   text from `print-settings.ts`.

## Files

| File | Holds |
|---|---|
| `src/main.ts` | Controls, undo, reset and messages |
| `src/stamp-builder.ts` | All the solid geometry and the print checks |
| `src/svg-art.ts` | Reading SVG fills, lines and colours |
| `src/image-tracer.ts` | Tracing flat images and finding their background |
| `src/outline.ts`, `src/outline-path.ts` | Stamp shapes, and following their edges |
| `src/borders.ts` | Border patterns |
| `src/legend.ts`, `src/font.ts` | Text layout and fonts |
| `src/handles.ts` | Loading the handles and standing one beside the stamp |
| `src/stl-loader.ts`, `src/gunzip.ts` | Loading the stamp base |
| `src/viewer.ts` | The 3D preview and dragging |
| `src/help.ts` | The text behind each (i) button |
| `src/print-settings.ts` | The print settings text file |
| `src/exporter.ts` | The zip download |
| `src/assets/` | The original stamp base, and compact copies of the handles |
| `scripts/pack-handle.mjs` | Makes those compact copies from a full-size STL |

## Rules to keep

- **Never change the socket.** Everything below `SOCKET_CUT` in `stamp-builder.ts` comes straight from the original
  model. Handles stop fitting if it moves.
- **Free what you allocate.** Manifold objects live outside JavaScript's memory. Wrap them in `s.keep(...)` so the
  `Scope` frees them.
- **Units are millimetres.** The preview has Y up. Exports are turned so that Z is up, as slicers expect.
- **Lay out the way it reads.** The design is mirrored once, at the end.
- **Keep it offline.** Nothing may be loaded from another site.

## Common changes

**Add a font:** convert it to a three.js `.typeface.json`, put it in `src/fonts`, and add it to both lists in
`src/font.ts`. Add its licence and credit to `src/fonts/ATTRIBUTION.md`.

**Add a border:** add an entry to `BORDER_STYLES` in `src/borders.ts` with its slider ranges, then draw it in
`patternedBorder`.

**Add a setting:** add the control to `index.html`, its explanation to `src/help.ts`, and read it in
`readDesignParams` in `src/main.ts`. Undo and Reset pick it up by themselves.

**Add a handle:** run `node scripts/pack-handle.mjs handle.stl src/assets/handle-3.bin`, add it to `URLS` in
`src/handles.ts`, and add an option to the `handle` list in `index.html`.

## Before you open a pull request

There are no automated tests in the repository yet, so please check by hand:

- an SVG and a photo both load
- each shape works, at 37 mm and at 120 mm
- the downloaded STL opens in your slicer without errors
- the handle socket looks the same as before

## Publishing

`.github/workflows/deploy.yml` builds and publishes every push to `main`. In the repository settings, **Pages > Source**
must be set to **GitHub Actions**. `check.yml` lints and builds each pull request.
