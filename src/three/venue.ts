import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LANE, placeFans, placeVenue, seededRandom, STAND_MODULE, type Zone } from '../core/scenery';
import { heightAt, terrainOf } from '../core/terrain';
import type { CarModel, CarSetup, Track } from '../core/types';
import { createCar } from './cars';
import { merge, part } from './parts';
import * as tex from './textures';
import { tiles } from './tiles';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, sides = 8) => new THREE.CylinderGeometry(top, bottom, h, sides);
const pick = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)];

/** Un objet posé dans un terrain : x le long de la piste, z vers la piste. */
interface Spot {
  x: number;
  z: number;
  y?: number;
  turn?: number;
  color?: number;
}

/** Un terrain et sa hauteur. */
interface Pad extends Zone {
  height: number;
}

/** Position dans le monde d'un objet placé dans un terrain. */
function locate(zone: Pad, { x, y = 0, z, turn = 0 }: Spot): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(-zone.angle).setPosition(zone.x, zone.height, zone.y).multiply(new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z));
}

/** Rassemble les exemplaires d'un même modèle, pour les dessiner en une fois. */
class Crowd {
  private readonly matrices: THREE.Matrix4[] = [];
  private readonly colors: THREE.Color[] = [];

  constructor(private readonly shadow = true, private readonly roughness = 0.8) {}

  add(matrix: THREE.Matrix4, color = 0xffffff): void {
    this.matrices.push(matrix);
    this.colors.push(new THREE.Color(color));
  }

  addTo(scene: THREE.Scene, geometry: THREE.BufferGeometry, map?: THREE.Texture): void {
    const material = new THREE.MeshStandardMaterial({ vertexColors: !map, map: map ?? null, roughness: this.roughness, flatShading: true });
    const items = this.matrices.map((matrix, i) => ({ matrix, color: this.colors[i] }));
    for (const group of tiles(items, ({ matrix: { elements } }) => ({ x: elements[12], y: elements[14] }))) {
      const mesh = new THREE.InstancedMesh(geometry, material, group.length);
      group.forEach(({ matrix, color }, i) => {
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, color);
      });
      mesh.castShadow = this.shadow;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }
}

// Spectateurs.

const SHIRTS = [0xd0453c, 0x2f6fb0, 0xe8b93c, 0xf1f1ee, 0x3f8a58, 0x2b2e36, 0xdd7c30, 0x8a4f8f, 0xc9ccd0, 0x74a9cf];
const SKINS = [0xf1c9a8, 0xe0ac84, 0xc68a5e, 0x8d5a3b, 0x5f3d2a, 0xf5d3b8];

/** Les têtes ont leur propre modèle : le maillot et la peau se colorent ainsi séparément. */
class People {
  private readonly seated = new Crowd(false, 0.9);
  private readonly standing = new Crowd(true, 0.9);
  private readonly heads = new Crowd(false, 0.9);

  constructor(private readonly random: () => number) {}

  /** `matrix` : les pieds pour quelqu'un debout, l'assise pour quelqu'un d'assis. */
  add(matrix: THREE.Matrix4, seated: boolean, shirt = pick(SHIRTS, this.random)): void {
    (seated ? this.seated : this.standing).add(matrix, shirt);
    this.heads.add(matrix.clone().multiply(new THREE.Matrix4().makeTranslation(0, seated ? 10.6 : 19.6, 0)), pick(SKINS, this.random));
  }

  addTo(scene: THREE.Scene): void {
    this.seated.addTo(scene, merge([
      part(new THREE.CylinderGeometry(2.7, 2.1, 8, 6), 0xffffff, 0, 4, 0, [1, 1, 0.65]),
      part(box(4.6, 2, 5), 0x3a4152, 0, 0.8, 3.2),
    ]));
    this.standing.addTo(scene, merge([
      part(new THREE.CylinderGeometry(2.7, 2.1, 8, 6), 0xffffff, 0, 13.4, 0, [1, 1, 0.65]),
      part(box(1.9, 9.6, 2.3), 0x343b4c, -1.15, 4.8),
      part(box(1.9, 9.6, 2.3), 0x343b4c, 1.15, 4.8),
      part(box(1.3, 7.4, 1.5), 0xe8e8e8, -3.3, 13.4, 0.3, [1, 1, 1], [-0.25, 0, -0.12]),
      part(box(1.3, 7.4, 1.5), 0xe8e8e8, 3.3, 13.4, 0.3, [1, 1, 1], [-0.25, 0, 0.12]),
    ]));
    this.heads.addTo(scene, headModel());
  }
}

