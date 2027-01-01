import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import baseUrl from './assets/stamp-base.stl?url';

/** The alignment notch on the back of the original base sits 15° anticlockwise
 * of the top of the design. Turning the whole base puts it at the true top. */
const NOTCH_CORRECTION = (-15 * Math.PI) / 180;

export async function loadBaseSTL(): Promise<THREE.BufferGeometry> {
  const loader = new STLLoader();
  const response = await fetch(baseUrl);
  const buffer = await response.arrayBuffer();
  const geometry = loader.parse(buffer);
  geometry.rotateX(Math.PI); // Flip so stamping surface faces up (+Y)
  geometry.rotateY(NOTCH_CORRECTION);
  geometry.computeBoundingBox();
  geometry.computeVertexNormals();
  return geometry;
}
