# Stamped V2

Design a wax seal or ink stamp in your browser, then download it ready to 3D print. The stamp heads twist onto a
reusable handle, so one handle fits every design you make.

**[Open the stamp maker](https://doc-bacon-aus.github.io/Stamped-V2/)**

![The stamp maker, showing a stamp with a pine tree, laurel border and text](docs/images/screenshot.png)

- **Free and private.** Everything happens in your browser. Your images are never uploaded.
- **Nothing to install.** Once the page has loaded, it works without an internet connection.
- **Made to print.** It warns you about parts your nozzle can't print, and can fix most of them for you.

![Four example stamps: round with a vine, hexagon with a double line, octagon with a rope, and an inverted square](docs/images/examples.png)

## Make a stamp

1. **Choose Wax or Ink.** This sets a good starting depth.
2. **Upload an image**, or just use text and a border. SVG is best. JPG, PNG, GIF, WebP and BMP also work.
3. **Pick a shape, size and border**, and add text if you like.
4. **Drag** the image or text to move it. Bright green lines show when it is centred.
5. **Add a handle** if you don't already have one.
6. **Download.** You get a zip with the STL and print settings suited to your stamp.

Every setting has an **(i)** button that explains it. There is more in the [user guide](docs/USER-GUIDE.md).

## Print it

Print the stamp the way it opens: socket down, design facing up. The text file in your download has settings chosen for
that stamp. See the [printing guide](docs/PRINTING.md) for more, including what to do when a print goes wrong.

## What it can do

| | |
|---|---|
| **Shapes** | Round or oval, square or rectangle, hexagon, octagon |
| **Sizes** | From 37 mm up to 60 mm in Basic, or 120 mm in Advanced |
| **Borders** | Line, double line, dashes, dots, wavy line, rope, vine, laurel wreath |
| **Text** | Top, middle and bottom lines, in ten fonts |
| **Invert** | Cut the whole design into the face, or just the image |
| **Handles** | Two to choose from, added to the same file |
| **Print checks** | Marks thin parts and narrow gaps, and blocks downloads that are too thin to print |

See the [changelog](CHANGELOG.md) for what is different from the original.

## Will it fit my handle?

It is made for the handles from
[Stamp with interchangeable designs](https://makerworld.com/en/models/936935-stamp-with-interchangeable-designs).
The socket is copied from that model and never changes, whatever shape or size you choose. The whole base is turned 15°
so that the notch on the back marks the top of your design.

## Browser support

It is tested in Chrome on Windows. Recent versions of Edge, Firefox and Safari (16.4 or later) should also work. A
computer is easiest, as the controls and preview are a tight fit on a phone.

## Run it yourself

```
npm install
npm run dev
```

`npm run build` makes one self-contained page, `dist/index.html`. Double-click it, or put it on any web host.
The [development guide](docs/DEVELOPMENT.md) explains how the code works.

## Contributing

Bug reports, ideas and fixes are welcome. Please read [CONTRIBUTING](CONTRIBUTING.md) first.

## Credits

- **Original tool:** [Stamped](https://szabadkai.github.io/stamped/) by szabadkai
  ([source](https://github.com/szabadkai/stamped))
- **Original stamp and handles:**
  [Stamp with interchangeable designs](https://makerworld.com/en/models/936935-stamp-with-interchangeable-designs)
  by A.E.W.P.M. (@tyluo)
- **Fonts:** see [`src/fonts/ATTRIBUTION.md`](src/fonts/ATTRIBUTION.md)
- **Built with:** [three.js](https://threejs.org) and [Manifold](https://github.com/elalish/manifold)

## Copyright and licence

Stamped V2 is an independent project, made with szabadkai's blessing. Thank you!

The original tool, stamp and handles are the copyright of their creators. Everything else is © 2027 Bacon Designs, free
for non-commercial use under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). If you build on it,
credit Bacon Designs and share your version under the same licence. See [NOTICE](NOTICE.md) for who made what.