/** Tête : visage clair, à teinter, et cheveux sombres sur le dessus et l'arrière. */
function headModel(): THREE.BufferGeometry {
  const g = part(new THREE.SphereGeometry(2.1, 6, 5), 0xffffff, 0, 0, 0, [0.88, 1.08, 1]);
  const position = g.getAttribute('position');
  const color = g.getAttribute('color');
  for (let i = 0; i < position.count; i += 3) {
    const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
    const z = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
    if (y > 1.1 || (z < -0.4 && y > -0.9)) for (let k = 0; k < 3; k++) color.setXYZ(i + k, 0.09, 0.06, 0.045);
  }
  return g;
}

// Tribunes.

const ROWS = 9;
const ROW_DEPTH = 13;
const ROW_HEIGHT = 8.5;
const FIRST_SEAT = 17;
const FRONT = 62;
const rowZ = (row: number) => FRONT - 8 - row * ROW_DEPTH;

/** Élément de tribune : gradins, sièges, escalier au milieu, poteaux et toit. */
function standModel(): THREE.BufferGeometry {
  const w = STAND_MODULE;
  const back = rowZ(ROWS - 1) - ROW_DEPTH / 2;
  const parts = [part(box(w, FIRST_SEAT + 2, 3), 0xdfe3e6, 0, (FIRST_SEAT + 2) / 2, FRONT + 3), part(box(w, 3, 3.4), 0x2f6fa8, 0, FIRST_SEAT + 1, FRONT + 3)];
  for (let row = 0; row < ROWS; row++) {
    const y = FIRST_SEAT - 5 + row * ROW_HEIGHT;
    parts.push(part(box(w, y, ROW_DEPTH), row % 2 ? 0x9da3a8 : 0xa9afb4, 0, y / 2, rowZ(row)));
    for (const side of [-1, 1]) {
      parts.push(part(box(w / 2 - 12, 1.2, 5), 0x2b6ca3, side * (w / 4 + 3), y + 4.4, rowZ(row) - 1));
      parts.push(part(box(w / 2 - 12, 6, 1), 0x245b8a, side * (w / 4 + 3), y + 7.5, rowZ(row) - 4));
    }
    // Marches de l'escalier central.
    parts.push(part(box(13, ROW_HEIGHT / 2, ROW_DEPTH / 2), 0xd9d3a8, 0, y + ROW_HEIGHT / 4, rowZ(row) - ROW_DEPTH / 4));
  }
  const top = FIRST_SEAT + ROWS * ROW_HEIGHT;
  parts.push(part(box(w, top + 22, 3), 0xc3c9cd, 0, (top + 22) / 2, back - 2));
  const roof = top + 40;
  parts.push(part(box(w + 2, 2.5, 136), 0xeef1f3, 0, roof, back + 60, [1, 1, 1], [-0.07, 0, 0]));
  for (const x of [-w / 2 + 4, 0, w / 2 - 4]) {
    parts.push(part(box(5, roof, 5), 0x4e5860, x, roof / 2, back - 6));
    // Poutre du toit et hauban.
    parts.push(part(box(3, 6, 130), 0x5c6770, x, roof - 5, back + 58, [1, 1, 1], [-0.07, 0, 0]));
    parts.push(part(box(2.5, 60, 2.5), 0x5c6770, x, roof - 25, back + 17, [1, 1, 1], [0.85, 0, 0]));
  }
  return merge(parts);
}

/** Mur latéral, avec un garde-corps qui suit la pente des gradins. */
function standEnd(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let row = 0; row < ROWS; row++) {
    const h = FIRST_SEAT + 6 + row * ROW_HEIGHT;
    parts.push(part(box(3, h, ROW_DEPTH), 0xcdd2d6, 0, h / 2, rowZ(row)));
    parts.push(part(box(3.6, 2, ROW_DEPTH), 0x2f6fa8, 0, h, rowZ(row)));
  }
  return merge(parts);
}

