import * as THREE from 'three';
import { edgeAt, fromStart, outsideEdge, pitsOf } from '../core/pits';
import { CURB_LENGTH, placeCurbs, placeProps, RADIUS, shoreOf, themeOf, type Prop, type PropKind, type Theme } from '../core/scenery';
import { smoothstep } from '../core/relief';
import { CELL, heightAt, terrainOf } from '../core/terrain';
import { beside, nearestOnTrack, RUNOFF, shapeAt, trackLength } from '../core/track';
import type { Point, Track } from '../core/types';
import { PLANTS, type PlantKind } from './foliage';
import { merge, part } from './parts';
import { addBuildings, addSkyline, bigWheel } from './city';
import { addHorizon, enrichGround } from './horizon';
import { LOOKS, type Look } from './looks';
import { addMeadow } from './meadow';
import { DAY, drifting, skyDome, sunDisc } from './mood';
import { addLamps } from './night';
import { MODELS, THEME_TINTS, TINTS, type ModelKind } from './props';
import { ground, strip, type Station } from './strips';
import { QUALITY } from './quality';
import { GROUND, LEAF, rippled, texturedGround, type Mirrored } from './surfaces';
import * as tex from './textures';
import { tiles } from './tiles';
import { addTrackside, HOMES } from './trackside';
import { addVenue } from './venue';

/** Hauteur des couches de sol au-dessus du terrain, assez écartées pour ne pas scintiller. */
const LIFT = { runoff: 0.3, pad: 0.6, road: 0.9, marks: 1.5, line: 2 };
/** Le terrain passe un peu plus bas que la route, pour ne jamais la traverser. */
const BED = 9;
/** Bande d'herbe entre les glissières et le terrain. */
const VERGE = 150;

/** Une coupe avec la largeur libre du dégagement, à gauche puis à droite. Moindre si une autre portion est tout près. */
interface RoadStation extends Station {
  reach: [number, number];
}

function stationsOf(track: Track): RoadStation[] {
  const length = trackLength(track);
  const count = Math.round(length / 24);
  const half = track.roadWidth / 2;
  return Array.from({ length: count + 1 }, (_, i) => {
    const s = shapeAt(track, (i / count) * length);
    const reach = [-1, 1].map((side) => {
      let free = RUNOFF;
      while (free > 0 && nearestOnTrack(track, beside(s, side * (half + free))).distance < half + free - 3) free -= 10;
      return Math.max(0, free);
    }) as [number, number];
    return { x: s.x, y: s.y, heading: s.heading, along: (i / count) * length, reach };
  });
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
  height: number;
  /** Inclinaison vers l'avant, pour suivre la pente. */
  pitch?: number;
  color?: THREE.ColorRepresentation;
}

const solid = (roughness: number) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, flatShading: true });

