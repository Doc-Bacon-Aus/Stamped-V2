import * as THREE from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { strToU8, zipSync } from 'three/addons/libs/fflate.module.js';

function toSTL(geometry: THREE.BufferGeometry): Uint8Array<ArrayBuffer> {
  const view = new STLExporter().parse(new THREE.Mesh(geometry), { binary: true });
  return new Uint8Array(view.buffer as ArrayBuffer);
}

/** Download the STL together with its recommended print settings. */
export function exportZip(geometry: THREE.BufferGeometry, settings: string): void {
  const zip = zipSync(
    { 'stamp.stl': toSTL(geometry), 'Print settings.txt': strToU8(settings) },
    { level: 6 },
  );
  const blob = new Blob([zip as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'stamp.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000); // some browsers save it a moment later
}