function addStands(scene: THREE.Scene, stands: Pad[], people: People, random: () => number): void {
  const modules = new Crowd();
  const ends = new Crowd();
  const banners = new Crowd(false, 0.6);
  const poles = new Crowd();
  const flags = new Crowd(false, 0.9);
  for (const [n, zone] of stands.entries()) {
    const count = Math.round(zone.length / STAND_MODULE);
    for (let i = 0; i < count; i++) {
      const center = (i - (count - 1) / 2) * STAND_MODULE;
      modules.add(locate(zone, { x: center, z: 0 }));
      banners.add(locate(zone, { x: center, y: FIRST_SEAT + ROWS * ROW_HEIGHT + 34, z: 77.5 }));
      // La grande tribune du départ est presque pleine, les autres un peu moins.
      const filled = n === 0 ? 0.93 : 0.72 + 0.16 * random();
      const seats = Math.floor((STAND_MODULE / 2 - 12) / 7.6);
      for (let row = 0; row < ROWS; row++) {
        for (let s = 0; s < seats * 2; s++) {
          if (random() > filled) continue;
          const x = center + (s < seats ? -1 : 1) * (13 + (s % seats) * 7.6);
          const up = random() < 0.13;
          const y = FIRST_SEAT - 5 + row * ROW_HEIGHT;
          people.add(locate(zone, { x, y: up ? y : y + 5, z: rowZ(row) + (up ? 3 : -1), turn: (random() - 0.5) * 0.7 }), !up);
        }
      }
    }
    for (const side of [-1, 1]) {
      ends.add(locate(zone, { x: side * (zone.length / 2 + 1), z: 0 }));
      const x = side * (zone.length / 2 - 6);
      poles.add(locate(zone, { x, y: 130, z: -58 }));
      flags.add(locate(zone, { x, y: 175, z: -58 }), pick([0xd0453c, 0x2f6fb0, 0xe8b93c, 0x3f8a58], random));
    }
  }
  modules.addTo(scene, standModel());
  ends.addTo(scene, standEnd());
  banners.addTo(scene, new THREE.PlaneGeometry(STAND_MODULE - 6, 14), tex.banner('MOTORS FIGHT'));
  poles.addTo(scene, part(cylinder(0.7, 1, 64, 5), 0xe4e7e9, 0, 26));
  flags.addTo(scene, flagModel());
}

/** Drapeau légèrement ondulé, visible des deux côtés. */
function flagModel(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(30, 17, 6, 1).translate(15, 0, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 0.32) * 1.8 * (p.getX(i) / 30));
  g.computeVertexNormals();
  const back = g.clone();
  const index = back.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  return merge([part(g, 0xffffff), part(back, 0xffffff)]);
}

// Paddock.

/** Bâtiment des stands : garages ouverts, étage vitré et terrasse. */
function pitBuilding(width: number, bays: number): THREE.BufferGeometry {
  const depth = 78;
  const bay = width / bays;
  const parts = [
    part(box(width, 40, 3), 0xd5dadd, 0, 20, -depth / 2),
    part(box(width, 3, depth), 0xe9ecee, 0, 41, 0),
    part(box(width, 34, depth - 22), 0xf2f4f5, 0, 59.5, -11),
    part(box(width - 8, 20, 1.5), 0x27394a, 0, 60, depth / 2 - 21.5),
    part(box(width + 14, 3, depth + 10), 0xc8322b, 0, 78, 0),
    part(box(width, 0.8, 1), 0x8f989e, 0, 52, depth / 2 - 1),
    part(box(width, 0.6, depth - 3), 0x9a9fa3, 0, 0.6, 0),
    part(box(width, 30, 1), 0x5b646b, 0, 15, -depth / 2 + 3),
  ];
  for (let i = 0; i <= bays; i++) {
    const x = (i - bays / 2) * bay;
    parts.push(part(box(4, 40, depth), 0xe2e6e8, x, 20, 0), part(box(1, 11, 1), 0x8f989e, x, 47, depth / 2 - 1), part(box(1.5, 20, 2), 0xf2f4f5, x, 60, depth / 2 - 21));
  }
  for (let i = 0; i < bays; i++) {
    const x = (i + 0.5 - bays / 2) * bay;
    // Bandeau de l'écurie, rideau à demi levé, établi et servantes à outils.
    parts.push(part(box(bay - 5, 7, 1), [0xc8322b, 0x2f6fa8, 0xe0a92e, 0x3c7d55, 0x3b3f47][i % 5], x, 36, depth / 2));
    parts.push(part(box(bay - 10, 9, 14), 0x7d868c, x, 5, -depth / 2 + 11), part(box(9, 13, 7), 0xb52f28, x + bay / 2 - 10, 6.5, -8));
  }
  return merge(parts);
}

