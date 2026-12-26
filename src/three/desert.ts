import * as THREE from 'three';
import { seededRandom } from '../core/scenery';
import { merge, part } from './parts';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides);

export function cactus(): THREE.BufferGeometry {
  const green = 0x5d7a45;
  const arm = (side: number, y: number, up: number) => [
    part(cylinder(3, 3, 12, 8), green, side * 8, y, 0, [1, 1, 1], [0, 0, Math.PI / 2]), part(cylinder(2.6, 3, up, 8), green, side * 13, y + up / 2 - 1, 0), part(new THREE.SphereGeometry(2.6, 8, 5), 0x6d8a50, side * 13, y + up - 1, 0),
  ];
  return merge([
    part(cylinder(4, 4.8, 52, 9), green, 0, 26), part(new THREE.SphereGeometry(4, 9, 6), 0x6d8a50, 0, 52), ...arm(1, 22, 22), ...arm(-1, 30, 16),
    ...[0, 2.1, 4.2].map((a) => part(new THREE.SphereGeometry(1.2, 5, 4), 0xe85a7a, Math.cos(a) * 2, 56, Math.sin(a) * 2)),
  ]);
}

/** Butte de grès rouge : des couches de pierre, plus claires ou plus sombres, au sommet plat. */
export function butte(): THREE.BufferGeometry {
  const random = seededRandom(91);
  const strata = [0x9a4e30, 0xb8633c, 0xa85634, 0xc97a4a, 0x8f4529, 0xbd6a40, 0xd08a58, 0xa65a38];
  const turn = 26;
  const wobble = Array.from({ length: turn }, () => 0.82 + 0.36 * random());
  const parts = [];
  let y = -14;
  for (const [i, color] of strata.entries()) {
    const h = 22 + random() * 16;
    // Un éboulis en bas, puis une paroi presque droite.
    const r = (i === 0 ? 118 : i === 1 ? 92 : 74 - i * 2.2) * (0.96 + 0.08 * random());
    const g = cylinder(i < 2 ? r * 0.84 : r * 0.97, r, h, turn);
    const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const a = Math.atan2(p.getZ(k), p.getX(k));
      const slot = Math.round(((a + Math.PI) / (Math.PI * 2)) * turn) % turn;
      p.setX(k, p.getX(k) * wobble[slot]);
      p.setZ(k, p.getZ(k) * wobble[slot] * 0.8);
    }
    parts.push(part(g, color, 0, y + h / 2));
    y += h - 0.5;
  }
  for (let i = 0; i < 9; i++) {
    const a = random() * Math.PI * 2;
    parts.push(part(new THREE.DodecahedronGeometry(6 + random() * 9), strata[i % 4], Math.cos(a) * 96, 3, Math.sin(a) * 84, [1, 0.7, 1], [random(), random(), 0]));
  }
  return merge(parts);
}

/** Tente de nomades : toile sombre à rayures, ouverte devant, tapis et coussins. */
export function nomadTent(): THREE.BufferGeometry {
  const cloth = [0x5a2f2a, 0xd9c39a];
  const strips = Array.from({ length: 8 }, (_, i) => {
    const x = -31.5 + i * 9;
    const color = cloth[i % 2];
    return [part(box(9, 1.2, 30), color, x, 24, -12, [1, 1, 1], [-0.5, 0, 0]), part(box(9, 1.2, 26), color, x, 27, 13, [1, 1, 1], [0.3, 0, 0])];
  }).flat();
  return merge([
    ...strips, part(box(72, 17, 1), 0x4a2622, 0, 8.5, -25), ...[-1, 1].map((side) => part(box(1, 20, 46), 0x6a3a30, side * 36, 10, -2)),
    ...[-35, 0, 35].flatMap((x) => [part(cylinder(0.8, 0.8, 23, 5), 0x8a6a4a, x, 11.5, 25), part(cylinder(0.8, 0.8, 32, 5), 0x8a6a4a, x, 16, 0)]),
    part(box(60, 0.8, 40), 0x9c2f2a, 0, 0.6, 2), part(box(46, 0.4, 28), 0xd8a040, 0, 1.2, 2), ...[-20, -6, 10, 22].map((x, i) => part(box(9, 4, 7), [0x2f6f8f, 0xd8a040, 0x7a2f5a, 0x3f7a55][i], x, 3, -14)),
  ]);
}

