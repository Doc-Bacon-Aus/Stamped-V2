// Shrinks a large handle STL into the compact file the page embeds.
//   node scripts/pack-handle.mjs <input.stl> <output.bin> [tolerance mm]
// Output (little-endian): vertex count, triangle count, min xyz, size xyz
// (float32), then uint16 positions and uint32 indices, all gzipped. Z is up.
import fs from 'node:fs';
import zlib from 'node:zlib';
import initManifold from 'manifold-3d';

const [, , input, output, tolerance = '0.01'] = process.argv;
const wasm = await initManifold();
wasm.setup();

const stl = fs.readFileSync(input);
const count = stl.readUInt32LE(80);
const index = new Map();
const points = [];
const tris = new Uint32Array(count * 3);
for (let i = 0; i < count; i++) {
  for (let k = 0; k < 3; k++) {
    const o = 84 + i * 50 + 12 + k * 12;
    const key = stl.toString('latin1', o, o + 12);
    let v = index.get(key);
    if (v === undefined) {
      v = points.length / 3;
      index.set(key, v);
      // The originals stand on their plug with Y up.
      points.push(stl.readFloatLE(o), -stl.readFloatLE(o + 8), stl.readFloatLE(o + 4));
    }
    tris[i * 3 + k] = v;
  }
}
const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(points), triVerts: tris });
const original = new wasm.Manifold(mesh);
const small = original.simplify(Number(tolerance));
const out = small.getMesh();
const { min, max } = small.boundingBox();
const size = max.map((v, i) => v - min[i]);

const verts = out.vertProperties.length / out.numProp;
const head = Buffer.alloc(32);
head.writeUInt32LE(verts, 0);
head.writeUInt32LE(out.triVerts.length / 3, 4);
min.forEach((v, i) => head.writeFloatLE(v, 8 + i * 4));
size.forEach((v, i) => head.writeFloatLE(v, 20 + i * 4));
const coords = new Uint16Array(verts * 3);
for (let i = 0; i < verts; i++) {
  for (let k = 0; k < 3; k++) {
    coords[i * 3 + k] = Math.round(((out.vertProperties[i * out.numProp + k] - min[k]) / size[k]) * 65535);
  }
}
// Keep the indices on a 4-byte boundary.
const padding = Buffer.alloc((4 - (coords.byteLength % 4)) % 4);
fs.writeFileSync(
  output,
  zlib.gzipSync(
    Buffer.concat([
      head,
      Buffer.from(coords.buffer),
      padding,
      Buffer.from(out.triVerts.buffer, out.triVerts.byteOffset, out.triVerts.byteLength),
    ]),
    { level: 9 },
  ),
);

const added = small.subtract(original).volume();
const removed = original.subtract(small).volume();
console.log(
  `${output}: ${count} -> ${out.triVerts.length / 3} triangles, ${(fs.statSync(output).size / 1024).toFixed(0)} KB,`,
  `volume ${original.volume().toFixed(2)} -> ${small.volume().toFixed(2)} mm3,`,
  `average surface error ${((added + removed) / original.surfaceArea()).toFixed(5)} mm, status ${original.status()}`,
);
