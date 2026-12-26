import * as THREE from 'three';
import { BEACH_Y, beside, CURB_LENGTH, grandstandSpot, placeCurbs, placeProps, SEA_Y, shapeAt, STAND_LENGTH, themeOf, type Prop, type PropKind } from '../core/scenery';
import { nearestOnTrack, RUNOFF, trackLength } from '../core/track';
import type { Point, Track } from '../core/types';
import { merge, MODELS, part, TINTS } from './props';
import * as tex from './textures';

const SKY_TOP = 0x3f7fc4;
const HORIZON = 0xcfe0ea;

/** Surfaces à plat : dessinées avant tout le reste et dans cet ordre, donc sans scintillement entre elles. */
function flat(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial, order: number): THREE.Mesh {
  material.depthWrite = false;
  material.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = order - 100;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

/** Bande qui suit la piste, entre deux écarts à la ligne centrale. */
function ribbon(track: Track, from: number, to: number, repeat: number): THREE.BufferGeometry {
  const length = trackLength(track);
  const steps = Math.round(length / 20);
  const turns = Math.round(length / repeat);
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = shapeAt(track, (i / steps) * length);
    for (const [k, offset] of [from, to].entries()) {
      const p = beside(s, offset);
      position.push(p.x, 0, p.y);
      uv.push(k, (i / steps) * turns);
    }
    // Faces tournées vers le haut, que la bande aille vers la droite ou vers la gauche.
    const [a, b] = from < to ? [1, 0] : [0, 1];
    if (i < steps) index.push(i * 2 + b, i * 2 + a, i * 2 + 2 + b, i * 2 + a, i * 2 + 2 + a, i * 2 + 2 + b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  return g;
}

function plane(x0: number, z0: number, x1: number, z1: number, tile: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0)) / tile, (uv.getY(i) * (z1 - z0)) / tile);
  return g;
}

interface Placed extends Point {
  angle: number;
  scale?: number;
  height?: number;
  color?: number;
}

function instances(scene: THREE.Scene, geometry: THREE.BufferGeometry, items: Placed[], shadow = true, roughness = 0.85): void {
  if (items.length === 0) return;
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness, flatShading: true }), items.length);
  const dummy = new THREE.Object3D();
  items.forEach((p, i) => {
    dummy.position.set(p.x, p.height ?? 0, p.y);
    dummy.rotation.y = -p.angle;
    dummy.scale.setScalar(p.scale ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, new THREE.Color(p.color ?? 0xffffff));
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  scene.add(mesh);
}

function addSky(scene: THREE.Scene, coast: boolean): void {
  const sky = new THREE.SphereGeometry(9000, 24, 16);
  const position = sky.getAttribute('position');
  const colors: number[] = [];
  const [top, low] = [new THREE.Color(SKY_TOP), new THREE.Color(HORIZON)];
  for (let i = 0; i < position.count; i++) {
    const t = Math.min(1, Math.max(0, position.getY(i) / 5000));
    colors.push(...low.clone().lerp(top, Math.sqrt(t)).toArray());
  }
  sky.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const dome = new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
  dome.position.set(2000, 0, 1500);
  dome.renderOrder = -200;
  scene.add(dome);

  // Trois rangées de collines, de plus en plus bleues avec la distance.
  for (const [layer, [radius, height, color]] of ([[7600, 1150, 0x8fa9c0], [6400, 720, 0x6f8c93], [5300, 380, 0x5d7a5c]] as const).entries()) {
    const points: number[] = [];
    const index: number[] = [];
    const count = 140;
    for (let i = 0; i <= count; i++) {
      const a = (i / count) * Math.PI * 2;
      // Côté mer, pas de collines : l'horizon reste dégagé.
      const open = coast ? Math.min(1, Math.max(0, (0.35 - Math.sin(a)) * 3)) : 1;
      const wave = 0.55 + 0.25 * Math.sin(a * 5 + layer * 2) + 0.14 * Math.sin(a * 13 + layer) + 0.08 * Math.sin(a * 31 + layer * 5);
      points.push(2000 + Math.cos(a) * radius, -20, 1500 + Math.sin(a) * radius);
      points.push(2000 + Math.cos(a) * radius, -20 + height * wave * open, 1500 + Math.sin(a) * radius);
      if (i < count) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(index);
    const hills = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false, depthWrite: false, toneMapped: false }));
    hills.renderOrder = -190 + layer;
    scene.add(hills);
  }

  const clouds: Placed[] = Array.from({ length: 26 }, (_, i) => ({
    x: 2000 + Math.cos(i * 2.4) * (2600 + (i % 5) * 700),
    y: 1500 + Math.sin(i * 2.4) * (2600 + (i % 5) * 700),
    height: 1300 + (i % 4) * 240,
    angle: i,
    scale: 1 + (i % 3) * 0.5,
  }));
  const puff = merge([[0, 0, 170], [150, -10, 120], [-160, -15, 130], [60, 40, 110]].map(([x, y, r]) => part(new THREE.IcosahedronGeometry(r, 2), 0xffffff, x, y, 0, [1, 0.35, 0.7])));
  const cloudMesh = new THREE.InstancedMesh(puff, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, fog: false, toneMapped: false }), clouds.length);
  clouds.forEach((c, i) => cloudMesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(c.x, c.height, c.y), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.angle), new THREE.Vector3().setScalar(c.scale!))));
  scene.add(cloudMesh);
}

