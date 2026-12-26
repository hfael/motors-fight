import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PropKind } from '../core/scenery';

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

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides);
const blob = (r: number) => new THREE.IcosahedronGeometry(r, 1);

export const MODELS: Record<PropKind, () => THREE.BufferGeometry> = {
  // Pin parasol, comme autour du Paul-Ricard.
  tree: () => merge([
    part(cylinder(3, 5, 70), 0x6b4a33, 0, 35),
    part(blob(30), 0x3c5f2d, 0, 78, 0, [1.15, 0.5, 1.15]),
    part(blob(22), 0x4c7437, 14, 88, 8, [1.1, 0.5, 1.1]),
    part(blob(20), 0x456b33, -15, 86, -8, [1.1, 0.55, 1.1]),
  ]),
  fir: () => merge([
    part(cylinder(3, 4, 18), 0x5c4433, 0, 9),
    part(new THREE.ConeGeometry(27, 46, 8), 0x2c4f36, 0, 38),
    part(new THREE.ConeGeometry(21, 40, 8), 0x33593c, 0, 60),
    part(new THREE.ConeGeometry(14, 34, 8), 0x3b6444, 0, 82),
  ]),
  palm: () => merge([
    part(cylinder(2.5, 4, 90), 0x8a6a48, 0, 45),
    ...Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * Math.PI * 2;
      return part(new THREE.ConeGeometry(6, 44, 3), i % 2 ? 0x4f8a3f : 0x3f7736, Math.cos(a) * 19, 86, Math.sin(a) * 19, [1, 1, 0.3], [0, -a, -Math.PI / 2 - 0.45]);
    }),
  ]),
  bush: () => merge([
    part(blob(13), 0x50703a, 0, 7, 0, [1.1, 0.8, 1]),
    part(blob(9), 0x628548, 9, 6, 6),
    part(blob(8), 0x466434, -9, 5, -5),
  ]),
  rock: () => merge([
    part(new THREE.DodecahedronGeometry(14), 0xa09a8c, 0, 5, 0, [1.1, 0.7, 0.9]),
    part(new THREE.DodecahedronGeometry(7), 0x8c877b, 13, 3, 6),
  ]),
  house: () => merge([
    part(box(110, 48, 74), 0xf0e2c8, 0, 24),
    part(cylinder(0.1, 1, 1, 4), 0xbf6444, 0, 62, 0, [88, 30, 60], [0, Math.PI / 4, 0]),
    part(box(14, 26, 2), 0x6a4b36, 0, 13, 38),
    ...[-36, 36].map((x) => part(box(18, 16, 2), 0x5d86a0, x, 28, 38)),
    ...[-36, 0, 36].map((x) => part(box(18, 16, 2), 0x5d86a0, x, 28, -38)),
  ]),
  parasol: () => merge([
    part(cylinder(0.8, 0.8, 28, 5), 0xeeeeee, 0, 14),
    part(new THREE.ConeGeometry(18, 9, 10), 0xffffff, 0, 29),
    part(box(26, 1.5, 9), 0xffffff, 6, 1, 14),
  ]),
  boat: () => merge([
    part(box(56, 9, 22), 0xffffff, 0, 4),
    part(new THREE.ConeGeometry(11, 22, 4), 0xffffff, 38, 4, 0, [1, 1, 0.6], [Math.PI / 4, 0, -Math.PI / 2]),
    part(box(22, 10, 15), 0xdce6ec, -4, 13),
    part(cylinder(0.8, 0.8, 80, 5), 0xd9d4c8, 6, 45),
    part(new THREE.ConeGeometry(20, 66, 3), 0xfdfdf8, -6, 50, 0, [1, 1, 0.05]),
  ]),
  warehouse: () => merge([
    part(box(256, 74, 136), 0xc9ced2, 0, 37),
    part(cylinder(1, 1, 1, 3), 0x7d8b95, 0, 80, 0, [26, 262, 82], [0, 0, Math.PI / 2]),
    ...[-80, 0, 80].map((x) => part(box(40, 46, 2), 0x55616b, x, 23, 69)),
    ...[-80, 0, 80].map((x) => part(box(40, 46, 2), 0x55616b, x, 23, -69)),
    part(box(258, 6, 138), 0xb8412f, 0, 66),
  ]),
  container: () => merge([
    part(box(88, 34, 36), 0xffffff, 0, 17),
    ...Array.from({ length: 9 }, (_, i) => part(box(3, 30, 37.5), 0xd0d0d0, -40 + i * 10, 17)),
  ]),
  tank: () => merge([
    part(cylinder(52, 52, 84, 24), 0xe3e6e8, 0, 42),
    part(new THREE.ConeGeometry(53, 14, 24), 0xc4cacd, 0, 91),
    part(new THREE.TorusGeometry(53, 1.4, 5, 24), 0x7d868c, 0, 80, 0, [1, 1, 1], [Math.PI / 2, 0, 0]),
    part(box(4, 84, 8), 0x7d868c, 54, 42),
  ]),
  pallet: () => merge([
    part(box(30, 4, 30), 0x9b7446, 0, 2),
    part(box(26, 18, 26), 0xc9a26c, 0, 13),
  ]),
  tires: () => merge([0, 1, 2].map((i) => part(new THREE.TorusGeometry(8.5, 4.4, 7, 14), i === 1 ? 0xe8e8e8 : 0x1c1d1f, 0, 4 + i * 7, 0, [1, 1, 0.85], [Math.PI / 2, 0, 0]))),
};

/** Teintes par variante, multipliées par la couleur des pièces. */
export const TINTS: Partial<Record<PropKind, number[]>> = {
  container: [0xc2503f, 0x2f6f9e, 0xdba23c, 0x4c8a5a],
  parasol: [0xe0574a, 0xf4c542, 0x3f8fc4, 0xffffff],
  boat: [0xffffff, 0xfff3dc, 0xe6f1f7, 0xffffff],
  tree: [0xffffff, 0xe8f0d8, 0xd6e6cc, 0xfff6e0],
  fir: [0xffffff, 0xe0f0e4, 0xd0e4dc, 0xf0f4dc],
  house: [0xffffff, 0xfff0e0, 0xf3e6d8, 0xffe9d2],
  warehouse: [0xffffff, 0xe4ebf0, 0xf2ebdf, 0xdfe6e0],
  bush: [0xffffff, 0xf0f0d0, 0xe0f0d8, 0xffffff],
};
