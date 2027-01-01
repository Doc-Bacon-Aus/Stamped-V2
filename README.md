# Stamped (modified)

3D stamp generator, modified from [szabadkai/stamped](https://github.com/szabadkai/stamped).
Upload an image, adjust it, and download an STL to print.

## Changes from the original
- **Invert**: cut the image out of a raised panel, or raise the whole face and cut out everything.
- **Flat images**: JPG, PNG, GIF, WebP and BMP are traced into outlines, with threshold and smoothing
  sliders. Animated GIFs use one frame.
- **Stamp shape and size**: round/oval, square/rectangle, hexagon or octagon, 15–120 mm,
  with adjustable plate thickness. The handle socket is never altered, so existing handles fit.
- **Border shapes**: round/oval, square/rectangle, hexagon, octagon, or matching the stamp edge.
  Border text follows the shape.
- The socket is turned 15° so the alignment notch on the back sits at the true top of the design.
  An orange marker shows it in the preview only.
- The exported STL is a single watertight solid.
- "Flip hole winding" did nothing in the original; it now uses the even-odd rule for holes.
- SVGs whose viewBox doesn't start at 0,0 are centred correctly.

## Develop
```
npm install
npm run dev
npm run build
```
The build is one self-contained file, `dist/index.html`. It works by double-clicking it or on any web host.

## Publish on GitHub Pages
The workflow in `.github/workflows/deploy.yml` builds and publishes each push to `main`.
In the repository: Settings > Pages > Source: **GitHub Actions**, and enable workflows on the Actions tab.

## Code
- `src/stamp-builder.ts`: all solid geometry (body, relief, invert, border)
- `src/outline.ts`: shape outlines
- `src/image-tracer.ts`: turns flat images into outlines
- `src/legend.ts`: text along an outline
- `src/main.ts`, `src/viewer.ts`: controls and 3D preview
- `src/assets/stamp-base.stl`: original 37 mm base with the handle socket

The original repository has no licence, so its author keeps all rights to the original code and base model.
