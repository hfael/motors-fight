import * as THREE from 'three';
import type { PropKind, Theme } from '../core/scenery';
import type { PlantKind } from './foliage';
import { butte, cactus, camel, nomadTent } from './desert';
import { merge, part } from './parts';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides);

/** Ce que MODELS dessine. Le reste a ses propres images. */
export type ModelKind = Exclude<PropKind, PlantKind | 'house' | 'tower' | 'block'>;

export const MODELS: Record<ModelKind, () => THREE.BufferGeometry> = {
  cactus,
  butte,
  tent: nomadTent,
  camel,
  rock: () => merge([
    part(new THREE.DodecahedronGeometry(14), 0xa09a8c, 0, 5, 0, [1.1, 0.7, 0.9]),
    part(new THREE.DodecahedronGeometry(7), 0x8c877b, 13, 3, 6),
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
export const TINTS: Partial<Record<PropKind, THREE.ColorRepresentation[]>> = {
  container: [0xc2503f, 0x2f6f9e, 0xdba23c, 0x4c8a5a],
  parasol: [0xe0574a, 0xf4c542, 0x3f8fc4, 0xffffff],
  boat: [0xffffff, 0xfff3dc, 0xe6f1f7, 0xffffff],
  tree: [0xffffff, 0xe8f0d8, 0xd6e6cc, 0xfff6e0],
  oak: [0xffffff, 0xf4f0c8, 0xd8e8c8, 0xe6dcb4],
  fir: [0xffffff, 0xe0f0e4, 0xd0e4dc, 0xf0f4dc],
  house: [0xffffff, 0xfff0e0, 0xf3e6d8, 0xffe9d2],
  warehouse: [0xffffff, 0xe4ebf0, 0xf2ebdf, 0xdfe6e0],
  bush: [0xffffff, 0xf0f0d0, 0xe0f0d8, 0xffffff],
};

/** Feuillages roux, dorés ou encore verts : la teinte ravive le rouge d'une image verte. */
const autumn = ([r, g, b]: number[]) => new THREE.Color(r, g, b);
const DRY = { rock: [0xe0a074, 0xd08a5c, 0xc87a50, 0xe8b48a], bush: [0xd8c890, 0xe6d4a0, 0xc8b880, 0xf0e0b0] };

/** Teintes propres à un paysage, à la place de celles de TINTS. */
export const THEME_TINTS: Partial<Record<Theme, Partial<Record<PropKind, THREE.ColorRepresentation[]>>>> = {
  desert: DRY,
  forest: {
    oak: [[5, 1, 0.4], [4.4, 0.45, 0.4], [5.2, 1.9, 0.4], [2.6, 1.25, 0.5]].map(autumn),
    bush: [[3.6, 0.8, 0.4], [3.2, 1.4, 0.4], [1.4, 1, 0.6], [3.8, 0.5, 0.4]].map(autumn),
  },
};
