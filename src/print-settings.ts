export interface PrintJob {
  width: number;
  height: number;
  shape: string;
  /** Height of the raised design, in mm. */
  depth: number;
  plateThickness: number;
  nozzle: number;
  use: 'wax' | 'ink';
  inverted: boolean;
  /** Some lines are only one nozzle pass wide. */
  fragile: boolean;
  /** Some gaps may close up. */
  narrowGaps: boolean;
  /** Name of the handle in the file, if any. */
  handle: string | null;
}

/** The handle socket, which is all that touches the print bed. */
const SOCKET = 37;

const LAYER_HEIGHT: Record<string, string> = {
  '0.2': '0.08 mm',
  '0.4': '0.12 mm',
  '0.6': '0.2 mm',
  '0.8': '0.24 mm',
};

/** Recommended settings for one stamp, as plain text for the download. */
export function printSettings(job: PrintJob): string {
  const widest = Math.max(job.width, job.height);
  const overhangs = widest > SOCKET;
  const row = (name: string, setting: string) => `  ${name.padEnd(22)}${setting}`;
  const lines = [
    'RECOMMENDED PRINT SETTINGS',
    '',
    'These are starting points for PLA. Names vary a little between slicers.',
    'If you need to adjust something, change one setting at a time.',
    '',
    'YOUR STAMP',
    row('Shape', job.shape),
    row('Size', `${job.width} x ${job.height} mm`),
    row('Design height', `${job.depth} mm`),
    row('Plate thickness', `${job.plateThickness} mm`),
    row('Made for', job.use === 'wax' ? 'Wax' : 'Ink'),
    row('Handle in this file', job.handle ?? 'No'),
    '',
    'POSITION',
    '  Print it the way it opens: socket down, design facing up.',
    '',
    'STAMP SETTINGS',
    row('Nozzle', `${job.nozzle} mm`),
    row('Layer height', LAYER_HEIGHT[String(job.nozzle)] ?? '0.12 mm'),
    row('Wall generator', 'Arachne (handles thin lines better)'),
    row('Walls', '4'),
    row('Infill', overhangs ? '100% (stops a wide stamp from bending)' : '30%'),
    row('Outer wall speed', '30-50 mm/s'),
    row('Minimum layer time', '10-15 seconds'),
    row('Part cooling fan', '100% after the first layer'),
    row('Nozzle temperature', '5-10 C below your usual PLA setting'),
    row(
      'Supports',
      overhangs
        ? 'On, from the build plate only'
        : 'Off',
    ),
    row('Brim', widest > 60 ? 'Yes, 5 mm (helps stop the edges lifting)' : 'Not usually needed'),
    row(
      'Ironing',
      job.inverted
        ? 'Topmost surface only (smooths the broad flat face)'
        : 'Off (it can smear fine raised lines)',
    ),
    '',
  ];

  if (job.handle) {
    lines.push(
      'HANDLE SETTINGS',
      '  The handle is in the same file. Use "Split to objects" in your slicer to',
      '  give it its own settings.',
      row('Layer height', '0.2 mm is fine if you print it separately'),
      row('Walls', '4'),
      row('Infill', '15-20%, or 25-30% if you press hard'),
      row('Supports', 'Off'),
      '',
    );
  }

  lines.push('CHECK BEFORE PRINTING');
  if (overhangs) {
    lines.push(
      '  - The stamp is wider than its socket, so the edges need supports.',
      '    Remove every bit of support from inside the socket afterwards.',
    );
  } else {
    lines.push(
      '  - The roof of the socket prints over a 30 mm gap. If it sags on your',
      '    printer, turn on supports and clear them out of the socket afterwards.',
    );
  }
  if (job.fragile) {
    lines.push(
      '  - Some parts are thin and fragile. Look for them in the sliced preview',
      '    before you print, and handle the finished stamp gently.',
    );
  }
  if (job.narrowGaps) lines.push('  - Some narrow gaps may close up.');
  lines.push('  - Use dry filament. Damp filament leaves strings and blobs.', '');

  lines.push(
    'FINISHING AND USE',
    '  - Lightly sand the face with fine sandpaper on a flat surface.',
    '  - The notch on the back marks the top of your design.',
  );
  if (job.use === 'wax') {
    lines.push(
      '  - Let the wax thicken for a few seconds before you press. PLA starts to',
      '    soften at about 60 C, so never hold the stamp near a flame.',
      '  - Let the wax set before you lift the stamp off.',
    );
  } else {
    lines.push('  - Dab the ink on thinly and evenly, then test it on scrap paper.');
  }
  lines.push(
    '',
    'CREDITS',
    '  Original stamp tool (Stamped by szabadkai):',
    '  https://szabadkai.github.io/stamped/',
    '  Original print file (Stamp with interchangeable designs by A.E.W.P.M., @tyluo):',
    '  https://makerworld.com/en/models/936935-stamp-with-interchangeable-designs',
    '',
    'COPYRIGHT',
    '  The original tool and the original stamp and handle models are copyright',
    '  of their creators. Everything else is copyright 2027 Bacon Designs and is',
    '  free for non-commercial use under CC BY-NC-SA 4.0:',
    '  https://creativecommons.org/licenses/by-nc-sa/4.0/',
  );
  return lines.join('\r\n') + '\r\n';
}
