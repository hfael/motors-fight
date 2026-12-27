import * as THREE from 'three';
import { pitLane, pitsOf, pitWall } from '../core/pits';
import { heightAt } from '../core/terrain';
import { beside, shapeAt } from '../core/track';
import type { Track } from '../core/types';
import { merge, part } from './parts';
import { ground, stationsBetween, strip, type Station } from './strips';
import { QUALITY } from './quality';
import { GROUND, texturedGround } from './surfaces';
import * as tex from './textures';

/** Couches du sol, entre le dégagement et la route de world.ts. */
const SURFACE = 0.45;
const PAINT = 1.25;
/** Voie rapide, le long du muret. Le reste sert aux arrêts devant les garages. */
const FAST = 62;
const SPEED_LIMIT = 60;
const WHITE = 0xf4f4f0;

interface Staff {
  add(matrix: THREE.Matrix4, seated: boolean, color?: number): void;
}

const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);

/** Voie des stands : bitume, marquage, muret, postes des équipes et panneaux. Les garages sont dans venue.ts. */
export function addPitLane(scene: THREE.Scene, track: Track, staff: Staff): void {
  const { side, half, taper } = pitsOf(track);
  const road = track.roadWidth / 2;
  const end = half + taper + 40;
  const stations = stationsBetween(track, -end, end);
  const lane = (s: Station) => pitLane(track, s.along)!;
  /** Range les colonnes de gauche à droite, quel que soit le côté des stands. */
  const across = (from: (s: Station) => number, to: (s: Station) => number, steps = 1) =>
    Array.from({ length: steps + 1 }, (_, i) => (s: Station) => {
      const k = side > 0 ? i / steps : 1 - i / steps;
      return { offset: side * (from(s) + (to(s) - from(s)) * k), u: (from(s) + (to(s) - from(s)) * k) / 200 };
    });

  const asphalt = new THREE.MeshStandardMaterial({ map: tex.photo('asphalt'), color: 0xd8dadc, roughness: 0.9 });
  if (!QUALITY.simple) {
    asphalt.userData.textured = true;
    texturedGround(asphalt, GROUND.asphalt);
  }
  ground(scene, strip(track, stations, across(() => road, (s) => lane(s).outer, 3), SURFACE, 200), asphalt);

  // Lignes le long de la voie, puis limites de vitesse en travers.
  const paint = new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.75 });
  const line = (at: (s: Station) => number, list: Station[], width = 3) => {
    if (list.length > 1) ground(scene, strip(track, list, across((s) => at(s) - width / 2, (s) => at(s) + width / 2), PAINT, 200), paint);
  };
  for (const list of [stations.filter((s) => s.along < 0), stations.filter((s) => s.along >= 0)]) {
    line((s) => lane(s).inner + 4, list.filter((s) => lane(s).inner > road + 3));
    line((s) => lane(s).outer - 5, list.filter((s) => Math.abs(s.along) > half + 24 && lane(s).outer > road + 10));
  }
  line((s) => lane(s).inner + FAST, stationsBetween(track, -half - 30, half + 30));
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf0c22e, roughness: 0.75 });
  for (const along of [-half - 50, half + 50]) {
    ground(scene, strip(track, stationsBetween(track, along - 5, along + 5, 5), across((s) => lane(s).inner + 6, (s) => lane(s).outer - 7, 3), PAINT, 200), yellow);
  }

  // Zébras entre la piste et la voie, là où elles se séparent.
  for (const direction of [-1, 1]) {
    for (let d = half + 60; d < half + taper; d += 40) {
      const { inner } = pitLane(track, d)!;
      if (inner < road + 10 || pitWall(track, d) !== null) continue;
      // Une bande en biais, du bord de la piste au bord de la voie.
      const ends = [direction * d, direction * (d - 34)];
      const list = stationsBetween(track, Math.min(...ends), Math.max(...ends), 6);
      line((s) => road + 6 + ((inner - road - 8) * (d - Math.abs(s.along))) / 34, list, 7);
    }
  }

  /** Repère posé au sol : x dans le sens de la course, z vers la droite. */
  const frame = (along: number, offset: number, y = 0, turn = 0): THREE.Matrix4 => {
    const s = shapeAt(track, along);
    const p = beside(s, side * offset);
    return new THREE.Matrix4().makeRotationY(-s.heading + turn).setPosition(p.x, heightAt(track, p) + y, p.y);
  };
  const instanced = (geometry: THREE.BufferGeometry, places: THREE.Matrix4[], roughness = 0.75) => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness }), places.length);
    places.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  };

  // Muret en béton, coiffé de rouge et de blanc, avec un amortisseur à chaque bout.
  const step = 24;
  const wall: THREE.Matrix4[][] = [[], []];
  let last = 0;
  for (let along = 0; pitWall(track, along) !== null; along += step) last = along;
  for (let along = -last; along < last; along += step) {
    const [a, b] = [pitWall(track, along)!, pitWall(track, along + step)!];
    wall[Math.abs(Math.round(along / step)) % 2].push(frame(along + step / 2, (a + b) / 2, 0, -side * Math.atan2(b - a, step)));
  }
  wall.forEach((places, i) => instanced(merge([
    part(box(step + 1, 12, 7), 0xc9cdd0, 0, 6),
    part(box(step + 1, 1, 10), 0xb3b8bc, 0, 0.7),
    part(box(step + 1, 2.4, 7.6), i ? 0xc9302a : WHITE, 0, 13),
  ]), places));
  const tires = [0, 1, 2].flatMap((row) => [0, 1, 2].map((k) => part(new THREE.CylinderGeometry(5, 5, 4, 12), k === 1 ? WHITE : 0x1b1d20, row * 9, 2.2 + k * 4.2)));
  instanced(merge(tires), [frame(-last - 30, pitWall(track, last)!), frame(last + 12, pitWall(track, last)!)]);

  // Postes des équipes contre le muret : un toit, des écrans et deux ingénieurs assis face à la piste.
  const perches: THREE.Matrix4[] = [];
  for (let x = -half + 76; x <= half - 76; x += 76) {
    const at = pitWall(track, x)! + 3;
    // Le modèle regarde vers -z : on le tourne vers la piste.
    perches.push(frame(x, at, 0, side > 0 ? 0 : Math.PI));
    for (const k of [-7, 7]) staff.add(frame(x + k, at + 3, 9, side > 0 ? Math.PI : 0), true, [0xc8322b, 0x2f6fa8, 0xe0a92e, 0x3c7d55][Math.abs(Math.round(x / 76)) % 4]);
  }
  instanced(merge([
    part(box(40, 1.6, 15), 0x23272d, 0, 37, 2),
    part(box(40, 5, 1), 0xc8322b, 0, 35, -5.5),
    ...[-18, 18].flatMap((x) => [part(box(1.4, 37, 1.4), 0x3a4047, x, 18.5, 7), part(box(1.4, 23, 1.4), 0x3a4047, x, 25, -4)]),
    part(box(36, 1.4, 8), 0x3a4047, 0, 8.5, 4),
    ...[-12, 0, 12].map((x) => part(box(10, 6.5, 1), 0x14304a, x, 28, -4)),
  ]), perches, 0.5);

  // Panneau d'entrée au bord de la piste, limitation de vitesse, et feu vert à la sortie.
  const posts = (spread: number, height: number) => merge([-spread, spread].map((x) => part(box(2.4, height, 2.4), 0x6d757c, x, height / 2)));
  const board = (texture: THREE.Texture, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: texture, transparent: true, alphaTest: 0.5, roughness: 0.6 }));
    mesh.applyMatrix4(matrix);
    scene.add(mesh);
  };
  // Face aux voitures qui arrivent.
  const facing = -Math.PI / 2;
  const entry = -half - taper * 0.62;
  const outside = (along: number) => Math.max(road + 130, pitLane(track, along)!.outer);
  instanced(posts(36, 40), [frame(entry, outside(entry) + 48, 0, facing)]);
  board(tex.banner(side < 0 ? '← STANDS' : 'STANDS →', '#17548f'), new THREE.PlaneGeometry(96, 20), frame(entry, outside(entry) + 48, 46, facing));
  const limit = -half - 60;
  instanced(posts(0.1, 34), [frame(limit, outside(limit) + 16, 0, facing)]);
  board(tex.speedSign(SPEED_LIMIT), new THREE.CircleGeometry(11, 28), frame(limit - 2, outside(limit) + 16, 38, facing));
  const exit = half + 56;
  instanced(merge([
    part(box(2.4, 34, 2.4), 0x6d757c, 0, 17),
    part(box(9, 20, 6), 0x15181c, 0, 40),
    part(new THREE.SphereGeometry(2.8, 12, 8), 0x3a1512, 0, 44.5, 3),
    part(new THREE.SphereGeometry(2.8, 12, 8), 0x38ff6a, 0, 35.8, 3),
  ]), [frame(exit, outside(exit) + 16, 0, facing)]);
}
