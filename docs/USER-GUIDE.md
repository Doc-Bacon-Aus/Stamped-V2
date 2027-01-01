# User guide

- [Choosing an image](#choosing-an-image)
- [The preview](#the-preview)
- [Basic settings](#basic-settings)
- [Advanced settings](#advanced-settings)
- [Messages and colours](#messages-and-colours)
- [Common questions](#common-questions)

## Choosing an image

Simple, bold artwork with no fine detail makes the best stamp.

**SVG** gives the sharpest result.
- Dark fills and lines become the design. White and very pale areas are left out.
- If the whole image is white, all of it is used.
- Convert any text to outlines or paths first. Live text in an SVG is ignored.

**JPG, PNG, GIF, WebP and BMP** are traced into outlines.
- The background is worked out from the edges of the image, so dark on light, light on dark and transparent images all work.
- If parts are missing or the image looks blotchy, move the **Threshold** slider.
- Photos rarely work well. Turn them into a black and white drawing first.

## The preview

- **Move something:** drag the image or a line of text. Green lines show the middle of the stamp. They brighten, and the
  item snaps into place, when it is centred.
- **Turn the view:** drag anywhere else. Scroll to zoom.
- **TOP arrow:** shows where the notch on the back lines up. It doesn't print.
- The design looks back to front. That is right: it reads correctly once stamped.

**Undo** (or Ctrl+Z) takes back the last change. **Reset** returns every setting to its default but keeps your image.
You can type an exact number beside any slider.

## Basic settings

| Setting | Range | Default | What it does |
|---|---|---|---|
| Wax / Ink | | Wax | Sets the depth and outer rim to suit each use |
| Shape | Round, square, hexagon, octagon | Round | The outline of the stamp |
| Width, Height | 37–60 mm | 37 mm | Up to 120 mm in Advanced. A hexagon is at least 43 mm wide |
| Keep shape regular | | On | Turn off for ovals and rectangles |
| Corner radius | 0–30 mm | 4 mm | Squares and rectangles only |
| Invert | No, Yes, Image Only | No | See below |
| Image size | 10–250% | 100% | 100% is the largest that fits |
| Threshold | 1–99% | Automatic | Traced images only |
| Border style | Eight patterns | None | Each pattern has its own thickness, size and spacing |
| Top, Middle, Bottom | | Empty | Your text |
| Font, Text size | 2–15 mm | 5 mm | Size is the height of a capital letter. Each line can have its own |
| Add a handle | None, 1, 2 | None | Stands a handle beside the stamp in the same file |
| Depth | 0.8–5 mm | 1.2 mm | How far the design stands up |
| Widen parts that are too thin | | Off | Thickens lines just enough to print |

**Invert** has three options:
- **No:** the image, text and border are raised.
- **Yes:** they are all cut into a raised face.
- **Image Only:** the image is cut in, and the text and border stay raised.

In wax, anything cut into the stamp comes out raised.

## Advanced settings

| Setting | Range | Default | What it does |
|---|---|---|---|
| Set plate thickness for me | | On | Thickens stamps over 60 mm so the edges don't bend |
| Plate thickness | 2.5–8 mm | 2.5 mm | Moving it turns the setting above off |
| Show alignment notch | | On | The orange arrow |
| Image rotation | ±180° | 0° | Turns only the image |
| Smoothing | 0–8 px | 1 px | Softens rough edges in traced images |
| Line thickness: add | −0.6 to 1.5 mm | 0 mm | Thickens or thins the lines in the image |
| Remove specks under | 0–3 mm | 0 mm | Drops small separate marks |
| Fix filled-in holes | | Off | For SVGs where the middle of an O is filled in |
| Mirror for stamping | | On | Turn off only if your image is already back to front |
| Gap to stamp edge | 0.4–8 mm | 1 mm | Space outside the border |
| Gap between parts | 0.6–8 mm | 1 mm | Space between border, text and image |
| Letter spacing: add | 0–6 mm | 0 mm | Use it if letters touch |
| Text boldness: add | 0–1 mm | 0.2 mm | Thickens letters without making them taller |
| Slide text around edge | ±180° | 0° | Moves the top and bottom text |
| Chamfer | 0–2 mm | 0.5 mm | A sloped base that strengthens thin lines |
| Bevel the outer rim | | On for wax | Helps the stamp lift out cleanly |
| Nozzle size | 0.2, 0.4, 0.6, 0.8 mm | 0.4 mm | Decides what counts as too thin |
| Highlight detail that may not print | | On | The colours below |

Settings changed in Advanced still apply in Basic. A note tells you when that is happening.

## Messages and colours

| Colour | Meaning | Can I download? |
|---|---|---|
| Red | Too thin for your nozzle to print | Not until it's fixed |
| Yellow | Thin and fragile, but should print | Yes |
| Purple | A narrow gap that may close up | Yes |

**Fix it for me** appears when the problem can be fixed automatically. It shrinks text that hangs over the edge and
widens thin parts.

## Common questions

**Why is the smallest stamp 37 mm?**
That is the size of the socket the handle fits into.

**Why does a letter show as a question mark?**
The font doesn't have that letter. For accented letters such as é, use Optimer. The other fonts have only plain
English letters, numbers and common punctuation.

**My SVG is empty or has parts missing.**
Text needs converting to outlines. Embedded photos and effects such as filters, masks and dashed lines aren't read.
Parts drawn in white or a very pale colour are left out on purpose.

**Does my image get uploaded anywhere?**
No. The page makes no outside connections once it has loaded. Only your light or dark theme and your Basic or Advanced
choice are remembered, in your own browser.

**Can I save a design and come back to it?**
Not yet. Keep your image and note the settings you changed.

**Can I sell stamps I make with this?**
This project is for non-commercial use, and the original tool, stamp and handles have their own owners. See
[NOTICE](../NOTICE.md).