/** Dromadaire debout, la tête vers +x. */
export function camel(): THREE.BufferGeometry {
  const coat = 0xc49a64;
  const ball = (r: number, x: number, y: number, z: number, scale: [number, number, number], color = coat) => part(new THREE.SphereGeometry(r, 9, 7), color, x, y, z, scale);
  return merge([
    ball(8, 0, 25, 0, [1.5, 0.8, 0.72]), ball(5.5, -1, 32, 0, [1, 1, 0.7], 0xb48a54),
    ...[-8, 8].flatMap((x) => [-3, 3].map((z) => part(cylinder(1.5, 1, 22, 6), 0xb98e58, x, 11, z))),
    part(cylinder(2, 2.8, 17, 7), coat, 15, 31, 0, [1, 1, 1], [0, 0, -0.75]), part(cylinder(1.8, 2, 11, 7), coat, 21, 41, 0, [1, 1, 1], [0, 0, -0.1]),
    ball(3, 23.5, 47, 0, [1.7, 0.85, 0.8]), part(cylinder(0.4, 0.5, 11, 5), 0x8a6238, -12.5, 21, 0, [1, 1, 1], [0, 0, -0.15]),
    // Tapis de selle.
    part(box(11, 1.2, 13), 0xb02a30, -1, 33.4, 0, [1, 1, 1]), ...[-1, 1].map((side) => part(box(11, 9, 1), 0xb02a30, -1, 29, side * 6.4)), ...[-1, 1].map((side) => part(box(11, 1.6, 1.2), 0xe8b93c, -1, 26, side * 6.5)),
  ]);
}

const opening = (x: number, y: number, z: number) => part(box(5, 9, 1), 0x3a2a20, x, y, z);
/** Créneaux au bord d'un toit plat. */
const crenels = (w: number, d: number, y: number, x = 0, z = 0, color = 0xc79a68) => {
  const out: THREE.BufferGeometry[] = [];
  for (let u = -w / 2 + 3; u <= w / 2 - 3; u += 10) for (const side of [-1, 1]) out.push(part(box(5, 6, 3), color, x + u, y + 3, z + side * (d / 2 - 1.5)));
  for (let v = -d / 2 + 3; v <= d / 2 - 3; v += 10) for (const side of [-1, 1]) out.push(part(box(3, 6, 5), color, x + side * (w / 2 - 1.5), y + 3, z + v));
  return out;
};

/** Maison de terre à deux niveaux, toit en terrasse. */
export function mudHouse(): THREE.BufferGeometry {
  return merge([
    part(box(84, 38, 60), 0xc89a66, -6, 19), part(box(46, 30, 44), 0xd4a873, -20, 53, -4), part(box(34, 26, 40), 0xbb8b58, 50, 13, 6), ...crenels(46, 44, 68, -20, -4), ...crenels(84, 60, 38, -6, 0, 0xbd8f5c),
    part(box(13, 22, 1.4), 0x2f6a80, 4, 11, 30.4), ...[-36, -20, 26].map((x) => opening(x, 24, 30.2)), ...[-32, -20, -8].map((x) => opening(x, 54, 18.2)), ...[-36, -8, 20].map((x) => opening(x, 24, -30.2)),
    // Poutres qui dépassent, et auvent de toile.
    ...Array.from({ length: 7 }, (_, i) => part(cylinder(0.9, 0.9, 5, 5), 0x6a4a30, -40 + i * 11, 34, 32, [1, 1, 1], [Math.PI / 2, 0, 0])), part(box(32, 1.2, 22), 0xe0d0aa, 24, 24, 41, [1, 1, 1], [0.2, 0, 0]),
  ]);
}

/** Forteresse au centre du village : quatre tours et une grande porte. */
export function fortress(): THREE.BufferGeometry {
  const towers = [-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [
    part(cylinder(20, 25, 118, 4), 0xc08f5a, x * 66, 59, z * 40, [1, 1, 1], [0, Math.PI / 4, 0]), ...crenels(27, 27, 118, x * 66, z * 40), ...[60, 84].map((y) => opening(x * 66, y, z * 57.5)),
  ]));
  return merge([
    ...towers, part(box(130, 74, 78), 0xcc9f6a, 0, 37), ...crenels(130, 78, 74), part(box(30, 46, 6), 0xb98650, 0, 23, 40), part(box(18, 34, 7), 0x4a2f1e, 0, 17, 40.4),
    ...[-40, -26, 26, 40].map((x) => opening(x, 46, 39.4)), part(new THREE.SphereGeometry(20, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0xe6d8b8, 0, 74, 0), part(cylinder(0.6, 0.6, 14, 5), 0xd8a040, 0, 100, 0),
  ]);
}
