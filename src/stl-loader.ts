import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { fetchGzipped } from './gunzip.ts';
import baseUrl from './assets/stamp-base.stl?gzip';

/** The alignment notch on the back of the original base sits 15° anticlockwise
 * of the top of the design. Turning the whole base puts it at the true top. */
const NOTCH_CORRECTION = (-15 * Math.PI) / 180;

export async function loadBaseSTL(): Promise<THREE.BufferGeometry> {
  const loader = new STLLoader();
  const geometry = loader.parse(await fetchGzipped(baseUrl));
  geometry.rotateX(Math.PI); // Flip so stamping surface faces up (+Y)
  geometry.rotateY(NOTCH_CORRECTION);
  geometry.computeBoundingBox();
  geometry.computeVertexNormals();
  return geometry;
}