function instances(scene: THREE.Scene, geometry: THREE.BufferGeometry, items: Placed[], shadow = true, material = solid(0.85)): void {
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YZX';
  for (const group of tiles(items, (p) => p)) {
    const mesh = new THREE.InstancedMesh(geometry, material, group.length);
    group.forEach((p, i) => {
      dummy.position.set(p.x, p.height, p.y);
      dummy.rotation.set(0, -p.angle, p.pitch ?? 0);
      dummy.scale.setScalar(p.scale ?? 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, new THREE.Color(p.color ?? 0xffffff));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/** Hauteur et pente d'un objet allongé dans le sens de la piste. */
function lying(track: Track, p: Point, angle: number, half: number): { height: number; pitch: number } {
  const [dx, dy] = [Math.cos(angle) * half, Math.sin(angle) * half];
  const [back, front] = [heightAt(track, { x: p.x - dx, y: p.y - dy }), heightAt(track, { x: p.x + dx, y: p.y + dy })];
  return { height: (back + front) / 2, pitch: Math.atan2(front - back, half * 2) };
}

/** Ciel et collines lointaines, centrés sur la caméra par RaceView. */
function addSky(scene: THREE.Scene, theme: Theme, look: Look): void {
  const sky = new THREE.Group();
  sky.name = 'sky';
  scene.add(sky);
  const dome = look.mood ? skyDome(look.mood) : new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), new THREE.MeshBasicMaterial({ map: tex.photo('sky'), side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
  dome.renderOrder = -200;
  dome.frustumCulled = false;
  sky.add(dome);

  addHorizon(sky, look, theme === 'coast');
  const sun = QUALITY.simple ? null : sunDisc(look.mood ?? DAY);
  if (sun) sky.add(sun);
  if (theme === 'city') addSkyline(sky, look);
}

/** Terrain : la grille des hauteurs, creusée sous la route, puis un sol plat jusqu'à l'horizon. */
function addTerrain(scene: THREE.Scene, track: Track, material: THREE.MeshStandardMaterial): void {
  const { area, columns, rows, heights, edge } = terrainOf(track);
  const position = new Float32Array(columns * rows * 3);
  const uv = new Float32Array(columns * rows * 2);
  const index: number[] = [];
  for (let i = 0; i < columns * rows; i++) {
    const [column, row] = [i % columns, Math.floor(i / columns)];
    const p = { x: area.left + column * CELL, y: area.top + row * CELL };
    const dug = BED * (1 - smoothstep(outsideEdge(track, p), 25, VERGE - 10));
    position.set([p.x, heights[i] - dug, p.y], i * 3);
    uv.set([p.x / GRASS, -p.y / GRASS], i * 2);
    if (column + 1 < columns && row + 1 < rows) index.push(i, i + columns, i + 1, i + 1, i + columns, i + columns + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  ground(scene, g, material);

  const far = 12000;
  const [x0, x1] = [area.left - far, area.right + far];
  const south = shoreOf(track)?.beach ?? area.bottom + far;
  for (const [left, top, right, bottom] of [
    [x0, area.top - far, x1, area.top],
    [x0, area.top, area.left, Math.min(south, area.bottom)],
    [area.right, area.top, x1, Math.min(south, area.bottom)],
    [x0, area.bottom, x1, south],
  ]) {
    if (bottom > top) ground(scene, plane(left, top, right, bottom, GRASS).translate(0, edge, 0), material);
  }
}

/** Taille d'un carreau d'herbe. */
const GRASS = 420;

/** Donne son relief à un sol. Sur téléphone, l'image seule suffit. */
function textured(material: THREE.MeshStandardMaterial, kind: keyof typeof GROUND, road?: { wet: number; mirrored: Mirrored }): THREE.MeshStandardMaterial {
  if (QUALITY.simple) return material;
  material.userData.textured = true;
  texturedGround(material, GROUND[kind], road);
  return material;
}

function addRoad(scene: THREE.Scene, track: Track, grass: THREE.MeshStandardMaterial, look: Look, mirrored?: Mirrored): void {
  const half = track.roadWidth / 2;
  const stations = stationsOf(track);
  const runoff = textured(new THREE.MeshStandardMaterial({ map: tex.RUNOFFS[look.runoff](), roughness: 0.9 }), 'runoff');
  const at = (side: number, k: number) => (s: RoadStation) => {
    const width = s.reach[side < 0 ? 0 : 1] * k;
    return { offset: side * (half + width), u: width / RUNOFF };
  };
  ground(scene, strip(track, stations, [1, 0.5, 0].map((k) => at(-1, k)), LIFT.runoff, 256), runoff);
  ground(scene, strip(track, stations, [0, 0.5, 1].map((k) => at(1, k)), LIFT.runoff, 256), runoff);

  // Talus d'herbe, du bord du dégagement au terrain. Il plonge un peu à la fin, et s'efface entre deux portions voisines.
  const verge = (side: number, k: number) => (s: RoadStation) => {
    const free = s.reach[side < 0 ? 0 : 1];
    const width = free < RUNOFF ? 0 : VERGE;
    // Du côté des stands, l'herbe commence après la voie.
    const from = free < RUNOFF ? half + free : edgeAt(track, s.along, side);
    const p = side * (from + width * k);
    return { offset: p, u: p / GRASS, drop: k === 1 ? 4 : 0 };
  };
  ground(scene, strip(track, stations, [1, 0.6, 0.3, 0].map((k) => verge(-1, k)), 0, GRASS), grass);
  ground(scene, strip(track, stations, [0, 0.3, 0.6, 1].map((k) => verge(1, k)), 0, GRASS), grass);

  const across = [-1, -0.5, 0, 0.5, 1].map((k) => () => ({ offset: k * half, u: (k + 1) / 2 }));
  const asphalt = tex.photo('asphalt');
  asphalt.repeat.set(3, 3);
  ground(scene, strip(track, stations, across, LIFT.road, track.roadWidth), textured(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.82 }), 'asphalt', mirrored && { wet: (look.mood ?? DAY).wet, mirrored }));
  ground(scene, strip(track, stations, across, LIFT.marks, track.roadWidth), new THREE.MeshStandardMaterial({ map: tex.roadMarks(), transparent: true, depthWrite: false, roughness: 0.82 }));

  const start = shapeAt(track, 0);
  const place = (mesh: THREE.Object3D, x: number, y: number, z: number) => {
    const holder = new THREE.Group();
    holder.position.set(start.x, heightAt(track, start), start.y);
    holder.rotation.y = -start.heading;
    mesh.position.set(x, y, z);
    holder.add(mesh);
    scene.add(holder);
  };
  const line = [-16, 0, 16].map((along) => ({ ...shapeAt(track, along), along }));
  const width = 1 - 6 / half;
  const finish = strip(track, line, [-width, 0, width].map((k) => () => ({ offset: k * half, u: 0 })), LIFT.line, 32);
  // Le damier est plus long que haut : sa longueur va en travers de la route.
  const uv = finish.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (i % 3) / 2, Math.floor(i / 3) / 2);
  ground(scene, finish, new THREE.MeshStandardMaterial({ map: tex.checker(), transparent: true, depthWrite: false, roughness: 0.7 }));

  // Portique de départ.
  const span = track.roadWidth + 60;
  const frame = merge([
    part(new THREE.BoxGeometry(8, 130, 8), 0x2b2f36, 0, 35, -span / 2),
    part(new THREE.BoxGeometry(8, 130, 8), 0x2b2f36, 0, 35, span / 2),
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
  instances(scene, block(), placeCurbs(track).map((c) => ({ ...c, ...lying(track, c, c.angle, CURB_LENGTH / 2), color: c.red ? 0xc9302a : 0xf4f4f4 })), false, solid(0.6));

  const pits = pitsOf(track);
  const rails: Placed[] = [];
  const spacing = 40;
  const steps = Math.floor(trackLength(track) / spacing);
  for (let i = 0; i < steps; i++) {
    const along = i * spacing;
    const [s, next] = [shapeAt(track, along), shapeAt(track, along + spacing)];
    for (const side of [-1, 1]) {
      // Devant le paddock, les garages ferment la voie des stands.
      if (side === pits.side && Math.abs(fromStart(track, along)) < pits.half + 45) continue;
      const offset = edgeAt(track, along, side) + 4;
      const p = beside(s, side * offset);
      // Pas de glissière là où elle tomberait sur une autre partie du circuit.
      if (nearestOnTrack(track, p).distance < offset - 6) continue;
      const q = beside(next, side * (edgeAt(track, along + spacing, side) + 4));
      // Au creux d'une épingle, les glissières se rejoindraient en un seul point.
      if ((q.x - p.x) * Math.cos(s.heading) + (q.y - p.y) * Math.sin(s.heading) < spacing * 0.2) continue;
      const angle = Math.atan2(q.y - p.y, q.x - p.x);
      rails.push({ ...p, angle, ...lying(track, p, angle, 20) });
    }
  }
  instances(scene, merge([
    part(new THREE.BoxGeometry(3, 15, 3), 0x7f878d, 0, 7.5),
    part(new THREE.BoxGeometry(52, 4, 2), 0xd3d8db, 0, 13),
    part(new THREE.BoxGeometry(52, 4, 2), 0xb7bec3, 0, 7),
  ]), rails, true, solid(0.45));
}

/** Arbres et buissons : le bois d'un côté, le feuillage découpé de l'autre. */
function addPlants(scene: THREE.Scene, kind: PlantKind, items: Placed[]): void {
  const { solid: wood, leaves, picture } = PLANTS[kind]();
  if (wood) instances(scene, wood, items.map((p) => ({ ...p, color: 0xffffff })), true, solid(1));
  instances(scene, leaves, items, true, new THREE.MeshStandardMaterial({ name: LEAF, map: picture(), alphaTest: 0.4, vertexColors: true, roughness: 1 }));
}

/** Un modèle large repose sur son point le plus bas : aucun coin ne flotte. */
function footing(track: Track, p: Prop): number {
  const r = RADIUS[p.kind] * p.scale * 0.6;
  if (p.kind === 'tree' || p.kind === 'oak' || p.kind === 'palm' || p.kind === 'fir') return heightAt(track, p) - 1.5;
  return Math.min(...[[0, 0], [r, r], [r, -r], [-r, r], [-r, -r]].map(([x, y]) => heightAt(track, { x: p.x + x, y: p.y + y })));
}

const GROUNDS: Record<Look['ground'], () => THREE.Texture> = { grass: () => tex.photo('grass'), asphalt: () => tex.photo('asphalt'), gravel: tex.gravel, sand: tex.dunes };

/** Grande roue, au large de la piste, du côté où la place ne manque pas. */
function addWheel(scene: THREE.Scene, track: Track): void {
  const total = trackLength(track);
  const spots = [-1, 1].flatMap((side) => Array.from({ length: 60 }, (_, i) => beside(shapeAt(track, (i / 60) * total), side * 1150)));
  const p = spots.reduce((best, q) => (nearestOnTrack(track, q).distance > nearestOnTrack(track, best).distance ? q : best));
  const near = shapeAt(track, nearestOnTrack(track, p).progress * total);
  const wheel = bigWheel();
  wheel.name = 'wheel';
  wheel.position.set(p.x, heightAt(track, p) - 6, p.y);
  wheel.rotation.y = Math.atan2(near.x - p.x, near.y - p.y) + 0.35;
  scene.add(wheel);
}

/** Construit tout le circuit. Les voitures et la caméra viennent de RaceView. */
export function buildWorld(track: Track, mirrored?: Mirrored): THREE.Scene {
  const scene = new THREE.Scene();
  const theme = themeOf(track);
  const look = LOOKS[theme];
  scene.fog = new THREE.Fog(look.haze, ...(look.fog ?? [2600, 9000]));
  addSky(scene, theme, look);

  const grass = textured(enrichGround(new THREE.MeshStandardMaterial({ map: GROUNDS[look.ground](), roughness: 1 }), look.soil), look.ground);
  addTerrain(scene, track, grass);
  const shore = shoreOf(track);
  if (shore) {
    const { left, right } = terrainOf(track).area;
    const [x0, x1, z1] = [left - 12000, right + 12000, shore.sea + 14000];
    ground(scene, plane(x0, shore.beach, x1, shore.sea + 20, 200), new THREE.MeshStandardMaterial({ map: tex.sand(), roughness: 1 }));
    ground(scene, plane(x0, shore.sea - 5, x1, shore.sea + 9, 200).translate(0, 1, 0), new THREE.MeshStandardMaterial({ color: 0xf4fbfc }));
    const sea = new THREE.MeshStandardMaterial({ map: tex.water(), roughness: 0.25, metalness: 0.1 });
    if (!QUALITY.simple) {
      sea.userData.textured = true;
      rippled(sea);
    }
    const water = ground(scene, plane(x0, shore.sea, x1, z1, 420).translate(0, 0.5, 0), sea);
    if (sea.userData.tick) water.onBeforeRender = sea.userData.tick;
  }

  addRoad(scene, track, grass, look, mirrored);
  addCurbsAndRails(scene, track);
  addTrackside(scene, track, look);
  if (look.mood?.night) addLamps(scene, track);
  if (look.mood?.drift) scene.add(drifting(look.mood.drift));
  if (theme === 'city') addWheel(scene, track);
  addMeadow(scene, track, look);
  const { tarmac, lines } = addVenue(scene, track);
  if (tarmac) ground(scene, tarmac.translate(0, LIFT.pad, 0), textured(new THREE.MeshStandardMaterial({ map: tex.photo('asphalt'), color: 0xd8dadc, roughness: 0.9 }), 'asphalt'));
  if (lines) ground(scene, lines.translate(0, LIFT.pad + 0.6, 0), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));

  const byKind = new Map<PropKind, Prop[]>();
  for (const p of placeProps(track)) byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), p]);
  addBuildings(scene, [...(byKind.get('tower') ?? []), ...(byKind.get('block') ?? [])].map((p) => ({ ...p, height: footing(track, p) })));
  for (const [kind, props] of byKind) {
    if (kind === 'tower' || kind === 'block') continue;
    const floating = kind === 'boat' || kind === 'parasol';
    const items = props.map((p) => ({ ...p, height: floating ? 0.5 : footing(track, p), color: (THEME_TINTS[theme]?.[kind] ?? TINTS[kind])?.[p.variant] }));
    if (kind in PLANTS) addPlants(scene, kind as PlantKind, items);
    else if (kind === 'house') instances(scene, HOMES[look.homes](), items);
    else instances(scene, MODELS[kind as ModelKind](), items);
  }
  return scene;
}