/** Camion d'écurie, l'avant vers +z. */
function truckModel(): THREE.BufferGeometry {
  const wheels = [-62, -49, -36, 38, 66].flatMap((z) => [-13, 13].map((x) => part(cylinder(6.2, 6.2, 5, 14), 0x17181a, x, 6.2, z, [1, 1, 1], [0, 0, Math.PI / 2])));
  return merge([
    ...wheels,
    part(box(31, 38, 122), 0xffffff, 0, 32, -14),
    part(box(31.4, 6, 122.4), 0x2a2e35, 0, 17, -14),
    part(box(31.6, 5, 122.6), 0xdadada, 0, 40, -14),
    part(box(24, 4, 146), 0x2a2d31, 0, 9.5, 0),
    part(box(29, 33, 24), 0xffffff, 0, 26, 63),
    part(box(27, 13, 1.5), 0x16202a, 0, 33, 75),
    part(box(29.6, 10, 10), 0x16202a, 0, 33, 66),
    part(box(29, 8, 3), 0x22262b, 0, 10, 75),
    part(box(28, 10, 14), 0xffffff, 0, 46, 58, [1, 1, 1], [-0.35, 0, 0]),
    ...[-11, 11].map((x) => part(box(5, 3, 1), 0xfff6d8, x, 15, 76)),
  ]);
}

function tentModel(): THREE.BufferGeometry {
  return merge([
    part(cylinder(1, 34, 16, 4), 0xffffff, 0, 38, 0, [1, 1, 1], [0, Math.PI / 4, 0]),
    part(box(48, 5, 48), 0xf0f0f0, 0, 28.5),
    ...[-23, 23].flatMap((x) => [-23, 23].map((z) => part(cylinder(0.9, 0.9, 28, 5), 0xcfd4d7, x, 14, z))),
    part(box(30, 9, 9), 0xe9e9e9, 0, 4.5, -8),
  ]);
}

/** Voiture de tous les jours, l'avant vers +x. Simple, car il y en a beaucoup. */
function parkedCar(): THREE.BufferGeometry {
  const extrude = (points: [number, number][], width: number) =>
    new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), { depth: width, bevelEnabled: true, bevelSize: 0.8, bevelThickness: 0.8, bevelSegments: 1 }).translate(0, 0, -width / 2);
  return merge([
    part(extrude([[-25, 4], [25, 4], [25.5, 8.5], [24, 10.5], [10, 12.2], [-23, 12.6], [-25.5, 10]], 20.5), 0xffffff),
    part(extrude([[-20, 12.4], [10, 12.2], [1.5, 18.4], [-15, 18.4]], 17.5), 0x141a21),
    part(extrude([[-15, 18.2], [1, 18.2], [0, 19], [-14, 19]], 16), 0xffffff),
    ...[-6.5].flatMap((x) => [-1, 1].map((z) => part(box(1.6, 6, 0.6), 0xffffff, x, 15.4, z * 9.6))),
    ...[-15.5, 15.5].flatMap((x) => [-1, 1].map((z) => part(cylinder(4.1, 4.1, 3.4, 14), 0x16171a, x, 4.1, z * 9.9, [1, 1, 1], [Math.PI / 2, 0, 0]))),
    ...[-15.5, 15.5].flatMap((x) => [-1, 1].map((z) => part(cylinder(2.5, 2.5, 0.4, 10), 0xaeb4b9, x, 4.1, z * 11.7, [1, 1, 1], [Math.PI / 2, 0, 0]))),
    ...[-1, 1].flatMap((z) => [part(box(0.8, 2, 4), 0xfdf6dc, 26, 9.4, z * 7.6), part(box(0.8, 2, 4), 0xb3161c, -26, 10, z * 7.6)]),
  ]);
}

/** Fond les pièces d'une vraie voiture du jeu par matière : elle ne roulera pas, elle coûte donc moins cher à dessiner. */
function bake(car: THREE.Group): Map<THREE.Material, THREE.BufferGeometry> {
  car.updateMatrixWorld(true);
  const groups = new Map<THREE.Material, THREE.BufferGeometry[]>();
  car.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const source = o.geometry as THREE.BufferGeometry;
    const g = source.index ? source.toNonIndexed() : source.clone();
    const material = o.material as THREE.MeshStandardMaterial;
    // La peinture détaillée a besoin de ses coordonnées d'image.
    const keep = material.map ? ['position', 'normal', 'uv'] : ['position', 'normal'];
    for (const name of Object.keys(g.attributes)) if (!keep.includes(name)) g.deleteAttribute(name);
    groups.set(material, [...(groups.get(material) ?? []), g.applyMatrix4(o.matrixWorld)]);
    source.dispose();
  });
  return new Map([...groups].map(([material, list]) => [material, mergeGeometries(list)!]));
}

