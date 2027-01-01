# Printing guide

These are starting points for PLA. The **Print settings.txt** in your download is matched to your stamp, so use that
first if the two differ.

## Before you slice

- Print the stamp the way it opens: **socket down, design facing up**.
- If you added a handle, use **Split to objects** in your slicer to give it its own settings.
- Look through the sliced preview for missing lines. If a line isn't there, it won't print.

## Stamp settings

| Setting | Use |
|---|---|
| Layer height | 0.12 mm with a 0.4 mm nozzle (0.08 mm for 0.2, 0.2 mm for 0.6, 0.24 mm for 0.8) |
| Wall generator | Arachne, which handles thin lines better |
| Walls | 4 |
| Infill | 30% for a 37 mm stamp, 100% for anything wider |
| Outer wall speed | 30–50 mm/s |
| Minimum layer time | 10–15 seconds |
| Cooling fan | 100% after the first layer |
| Nozzle temperature | 5–10 °C below your usual PLA setting |
| Supports | Off at 37 mm. On for anything wider, from the build plate only |
| Brim | 5 mm for stamps over 60 mm |
| Ironing | Off, except on the top surface of inverted stamps |

A 0.2 mm nozzle gives noticeably finer detail. Set **Nozzle size** in Advanced to match, so the checks are right.

## Handle settings

| Setting | Use |
|---|---|
| Layer height | 0.2 mm is fine if you print it separately |
| Walls | 4 |
| Infill | 15–20%, or 25–30% if you press hard |
| Supports | Off |

## Finishing

1. Remove every bit of support from inside the socket, or the handle won't fit.
2. Rub the face lightly on fine sandpaper laid on a flat surface.
3. Twist on the handle. The notch on the back marks the top of your design.

## Using it

**Wax:** let the wax thicken for a few seconds before you press, then let it set before you lift the stamp. PLA starts to
soften at about 60 °C, so never hold the stamp near a flame.

**Ink:** dab it on thinly and evenly, and test on scrap paper first.

## If something goes wrong

Change one setting at a time.

| Problem | Try |
|---|---|
| Stringing or blobs | Dry the filament, lower the temperature, and slow down |
| Lines missing | Turn on **Widen parts that are too thin**, or make the design bigger |
| Letters run together | Add letter spacing, or use bigger text |
| Fine lines break off | Increase **Line thickness** or **Chamfer**, or reduce the depth |
| The roof of the socket sags | Turn on supports |
| Edges lift off the bed | Add a brim and clean the bed |
| Edges of a wide stamp press too lightly | Use 100% infill and a thicker plate |
| The handle is too tight | Clear out any support, then lightly sand the plug |
| The stamp sticks in the wax | Let the wax set for longer, and keep **Bevel the outer rim** on |
