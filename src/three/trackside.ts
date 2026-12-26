import * as THREE from 'three';
import { edgeAt, fromStart, outsideEdge, pitsOf } from '../core/pits';
import { inZone, outsideZone, placeFields, placeVenue, seededRandom, type Field } from '../core/scenery';
import { heightAt, terrainOf } from '../core/terrain';
import { beside, nearestOnTrack, shapeAt, trackLength } from '../core/track';
import type { Point, Track } from '../core/types';
import { fortress, mudHouse } from './desert';
import type { Look } from './looks';
import { merge, part } from './parts';
import { banner, distanceBoard, fenceMesh } from './textures';
import { tiles } from './tiles';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides);

/** Annonceurs imaginaires, avec leur couleur. */
const SPONSORS: [string, string][] = [
  ['MOTORS FIGHT', '#c62828'], ['PNEUS TORNADE', '#15181d'], ['RADIO VIRAGE', '#0f5fa8'], ['CAFÉ DU PADDOCK', '#5a3522'],
  ['HUILE GRAND LARGE', '#0b7a53'], ['FREINS CIGALE', '#e0a014'], ['GARAGE DE LA CORDE', '#7a1fa2'], ['LIMONADE TURBO', '#e8590c'],
];

/** Un objet au bord de la piste, tourné vers elle : +z du modèle regarde la route. */
export interface Stand extends Point {
  turn: number;
  height: number;
  /** Inclinaison le long de la piste. */
  pitch: number;
}

/** Place un objet à `offset` de la ligne centrale. `half` : demi-longueur, pour suivre la pente. */
export function trackside(track: Track, along: number, side: number, offset: number, half = 0): Stand {
  const s = shapeAt(track, along);
  const p = beside(s, side * offset);
  const [dx, dy] = [Math.cos(s.heading) * half, Math.sin(s.heading) * half];
  const [back, front] = half ? [heightAt(track, { x: p.x - dx, y: p.y - dy }), heightAt(track, { x: p.x + dx, y: p.y + dy })] : [0, 0];
  const height = half ? (back + front) / 2 : heightAt(track, p);
  return { ...p, turn: side < 0 ? -s.heading : -s.heading - Math.PI, height, pitch: half ? -side * Math.atan2(front - back, half * 2) : 0 };
}