function addRoad(scene: THREE.Scene, track: Track): void {
  const half = track.roadWidth / 2;
  const side = tex.runoff();
  flat(scene, ribbon(track, half, half + RUNOFF, 256), new THREE.MeshStandardMaterial({ map: side, roughness: 0.9 }), 5);
  flat(scene, ribbon(track, -half, -half - RUNOFF, 256), new THREE.MeshStandardMaterial({ map: side, roughness: 0.9 }), 5);
  flat(scene, ribbon(track, -half, half, track.roadWidth), new THREE.MeshStandardMaterial({ map: tex.asphalt(), roughness: 0.82 }), 6);

  const start = shapeAt(track, 0);
  const place = (mesh: THREE.Object3D, x: number, y: number, z: number) => {
    const holder = new THREE.Group();
    holder.position.set(start.x, 0, start.y);
    holder.rotation.y = -start.heading;
    mesh.position.set(x, y, z);
    holder.add(mesh);
    scene.add(holder);
  };
  const lineGeometry = new THREE.PlaneGeometry(track.roadWidth - 12, 32).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
  const line = flat(scene, lineGeometry, new THREE.MeshStandardMaterial({ map: tex.checker(), roughness: 0.7 }), 7);
  place(line, 0, 0, 0);

  // Portique de départ.
  const span = track.roadWidth + 60;
  const frame = merge([
    part(new THREE.BoxGeometry(8, 100, 8), 0x2b2f36, 0, 50, -span / 2),
    part(new THREE.BoxGeometry(8, 100, 8), 0x2b2f36, 0, 50, span / 2),
    part(new THREE.BoxGeometry(12, 6, span + 8), 0x2b2f36, 0, 99),
    part(new THREE.BoxGeometry(12, 6, span + 8), 0x2b2f36, 0, 66),
  ]);
  const gantry = new THREE.Mesh(frame, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }));
  gantry.castShadow = true;
  place(gantry, 0, 0, 0);
  const text = tex.banner('MOTORS FIGHT');
  for (const facing of [-1, 1]) {
    const board = new THREE.Mesh(new THREE.PlaneGeometry(span, 28), new THREE.MeshStandardMaterial({ map: text, roughness: 0.6 }));
    board.rotation.y = (facing * Math.PI) / 2;
    place(board, facing * 7, 82.5, 0);
  }
}

function addCurbsAndRails(scene: THREE.Scene, track: Track): void {
  const block = () => part(new THREE.BoxGeometry(CURB_LENGTH + 1, 2.4, 17), 0xffffff, 0, 0.6);
  instances(scene, block(), placeCurbs(track).map((c) => ({ ...c, color: c.red ? 0xc9302a : 0xf4f4f4 })), false, 0.6);

  const rails: Placed[] = [];
  const spacing = 40;
  const steps = Math.floor(trackLength(track) / spacing);
  for (let i = 0; i < steps; i++) {
    const s = shapeAt(track, i * spacing);
    for (const side of [-1, 1]) {
      const offset = track.roadWidth / 2 + RUNOFF + 4;
      const p = beside(s, side * offset);
      // Pas de glissière là où elle tomberait sur une autre partie du circuit.
      if (nearestOnTrack(track, p).distance < offset - 6) continue;
      rails.push({ ...p, angle: s.heading });
    }
  }
  instances(scene, merge([
    part(new THREE.BoxGeometry(3, 15, 3), 0x7f878d, 0, 7.5),
    part(new THREE.BoxGeometry(52, 4, 2), 0xd3d8db, 0, 13),
    part(new THREE.BoxGeometry(52, 4, 2), 0xb7bec3, 0, 7),
  ]), rails, true, 0.45);
}

