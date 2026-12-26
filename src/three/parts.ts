import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Une pièce colorée. Les pièces d'un modèle sont fusionnées pour être dessinées en une fois. */
export function part(geometry: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, scale: [number, number, number] = [1, 1, 1], rotation: [number, number, number] = [0, 0, 0]): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale)));
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;