/** Les quatre modèles du jeu, exposés devant les stands. Chacun est présent deux fois au plus. */
const SHOWN: [CarModel, Partial<CarSetup>][] = [
  ['rossa', { color: 0xc81a1a, livery: 'racing', spoiler: 'large' }],
  ['kurve', { color: 0xf2f2f0, livery: 'stripes', spoiler: 'large' }],
  ['toro', { color: 0xe0b400, kit: 'race' }],
  ['apex', { color: 0x1767b0, livery: 'bicolor' }],
];

function addPaddock(scene: THREE.Scene, zone: Pad, people: People, random: () => number): void {
  const bays = 7;
  const width = 350;
  const left = -zone.length / 2 + width / 2 + 10;
  const bay = (i: number) => left + (i + 0.5 - bays / 2) * (width / bays);

  const single = (geometry: THREE.BufferGeometry, spots: Spot[], roughness = 0.7) => {
    const crowd = new Crowd(true, roughness);
    for (const spot of spots) crowd.add(locate(zone, spot), spot.color);
    crowd.addTo(scene, geometry);
  };
  single(pitBuilding(width, bays), [{ x: left, z: -105 }]);
  const right = zone.length / 2;
  single(truckModel(), [0xc8322b, 0xf2f2f2, 0x2f6fa8].map((color, i) => ({ x: right - 35 - i * 56, z: -85, color })), 0.45);
  single(tentModel(), [0xffffff, 0xd8443a].map((color, i) => ({ x: right - 45 - i * 75, z: 14, color })), 0.9);

  SHOWN.forEach(([model, look], n) => {
    const car = createCar({ model, color: 0xffffff, wheels: 'sport', spoiler: 'none', livery: 'none', kit: 'none', upgrades: { engine: 0, tires: 0, brakes: 0 }, ...look }, 0.5);
    const places = [n, n + 4].filter((i) => i < bays);
    for (const [material, geometry] of bake(car)) {
      const mesh = new THREE.InstancedMesh(geometry, material, places.length);
      places.forEach((i, k) => mesh.setMatrixAt(k, locate(zone, { x: bay(i), z: i % 3 === 1 ? -72 : -18, turn: -Math.PI / 2 + (i % 3 === 1 ? 0 : (random() - 0.5) * 0.35) })));
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
    }
  });

  // Mécaniciens près des voitures, puis visiteurs sur le terre-plein.
  for (let i = 0; i < bays; i++) {
    for (const side of [-1, 1]) people.add(locate(zone, { x: bay(i) + side * (18 + random() * 3), z: -36 + random() * 34, turn: -side * 1.4 }), false, i % 2 ? 0xc8322b : 0x2f6fa8);
  }
  for (let i = 0; i < 34; i++) people.add(locate(zone, { x: (random() - 0.5) * (zone.length - 30), z: 20 + random() * 14, turn: (random() - 0.5) * 1.6 }), false);

  // Muret entre la voie et le public, et panneaux au-dessus de l'entrée et de la sortie.
  const blocks: Spot[] = [];
  for (let x = -zone.length / 2 + 14; x < zone.length / 2; x += 26) blocks.push({ x, z: LANE.from - 8, color: blocks.length % 2 ? 0xf4f4f4 : 0xc9302a });
  single(part(box(25.4, 9, 5), 0xffffff, 0, 4.5), blocks, 0.6);
  const half = LANE.opening / 2 + 8;
  const doors = LANE.doors.map((x) => ({ x, z: zone.depth / 2 + 2 }));
  single(merge([
    ...[-half, half].map((x) => part(box(5, 74, 5), 0x2b2f36, x, 37)),
    part(box(half * 2 + 5, 20, 5), 0x1f5f99, 0, 68),
  ]), doors);
  const signs = new Crowd(false, 0.6);
  // Lisibles des deux côtés, depuis la piste et depuis le paddock.
  for (const { x, z } of doors) for (const turn of [0, Math.PI]) signs.add(locate(zone, { x, y: 68, z: z + (turn ? -3 : 3), turn }));
  signs.addTo(scene, new THREE.PlaneGeometry(half * 2, 17), tex.banner('PADDOCK'));
}

