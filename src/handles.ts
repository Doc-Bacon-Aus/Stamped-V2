import * as THREE from 'three';
import { fetchGzipped } from './gunzip.ts';
import handle1Url from './assets/handle-1.bin?url';
import handle2Url from './assets/handle-2.bin?url';

const URLS: Record<string, string> = { '1': handle1Url, '2': handle2Url };
const cache = new Map<string, THREE.BufferGeometry>();

/** Space left between the stamp and the handle on the print bed, in mm. */
const BED_GAP = 8;

/** Load a handle standing upright on its plug: Z up, bottom at 0.
 * See scripts/pack-handle.mjs for the file format. */
export async function loadHandle(id: string): Promise<THREE.BufferGeometry> {
  const cached = cache.get(id);
  if (cached) return cached;
  const buffer = await fetchGzipped(URLS[id]);

  const [vertexCount, triangleCount] = new Uint32Array(buffer, 0, 2);
  const box = new Float32Array(buffer, 8, 6); // min xyz, then size xyz
  const coords = new Uint16Array(buffer, 32, vertexCount * 3);
  const indexStart = Math.ceil((32 + coords.byteLength) / 4) * 4;
  const indices = new Uint32Array(buffer, indexStart, triangleCount * 3);

  const positions = new Float32Array(indices.length * 3);
  indices.forEach((v, i) => {
    for (let k = 0; k < 3; k++) {
      positions[i * 3 + k] = box[k] + (coords[v * 3 + k] / 65535) * box[3 + k];
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  cache.set(id, geometry);
  return geometry;
}

/** How far to the side of the stamp's centre the handle stands. */
export function handleOffset(handle: THREE.BufferGeometry, stampWidth: number): number {
  return stampWidth / 2 + BED_GAP - handle.boundingBox!.min.x;
}

/** One geometry holding the stamp and a handle standing beside it. */
export function withHandle(
  stamp: THREE.BufferGeometry,
  handle: THREE.BufferGeometry,
  stampWidth: number,
): THREE.BufferGeometry {
  const a = stamp.getAttribute('position').array;
  const b = handle.getAttribute('position').array;
  const positions = new Float32Array(a.length + b.length);
  positions.set(a);
  positions.set(b, a.length);
  const shift = handleOffset(handle, stampWidth);
  for (let i = a.length; i < positions.length; i += 3) positions[i] += shift;
  const both = new THREE.BufferGeometry();
  both.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  both.computeVertexNormals();
  return both;
}