function addGrandstand(scene: THREE.Scene, track: Track): void {
  const spot = grandstandSpot(track);
  const group = new THREE.Group();
  group.position.set(spot.x, 0, spot.y);
  group.rotation.y = -spot.angle;
  const rows = 7;
  const depth = 13;
  const parts = Array.from({ length: rows }, (_, i) => part(new THREE.BoxGeometry(STAND_LENGTH, 10 + i * 9, depth), i % 2 ? 0xa9afb4 : 0xbfc5c9, 0, (10 + i * 9) / 2, 30 - i * depth));
  parts.push(part(new THREE.BoxGeometry(STAND_LENGTH + 20, 4, 110), 0xe8ecef, 0, 124, -10, [1, 1, 1], [0.08, 0, 0]));
  for (const x of [-0.5, -0.17, 0.17, 0.5]) parts.push(part(new THREE.BoxGeometry(6, 122, 6), 0x59626b, x * STAND_LENGTH, 61, -58));
  const stand = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  stand.castShadow = stand.receiveShadow = true;
  group.add(stand);

  const palette = [0xd94f45, 0x3d7fc0, 0xf0c04a, 0xf3f3f3, 0x4a9a63, 0x2c2f36, 0xe58a3c];
  const seats = Math.floor(STAND_LENGTH / 9);
  const crowd = new THREE.InstancedMesh(
    merge([part(new THREE.BoxGeometry(5, 8, 4), 0xffffff, 0, 4), part(new THREE.IcosahedronGeometry(2.4, 0), 0xf0cdb0, 0, 10.4)]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    rows * seats,
  );
  const empty = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < rows * seats; i++) {
    const row = i % rows;
    const seat = Math.floor(i / rows);
    const taken = (i * 7919) % 10 < 8;
    crowd.setMatrixAt(i, taken ? new THREE.Matrix4().makeTranslation((seat - seats / 2 + 0.5) * 9, 10 + row * 9, 31 - row * depth) : empty);
    crowd.setColorAt(i, new THREE.Color(palette[(i * 31 + row * 17) % palette.length]));
  }
  group.add(crowd);
  scene.add(group);
}

/** Construit tout le circuit. Les voitures et la caméra viennent de RaceView. */
export function buildWorld(track: Track): THREE.Scene {
  const scene = new THREE.Scene();
  const coast = themeOf(track) === 'coast';
  scene.fog = new THREE.Fog(HORIZON, 2200, 9000);
  addSky(scene, coast);

  const ground = coast ? tex.grass() : tex.gravel();
  flat(scene, plane(-5500, -6000, 9500, 9000, 420), new THREE.MeshStandardMaterial({ map: ground, roughness: 1 }), 0);
  if (coast) {
    flat(scene, plane(-5500, BEACH_Y, 9500, SEA_Y + 20, 200), new THREE.MeshStandardMaterial({ map: tex.sand(), roughness: 1 }), 1);
    flat(scene, plane(-5500, SEA_Y, 9500, 9000, 420), new THREE.MeshStandardMaterial({ map: tex.water(), roughness: 0.25, metalness: 0.1 }), 2);
    flat(scene, plane(-5500, SEA_Y - 5, 9500, SEA_Y + 9, 200), new THREE.MeshStandardMaterial({ color: 0xf4fbfc }), 3);
  }

  addRoad(scene, track);
  addCurbsAndRails(scene, track);
  addGrandstand(scene, track);

  const byKind = new Map<PropKind, Prop[]>();
  for (const p of placeProps(track)) byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);
  for (const [kind, props] of byKind) {
    instances(scene, MODELS[kind](), props.map((p) => ({ ...p, color: TINTS[kind]?.[p.variant] })));
  }
  return scene;
}
