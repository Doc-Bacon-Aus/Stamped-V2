/** Explanations shown by the (i) buttons, keyed by control id. */
const HELP: Record<string, string> = {
  'use-wax': 'Sets a good starting point for each use.\nWax: a shallower design with a bevelled rim, so the stamp lifts out cleanly.\nInk: a deeper design, so only the raised parts touch the paper.',
  'stamp-shape': 'The outline of the stamp. Every shape is at least big enough to cover the handle socket, which is 37 mm across.',
  'stamp-width': 'How wide the stamp is. Basic goes up to 60 mm and Advanced up to 120 mm. The handle socket never changes size.',
  'stamp-height': 'How tall the stamp is, from top to bottom. Basic goes up to 60 mm and Advanced up to 120 mm. The handle socket never changes size.',
  'stamp-lock': 'Keeps the shape even, such as a circle instead of an oval. Untick it to set the width and height separately.',
  'stamp-corner': 'How rounded the corners are. 0 mm gives sharp corners.',
  'auto-thickness': 'Makes the plate thicker as the stamp gets wider than 60 mm, so the edges do not bend when you press. Moving the Plate thickness slider turns this off.',
  'stamp-thickness': 'How thick the stamp is behind the design. Wide stamps need a thicker plate, or the edges bend and press too lightly.',
  'notch-marker': 'Shows an orange arrow where the notch on the back of the stamp lines up, so you know which way is up. It is only in the preview and does not print.',
  invert: 'No: the image, text and border are raised.\nYes: the image, text and border are cut into a raised face.\nImage Only: the image is cut in, but the text and border stay raised.\n\nIn wax, parts that are cut in come out raised.',
  'image-size': '100% is the largest size that fits inside the border and text. Anything larger is trimmed at the border or edge.',
  'image-rotation': 'Turns the image. The border and text stay where they are.',
  threshold: 'How strongly something must stand out from the background to be included. Lower it to pick up faint areas. Raise it to leave them out.',
  smoothing: 'Softens rough edges and speckles in a photo or scan. Too much loses fine detail.',
  thicken: 'Makes every line in the image thicker by this much, or thinner if you go below 0.',
  'min-speck': 'Removes separate dots and marks smaller than this. Useful for scans and photos.',
  'fix-holes': 'Try this if holes in an SVG image are filled in, such as the middle of an O.',
  mirror: 'Flips the design so that it reads correctly once stamped. Leave it on unless your image is already back to front.',
  'border-style': 'The pattern around the edge. It always follows the shape of the stamp.',
  'border-thickness': 'How thick the border line is. Thicker lines are stronger but leave less room for the image.',
  'border-size': 'How big each part of the pattern is. Bigger patterns print more clearly but leave less room for the image.',
  'border-spacing': 'How often the pattern repeats. It is adjusted slightly so that the pattern joins up neatly.',
  'edge-gap': 'The space between the edge of the stamp and the border. With no border, it is the space around the text and image.',
  gap: 'The space between the border, the text and the image.',
  'text-top': 'Follows the top edge of the stamp. Drag it in the preview to move it.',
  'text-middle': 'Runs straight across the middle. It clears a strip through any image behind it. Drag it in the preview to move it.',
  'text-bottom': 'Follows the bottom edge of the stamp. Drag it in the preview to move it.',
  font: 'The font for all three lines, unless you choose a different one for a line below.',
  'text-size': 'The height of a capital letter. If letters show yellow, their lines are thin and fragile, so make the text bigger.',
  'per-line': 'Gives each line of text its own font and size. 100% is the same as the Text size above.',
  'text-spacing': 'Adds space between the letters. Use it if letters are touching or hard to read.',
  'text-boldness': 'Makes the lines in the letters thicker, without making the letters taller.',
  'text-angle': 'Moves the top and bottom text around the edge, in opposite directions. The middle line does not move.',
  handle: 'Adds a handle to the same STL, standing beside the stamp. Once printed, it twists into the socket on the back. To give it different print settings, use "Split to objects" in your slicer.',
  depth: 'How far the design stands up from the plate. Try about 1.2 mm for wax and 2 mm for ink. Tall, thin lines break more easily.',
  'auto-fix': 'Widens lines that are too thin for your nozzle, just enough to print. Anything that still cannot print is removed.',
  chamfer: 'Adds a sloped base around raised parts, like a small ramp. It makes thin lines stronger.',
  'rim-bevel': 'Takes the sharp edge off the outer rim, so the stamp lifts out of wax cleanly. You will only see a difference when the design reaches the edge, such as with Invert.',
  nozzle: 'The size of the nozzle on your printer. Most printers come with 0.4 mm. It decides which parts are marked as too thin.',
  'show-warnings': 'Colours the parts that may not print well.\nRed: too thin to print. You cannot download until it is fixed.\nYellow: thin and fragile, but should print.\nPurple: a narrow gap that may close up.',
};

/** Add an (i) button beside each control's label, sharing one tooltip. */
export function attachHelp(): void {
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.id = 'tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.appendChild(tip);
  let owner: HTMLButtonElement | null = null;

  const hide = () => {
    owner?.removeAttribute('aria-describedby');
    owner = null;
    tip.hidden = true;
  };
  const show = (button: HTMLButtonElement, text: string) => {
    hide();
    owner = button;
    button.setAttribute('aria-describedby', tip.id);
    tip.textContent = text;
    tip.hidden = false;
    const at = button.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const left = Math.min(at.left, window.innerWidth - size.width - 8);
    const below = at.bottom + 6;
    const top = below + size.height > window.innerHeight ? at.top - size.height - 6 : below;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${Math.max(8, top)}px`;
  };

  for (const [id, text] of Object.entries(HELP)) {
    const anchor =
      document.querySelector<HTMLElement>(`[data-help="${id}"]`) ??
      document.querySelector<HTMLElement>(`label[for="${id}"]`);
    if (!anchor) throw new Error(`No label for help on #${id}`);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'info-btn';
    button.textContent = 'i';
    button.setAttribute('aria-label', `About ${anchor.textContent?.trim() || 'this setting'}`);
    button.addEventListener('mouseenter', () => show(button, text));
    button.addEventListener('mouseleave', hide);
    button.addEventListener('focus', () => show(button, text));
    button.addEventListener('blur', hide);
    button.addEventListener('click', () => show(button, text)); // touch screens
    anchor.after(button);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  document.querySelector('.sidebar')?.addEventListener('scroll', hide, { passive: true });
}