export function put(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material, stands: Stand[], shadow = true): void {
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YZX';
  for (const group of tiles(stands, (p) => p)) {
    const mesh = new THREE.InstancedMesh(geometry, material, group.length);
    group.forEach((p, i) => {
      dummy.position.set(p.x, p.height, p.y);
      dummy.rotation.set(0, p.turn, p.pitch);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

const painted = (roughness = 0.8) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, flatShading: true });

/** Vrai si un objet à cet endroit ne tombe ni sur une autre portion du circuit, ni devant les garages. */
export function clear(track: Track, along: number, side: number, offset: number): boolean {
  const { side: pitSide, half, taper } = pitsOf(track);
  if (side === pitSide && Math.abs(fromStart(track, along)) < half + taper + 60) return false;
  return nearestOnTrack(track, beside(shapeAt(track, along), side * offset)).distance > offset - 6;
}

/** Panneaux publicitaires contre les glissières, dans les lignes droites. */
function addBoards(scene: THREE.Scene, track: Track): void {
  const random = seededRandom(track.id.length * 263);
  const length = 92;
  const spots: Stand[][] = SPONSORS.map(() => []);
  for (let along = 0; along < trackLength(track); along += length + 8) {
    for (const side of [-1, 1]) {
      // Une même marque sur plusieurs panneaux de suite, puis un vide.
      const block = Math.floor(along / 800) * 2 + (side < 0 ? 0 : 1);
      if ((block * 7) % 5 > 2) continue;
      const bends = [-60, 0, 60].map((d) => Math.abs(shapeAt(track, along + d).bend));
      const offset = edgeAt(track, along, side) - 1;
      if (Math.max(...bends) > 0.05 || !clear(track, along, side, offset)) continue;
      spots[(block * 5 + Math.floor(random() * 1.2)) % SPONSORS.length].push(trackside(track, along, side, offset, length / 2));
    }
  }
  put(scene, merge([part(box(length, 16, 1.6), 0xe9ecee, 0, 9.5, -1), part(box(length, 1.6, 3), 0x3a4047, 0, 18, -1)]), painted(0.6), spots.flat());
  spots.forEach((list, i) => {
    if (list.length) put(scene, new THREE.PlaneGeometry(length - 3, 13.5).translate(0, 9.4, 0.2), new THREE.MeshStandardMaterial({ map: banner(...SPONSORS[i]), roughness: 0.55 }), list, false);
  });
}

/** Grillage de sécurité, devant les tribunes et à l'extérieur des virages. */
function addFences(scene: THREE.Scene, track: Track): void {
  const { stands } = placeVenue(track);
  const spots: Stand[] = [];
  const step = 40;
  for (let along = 0; along < trackLength(track); along += step) {
    const bend = [-80, -40, 0, 40, 80].reduce((sum, d) => sum + shapeAt(track, along + d).bend, 0);
    for (const side of [-1, 1]) {
      const offset = edgeAt(track, along, side) + 9;
      if (!clear(track, along, side, offset)) continue;
      const p = trackside(track, along, side, offset, step / 2);
      if (Math.sign(bend) * side < 0 && Math.abs(bend) > 0.28 || stands.some((zone) => outsideZone(zone, p) < 70)) spots.push(p);
    }
  }
  put(scene, merge([
    part(cylinder(0.8, 1, 46, 5), 0x9aa3a9, 0, 23, 0),
    part(cylinder(0.7, 0.7, 13, 5), 0x9aa3a9, 0, 50.5, 4.2, [1, 1, 1], [0.78, 0, 0]),
    ...[16, 31, 46].map((y) => part(box(step + 1, 0.5, 0.5), 0xb4bcc1, 0, y)),
  ]), painted(0.5), spots);
  const mesh = new THREE.PlaneGeometry(step + 1, 34).translate(0, 29, 0);
  put(scene, mesh, new THREE.MeshStandardMaterial({ map: fenceMesh(), transparent: true, side: THREE.DoubleSide, depthWrite: false, roughness: 0.6 }), spots, false);
}

/** Panneaux 150, 100 et 50 avant les gros freinages, et postes de commissaires. */
function addMarshals(scene: THREE.Scene, track: Track): void {
  const total = trackLength(track);
  const venue = [...Object.values(placeVenue(track)).flat()];
  const calm = (along: number) => Math.abs(shapeAt(track, along).bend) < 0.05;
  const boards = new Map([150, 100, 50].map((n) => [n, [] as Stand[]]));
  for (let along = 0; along < total; along += 40) {
    const turning = [40, 100, 160].reduce((sum, d) => sum + shapeAt(track, along + d).bend, 0);
    if (Math.abs(turning) < 0.42 || ![0, -200, -400, -600, -800, -1000].every((d) => calm(along + d))) continue;
    const side = -Math.sign(turning);
    for (const [n, list] of boards) {
      const at = along - n * 7;
      const offset = edgeAt(track, at, side) - 8;
      if (clear(track, at, side, offset)) list.push(facingCars(track, at, side, offset));
    }
    along += 600;
  }
  for (const [n, list] of boards) {
    if (!list.length) continue;
    put(scene, merge([part(box(2, 26, 2), 0x8b949a, 0, 13, -1.5), part(box(21, 25, 1.6), 0xe9ecee, 0, 30, -1)]), painted(0.6), list);
    put(scene, new THREE.PlaneGeometry(20, 24).translate(0, 30, 0), new THREE.MeshStandardMaterial({ map: distanceBoard(n), roughness: 0.6 }), list, false);
  }

  const posts: Stand[] = [];
  for (let along = 700, k = 0; along < total - 400; along += 1700, k++) {
    for (const side of k % 2 ? [1, -1] : [-1, 1]) {
      const offset = edgeAt(track, along, side) + 40;
      const p = trackside(track, along, side, offset);
      if (!clear(track, along, side, offset) || outsideEdge(track, p) < 30 || venue.some((zone) => inZone(zone, p, 40))) continue;
      posts.push(p);
      break;
    }
  }
  const marshal = (x: number, z: number, y: number, arm: number) => [
    part(box(1.9, 9.6, 2.3), 0xf06a14, x - 1.15, y + 4.8, z), part(box(1.9, 9.6, 2.3), 0xf06a14, x + 1.15, y + 4.8, z),
    part(cylinder(2.8, 2.3, 8.4), 0xf47a1e, x, y + 13.4, z, [1, 1, 0.68]), part(box(5.7, 1.1, 3.9), 0xf4f1d0, x, y + 12.4, z),
    part(new THREE.SphereGeometry(2.1, 8, 6), 0xd9a27c, x, y + 19.8, z), part(new THREE.SphereGeometry(2.35, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0xffffff, x, y + 20.2, z),
    part(box(1.3, 7.6, 1.5), 0xf06a14, x + 3.4, y + 13.6 + arm, z + arm * 0.5, [1, 1, 1], [-arm * 0.4, 0, arm * 0.3]),
  ];
  put(scene, merge([
    part(box(34, 3, 26), 0xb9bfc3, 0, 10, 0), ...[-15, 15].flatMap((x) => [-11, 11].map((z) => part(box(2, 46, 2), 0x59636b, x, 23, z))),
    part(box(40, 2.4, 32), 0xd23a2f, 0, 47, 0, [1, 1, 1], [0.08, 0, 0]), part(box(34, 9, 1.4), 0xf2f4f5, 0, 17, 12), part(box(1.4, 9, 24), 0xf2f4f5, 16.5, 17, 0),
    part(box(34, 34, 1.4), 0xe2e6e8, 0, 28, -12.5), ...marshal(-7, 4, 11.5, 2.2), ...marshal(7, 2, 11.5, 0),
    part(cylinder(0.35, 0.35, 17, 5), 0xe8e8e8, -2.4, 34, 9), part(box(11, 7.5, 0.4), 0xf2c81e, 3.4, 38.4, 9, [1, 1, 1], [0, 0.3, 0.06]),
    // Extincteurs rouges au pied du poste.
    ...[20, 24].map((x) => part(cylinder(1.4, 1.4, 7), 0xc8221c, x, 3.5, 9)),
  ]), painted(0.75), posts);
}

/** Tourné vers les voitures qui arrivent. */
function facingCars(track: Track, along: number, side: number, offset: number): Stand {
  const s = shapeAt(track, along);
  const p = beside(s, side * offset);
  return { ...p, turn: -s.heading - Math.PI / 2, height: heightAt(track, p), pitch: 0 };
}

/** Passerelles pour les spectateurs, au-dessus des lignes droites, avec une grande banderole. */
function addFootbridges(scene: THREE.Scene, track: Track): void {
  const total = trackLength(track);
  const venue = Object.values(placeVenue(track)).flat();
  const span = 2 * (track.roadWidth / 2 + 130 + 34);
  const found: number[] = [];
  for (let along = 1400; along < total - 1400 && found.length < 3; along += 60) {
    if (found.some((other) => Math.abs(other - along) < total / 4)) continue;
    if ([-240, -120, 0, 120, 240].some((d) => Math.abs(shapeAt(track, along + d).bend) > 0.035)) continue;
    const feet = [-1, 1].map((side) => beside(shapeAt(track, along), (side * span) / 2));
    if (feet.some((p, i) => !clear(track, along, i ? 1 : -1, span / 2) || venue.some((zone) => inZone(zone, p, 90)))) continue;
    if (Math.abs(heightAt(track, feet[0]) - heightAt(track, feet[1])) > 60) continue;
    found.push(along);
  }
  const spots = found.map((along): Stand => {
    const s = shapeAt(track, along);
    return { x: s.x, y: s.y, turn: -s.heading - Math.PI / 2, height: heightAt(track, s), pitch: 0 };
  });
  if (!spots.length) return;
  const half = span / 2;
  const deck = 116;
  put(scene, merge([
    part(box(span + 40, 5, 34), 0xaeb6bb, 0, deck, 0), part(box(span + 40, 7, 3), 0x3f4952, 0, deck - 5, 14), part(box(span + 40, 7, 3), 0x3f4952, 0, deck - 5, -14),
    part(box(span + 46, 2.6, 40), 0xe9edef, 0, deck + 40, 0),
    ...[-1, 1].flatMap((side) => [
      ...[-13, 13].map((z) => part(box(6, deck + 160, 6), 0x4e5962, side * half, deck / 2 - 40, z)),
      ...[-13, 13].map((z) => part(box(3, 40, 3), 0x4e5962, side * (half + 14), deck + 20, z)),
      // Escalier qui descend vers l'extérieur.
      part(box(150, 4, 24), 0x8f999f, side * (half + 78), deck / 2 - 4, 0, [1, 1, 1], [0, 0, -side * 0.88]),
      ...[-12, 12].map((z) => part(box(150, 2, 1.6), 0x59636b, side * (half + 78), deck / 2 + 10, z, [1, 1, 1], [0, 0, -side * 0.88])),
    ]),
    ...[-1, 0, 1].flatMap((k) => [-13, 13].map((z) => part(box(3, 40, 3), 0x4e5962, (k * half) / 2, deck + 20, z))),
  ]), painted(0.6), spots);
  spots.forEach((spot, i) => {
    const map = banner(...SPONSORS[(i * 3 + track.id.length) % SPONSORS.length]);
    const material = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
    for (const back of [0, Math.PI]) put(scene, new THREE.PlaneGeometry(Math.min(span * 0.82, 300), 26).translate(0, deck + 11, 17.5).rotateY(back), material, [spot], false);
  });
}

/** Prisme de toit à deux pentes : largeur le long de x, faîtage le long de x. */
function gable(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
}

const window_ = (x: number, y: number, z: number, shutter: number) => [
  part(box(9, 12, 0.8), 0xf4f1ea, x, y, z), part(box(7, 10, 1), 0x33485a, x, y, z + Math.sign(z) * 0.2),
  ...[-1, 1].map((side) => part(box(4.4, 12, 1.2), shutter, x + side * 7, y, z + Math.sign(z) * 0.2)),
];

/** Mas en pierre : deux corps de bâtiment, tuiles rondes, volets et cheminée. */
function farmhouse(): THREE.BufferGeometry {
  const shutter = 0x7fa3b5;
  return merge([
    part(box(84, 42, 50), 0xf0dfc2, -8, 21, 0), part(gable(90, 17, 58), 0xc06a45, -8, 42, 0),
    part(box(42, 29, 40), 0xe6d0ac, 48, 14.5, 6), part(gable(46, 13, 47), 0xb9613f, 48, 29, 6),
    part(box(8, 20, 8), 0xdcc7a4, -34, 56, 8), part(box(10, 2, 10), 0xb9613f, -34, 66, 8),
    part(box(11, 21, 1.4), 0x6b4a33, -8, 10.5, 25.6), part(box(15, 2.4, 4), 0xd9c39c, -8, 22.4, 26.4),
    ...[-34, 18].flatMap((x) => window_(x, 14, 25.4, shutter)), ...[-34, -8, 18].flatMap((x) => window_(x, 31, 25.4, shutter)),
    ...[-34, -8, 18].flatMap((x) => window_(x, 29, -25.4, shutter)), ...window_(48, 15, 26.4, shutter),
    // Pergola et murets de pierre.
    ...[60, 84].flatMap((x) => [30, 50].map((z) => part(box(2, 24, 2), 0x8a6a4a, x, 12, z))), part(box(32, 1.6, 26), 0x5f7d3c, 72, 25, 40),
    part(box(60, 7, 4), 0xc4b594, -30, 3.5, 48),
  ]);
}

/** Chalet : soubassement en pierre, étage en bois, toit large et balcon fleuri. */
function chalet(): THREE.BufferGeometry {
  const wood = 0x7d5233;
  const flowers = [-30, -18, -6, 6, 18, 30].map((x, i) => part(new THREE.IcosahedronGeometry(3), i % 2 ? 0xd6342c : 0xe86a90, x, 29, 41));
  return merge([
    part(box(80, 22, 60), 0xd9d4c8, 0, 11), part(box(84, 30, 64), wood, 0, 37), part(gable(60, 26, 84).rotateY(Math.PI / 2), wood, 0, 52, 0),
    ...[-1, 1].map((side) => part(box(62, 3, 84), 0x4b4340, side * 25, 66.5, 0, [1, 1, 1], [0, 0, -side * 0.56])),
    part(box(84, 2.4, 14), 0x68432a, 0, 23, 38), part(box(84, 6, 1.6), 0x68432a, 0, 28, 44), ...flowers,
    part(box(9, 26, 9), 0xc9c2b4, 24, 72, -14), part(box(12, 18, 1.4), 0x4a3222, 0, 9, 30.6),
    ...[-24, 24].flatMap((x) => window_(x, 12, 30.5, 0x3f6b45)), ...[-26, 0, 26].flatMap((x) => window_(x, 40, 32.5, 0x3f6b45)), ...window_(0, 60, 30.6, 0x3f6b45),
    ...[-24, 0, 24].flatMap((x) => window_(x, 38, -32.5, 0x3f6b45)),
    // Tas de bois contre le mur.
    ...Array.from({ length: 12 }, (_, i) => part(cylinder(2.2, 2.2, 14, 6), i % 2 ? 0x9a7148 : 0x86603c, 43.5, 2.4 + Math.floor(i / 4) * 4.2, -16 + (i % 4) * 4.6, [1, 1, 1], [0, 0, Math.PI / 2])),
  ]);
}

/** Église de village : nef, clocher et horloge. */
function church(mountain: boolean): THREE.BufferGeometry {
  const wall = mountain ? 0xf1eee6 : 0xe6d3ae;
  const roof = mountain ? 0x4d5257 : 0xb9613f;
  return merge([
    part(box(110, 56, 50), wall, 10, 28), part(gable(114, 26, 58), roof, 10, 56, 0), part(box(34, 118, 34), wall, -58, 59), part(box(38, 3, 38), 0xcab88f, -58, 100),
    part(cylinder(0.1, 1, 1, 4), roof, -58, mountain ? 150 : 131, 0, mountain ? [25, 66, 25] : [27, 28, 27], [0, Math.PI / 4, 0]),
    ...[-1, 1].flatMap((side) => [part(box(9, 16, 1), 0x3a3129, -58, 108, side * 17.2), part(cylinder(7, 7, 1, 20), 0xf7f4ea, -58, 86, side * 17.4, [1, 1, 1], [Math.PI / 2, 0, 0]), part(box(1, 5, 1.4), 0x222222, -58, 88, side * 17.8)]),
    ...[-18, 8, 34].flatMap((x) => [-1, 1].map((side) => part(box(7, 24, 1), 0x44566a, x, 30, side * 25.2))), part(box(1, 26, 14), 0x5c3f2b, -75.4, 13, 0),
  ]);
}

export const HOMES: Record<Look['homes'], () => THREE.BufferGeometry> = { farm: farmhouse, chalet, mud: mudHouse };

/** Un village : maisons serrées autour de l'église. */
function addVillage(scene: THREE.Scene, track: Track, field: Field, homes: Look['homes']): void {
  const random = seededRandom(track.id.length * 877);
  const [cos, sin] = [Math.cos(field.angle), Math.sin(field.angle)];
  const at = (u: number, v: number, turn: number): Stand => {
    const p = { x: field.x + u * cos - v * sin, y: field.y + u * sin + v * cos };
    const height = Math.min(...[[0, 0], [45, 45], [-45, 45], [45, -45], [-45, -45]].map(([x, y]) => heightAt(track, { x: p.x + x, y: p.y + y })));
    return { ...p, turn: -field.angle + turn, height, pitch: 0 };
  };
  const houses: Stand[] = [];
  for (let u = -300; u <= 300; u += 150) {
    for (let v = -190; v <= 190; v += 126) {
      if (Math.abs(u) < 100 && Math.abs(v) < 70) continue;
      houses.push(at(u + (random() - 0.5) * 34, v + (random() - 0.5) * 24, (random() - 0.5) * 0.5 + (random() < 0.4 ? Math.PI : 0)));
    }
  }
  put(scene, HOMES[homes](), painted(0.9), houses);
  put(scene, homes === 'mud' ? fortress() : church(homes === 'chalet'), painted(0.9), [at(0, 0, 0.2)]);
}

/** Montgolfières au loin. */
function addBalloons(scene: THREE.Scene, track: Track, count: number): void {
  const random = seededRandom(track.id.length * 1223);
  const { area } = terrainOf(track);
  const palettes = [[0xd8322a, 0xf6d23c], [0x1f6fb5, 0xf4f4f4], [0xe8731a, 0x2b2f7a], [0x2c8f5a, 0xf6e27a], [0x8a3fa0, 0xf4a6c0]];
  for (let i = 0; i < count; i++) {
    const colors = palettes[i % palettes.length];
    const outline = [[0, 118], [34, 112], [62, 92], [72, 62], [66, 32], [44, 2], [20, -26], [12, -34]].map(([x, y]) => new THREE.Vector2(x, y)).reverse();
    const envelope = part(new THREE.LatheGeometry(outline, 24), 0xffffff);
    const [position, color] = [envelope.getAttribute('position'), envelope.getAttribute('color')];
    for (let k = 0; k < position.count; k += 3) {
      const [x, z] = [0, 2].map((axis) => (position.getComponent(k, axis) + position.getComponent(k + 1, axis) + position.getComponent(k + 2, axis)) / 3);
      const c = new THREE.Color(colors[Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 12) % 2]);
      for (let j = 0; j < 3; j++) c.toArray(color.array, (k + j) * 3);
    }
    const mesh = new THREE.Mesh(merge([envelope, part(box(15, 11, 15), 0x8a6238, 0, -62), ...[-6, 6].flatMap((x) => [-6, 6].map((z) => part(box(0.5, 24, 0.5), 0x4a4a4a, x, -45, z)))]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }));
    const u = (i + 0.3 + random() * 0.5) / count;
    mesh.position.set(area.left + (area.right - area.left) * u, 620 + random() * 700, area.top + (area.bottom - area.top) * (0.15 + 0.7 * random()));
    mesh.scale.setScalar(1.5);
    mesh.rotation.y = random() * 6;
    scene.add(mesh);
  }
}

/** Tout ce qui habille le bord de la piste et l'arrière-plan proche. */
export function addTrackside(scene: THREE.Scene, track: Track, { balloons, homes }: Look): void {
  addBoards(scene, track);
  addFences(scene, track);
  addMarshals(scene, track);
  addFootbridges(scene, track);
  for (const field of placeFields(track)) if (field.kind === 'village') addVillage(scene, track, field, homes);
  addBalloons(scene, track, balloons);
}