/** Ligne peinte au sol d'un terrain. */
function stripe(zone: Pad, x: number, z: number, width: number, depth: number, color = 0xf2f2ee): THREE.BufferGeometry {
  return part(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2), color).applyMatrix4(locate(zone, { x, z }));
}

/** Marquage de la voie du paddock : bords blancs, tirets au milieu et seuils jaunes aux ouvertures. */
function laneLines(zone: Pad): THREE.BufferGeometry[] {
  const lines = [stripe(zone, 0, LANE.from + 4, zone.length - 40, 2)];
  const middle = (LANE.from + LANE.to) / 2;
  for (let x = -zone.length / 2 + 40; x < zone.length / 2 - 20; x += 44) lines.push(stripe(zone, x, middle, 20, 2));
  const [a, b] = LANE.doors;
  const half = LANE.opening / 2;
  const edges = [[-zone.length / 2 + 20, a - half], [a + half, b - half], [b + half, zone.length / 2 - 20]];
  for (const [x0, x1] of edges) if (x1 > x0) lines.push(stripe(zone, (x0 + x1) / 2, LANE.to, x1 - x0, 2));
  for (const x of LANE.doors) lines.push(stripe(zone, x, zone.depth / 2 - 4, LANE.opening, 4, 0xf0c22e));
  return lines;
}

const PAINTS = [0xe9eaeb, 0x23262b, 0x8e959b, 0x9f2a26, 0x274f86, 0xc9ccce, 0x3d5a45, 0xb9a27c, 0x5b6067];

function addParking(scene: THREE.Scene, zone: Pad, random: () => number): THREE.BufferGeometry[] {
  const cars = new Crowd(true, 0.4);
  const lines: THREE.BufferGeometry[] = [];
  const bay = 28;
  const columns = Math.floor((zone.length - 20) / bay);
  for (const z of [-60, 60]) {
    for (let i = 0; i <= columns; i++) {
      const x = (i - columns / 2) * bay;
      lines.push(stripe(zone, x, z, 1.4, 58));
      if (i < columns && random() < 0.86) {
        cars.add(locate(zone, { x: x + bay / 2 + (random() - 0.5) * 3, z: z + (random() - 0.5) * 5, turn: (random() < 0.5 ? 1 : -1) * Math.PI / 2 + (random() - 0.5) * 0.05 }), pick(PAINTS, random));
      }
    }
  }
  cars.addTo(scene, parkedCar());
  return lines;
}

/** Sols à poser à plat par world.ts : le bitume des terrains et les lignes blanches du parking. */
export interface VenueGround {
  tarmac: THREE.BufferGeometry | null;
  lines: THREE.BufferGeometry | null;
}

/** Ajoute les tribunes, le paddock, le parking et tous les spectateurs. */
export function addVenue(scene: THREE.Scene, track: Track): VenueGround {
  const venue = placeVenue(track);
  const { zones } = terrainOf(track);
  const pads = (list: Zone[]): Pad[] => list.map((zone) => ({ ...zone, height: zones.get(zone) ?? 0 }));
  const [paddock, parking] = [pads(venue.paddock), pads(venue.parking)];
  const random = seededRandom(track.id.length * 31);
  const people = new People(random);
  addStands(scene, pads(venue.stands), people, random);
  for (const zone of paddock) addPaddock(scene, zone, people, random);
  const lines = [...paddock.flatMap(laneLines), ...parking.flatMap((zone) => addParking(scene, zone, random))];
  for (const fan of placeFans(track)) {
    people.add(new THREE.Matrix4().makeRotationY(-fan.angle).setPosition(fan.x, heightAt(track, fan), fan.y), false);
  }
  people.addTo(scene);

  const slab = (zone: Pad, x: number, z: number, width: number, depth: number) => {
    const g = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * width) / 200, (uv.getY(i) * depth) / 200);
    return g.applyMatrix4(locate(zone, { x, z }));
  };
  const tarmac = [
    ...[...paddock, ...parking].map((zone) => slab(zone, 0, 0, zone.length, zone.depth)),
    // Raccord entre le paddock et le dégagement de la piste, à chaque ouverture.
    ...paddock.flatMap((zone) => LANE.doors.map((x) => slab(zone, x, zone.depth / 2 + 11, LANE.opening, 22))),
  ];
  return { tarmac: tarmac.length ? mergeGeometries(tarmac) : null, lines: lines.length ? mergeGeometries(lines) : null };
}
