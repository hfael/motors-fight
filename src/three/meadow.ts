import * as THREE from 'three';
import { edgeAt, outsideEdge } from '../core/pits';
import { inZone, placeVenue, seededRandom, shoreOf, type Field, placeFields } from '../core/scenery';
import { heightAt } from '../core/terrain';
import { beside, shapeAt, trackLength } from '../core/track';
import type { Point, Track } from '../core/types';
import { Cards } from './foliage';
import { LEAF } from './surfaces';
import type { Growth, Look } from './looks';
import { paint } from './textures';
import { tiles } from './tiles';

type Tuft = Growth['kind'] | 'vine' | 'wheat';

/** Couleurs des brins, des fleurs, et taille d'une touffe. */
const TUFTS: Record<Tuft, { hue: [number, number]; light: [number, number]; flowers: string[]; count: number; width: number; height: number }> = {
  grass: { hue: [78, 26], light: [24, 24], flowers: [], count: 0, width: 30, height: 15 },
  dry: { hue: [44, 18], light: [40, 28], flowers: [], count: 0, width: 28, height: 19 },
  lavender: { hue: [95, 25], light: [30, 16], flowers: ['#7a5bb8', '#8f6fd0', '#6a4aa6', '#a288dc'], count: 230, width: 30, height: 19 },
  poppy: { hue: [84, 26], light: [28, 20], flowers: ['#d8281c', '#ee4030', '#c01c14'], count: 26, width: 30, height: 17 },
  broom: { hue: [88, 20], light: [22, 16], flowers: ['#f2c81e', '#ffdc3c', '#e0b010'], count: 200, width: 36, height: 28 },
  alpine: { hue: [92, 22], light: [26, 20], flowers: ['#ffffff', '#f2d43a', '#6d8ae0', '#e88fc0'], count: 34, width: 28, height: 13 },
  fern: { hue: [18, 32], light: [24, 26], flowers: [], count: 0, width: 32, height: 17 },
  steppe: { hue: [46, 16], light: [34, 26], flowers: [], count: 0, width: 22, height: 12 },
  vine: { hue: [80, 28], light: [22, 20], flowers: [], count: 0, width: 34, height: 26 },
  wheat: { hue: [40, 10], light: [50, 20], flowers: [], count: 0, width: 34, height: 18 },
};

/** Image d'une touffe : des brins qui partent du sol, puis les fleurs au bout. */
function tuftPicture(kind: Tuft): THREE.Texture {
  const { hue, light, flowers, count } = TUFTS[kind];
  const texture = paint(256, 128, (c, w, h) => {
    const random = seededRandom(kind.length * 131 + count);
    c.lineCap = 'round';
    for (let i = 0; i < (kind === 'vine' ? 0 : 230); i++) {
      const x = w * (0.08 + 0.84 * random());
      const tall = h * (0.35 + 0.6 * random()) * (1 - 0.55 * Math.abs(x / w - 0.5) * 2 * random());
      const lean = (random() - 0.5) * 46;
      c.strokeStyle = `hsl(${hue[0] + random() * hue[1]}, ${34 + random() * 18}%, ${light[0] + random() * light[1]}%)`;
      c.lineWidth = 1.6 + random() * 1.8;
      c.beginPath();
      c.moveTo(x, h);
      c.quadraticCurveTo(x, h - tall * 0.6, x + lean, h - tall);
      c.stroke();
    }
    if (kind === 'vine') {
      c.strokeStyle = '#5b4632';
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(w * 0.5, h);
      c.lineTo(w * 0.5, h * 0.5);
      c.stroke();
      for (let i = 0; i < 420; i++) {
        c.fillStyle = `hsl(${hue[0] + random() * hue[1]}, ${38 + random() * 14}%, ${light[0] + random() * light[1]}%)`;
        c.beginPath();
        c.ellipse(w * random(), h * (0.08 + 0.56 * random()), 7, 5, random() * 6, 0, Math.PI * 2);
        c.fill();
      }
    }
    for (let i = 0; i < count; i++) {
      c.fillStyle = flowers[Math.floor(random() * flowers.length)];
      c.beginPath();
      // La lavande porte ses fleurs en épis, les autres en boutons ronds.
      if (kind === 'lavender') c.ellipse(w * (0.08 + 0.84 * random()), h * (0.06 + 0.48 * random()), 2.6, 6.5, (random() - 0.5) * 0.6, 0, Math.PI * 2);
      else c.arc(w * (0.08 + 0.84 * random()), h * (0.08 + 0.5 * random()), 3.4 + random() * 2.6, 0, Math.PI * 2);
      c.fill();
    }
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/** Deux images croisées, éclairées comme le sol pour s'y fondre. */
function tuftModel(kind: Tuft, crossed: boolean): THREE.BufferGeometry {
  const { width, height } = TUFTS[kind];
  const out = new Cards();
  const up = new THREE.Vector3(0, 1, 0);
  for (const a of crossed ? [0.4, 0.4 + Math.PI / 2] : [0, 1.1]) {
    const side = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(width / 2);
    const top = up.clone().multiplyScalar(height);
    out.add([side.clone().negate(), side.clone(), side.clone().add(top), side.clone().negate().add(top)], [up, up, up, up], [0.72, 0.72, 1.12, 1.12]);
  }
  return out.build();
}

interface Sown extends Point {
  scale: number;
  turn: number;
  shade: number;
}

function sow(scene: THREE.Scene, track: Track, kind: Tuft, spots: Sown[], crossed = true): void {
  if (spots.length === 0) return;
  const geometry = tuftModel(kind, crossed);
  const material = new THREE.MeshStandardMaterial({ name: LEAF, map: tuftPicture(kind), alphaTest: 0.35, vertexColors: true, roughness: 1 });
  const dummy = new THREE.Object3D();
  for (const group of tiles(spots, (p) => p)) {
    const mesh = new THREE.InstancedMesh(geometry, material, group.length);
    group.forEach((p, i) => {
      dummy.position.set(p.x, heightAt(track, p) - 1, p.y);
      dummy.rotation.set(0, p.turn, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, new THREE.Color().setScalar(p.shade));
    });
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

/** Herbes hautes et fleurs le long des glissières, puis champs cultivés. */
export function addMeadow(scene: THREE.Scene, track: Track, look: Look): void {
  const random = seededRandom(track.id.length * 4391);
  const venue = Object.values(placeVenue(track)).flat();
  const shore = shoreOf(track);
  const fields = placeFields(track);
  const free = (p: Point) =>
    outsideEdge(track, p) > 11 && !(shore && p.y > shore.beach - 30) && !venue.some((zone) => inZone(zone, p, 10)) && !fields.some((field) => inZone(field, p));

  const spots = new Map<Tuft, Sown[]>(look.growth.map(({ kind }) => [kind, []]));
  for (let along = 0; along < trackLength(track); along += 15) {
    const s = shapeAt(track, along);
    for (const side of [-1, 1]) {
      look.growth.forEach(({ kind, density }, k) => {
        // Les plantes poussent par bandes, pas partout.
        const wave = 0.5 + 0.5 * Math.sin(along / (170 + k * 60) + k * 2.1 + side);
        if (random() > density * wave * 1.3) return;
        const p = beside({ ...s }, side * (edgeAt(track, along, side) + 14 + random() ** 1.8 * 190));
        if (free(p)) spots.get(kind)!.push({ ...p, scale: 0.7 + random() * 0.7, turn: random() * Math.PI, shade: 0.85 + random() * 0.3 });
      });
    }
  }
  for (const [kind, list] of spots) sow(scene, track, kind, list);

  const crops = new Map<Tuft, Sown[]>();
  for (const field of fields) if (field.kind !== 'village') crops.set(field.kind, [...(crops.get(field.kind) ?? []), ...rows(field, random)]);
  for (const [kind, list] of crops) sow(scene, track, kind, list, false);
}

/** Rangs réguliers d'un champ, dans le sens de sa longueur. */
function rows(field: Field, random: () => number): Sown[] {
  const [cos, sin] = [Math.cos(field.angle), Math.sin(field.angle)];
  const [step, gap] = field.kind === 'wheat' ? [22, 13] : [22, field.kind === 'vine' ? 34 : 27];
  const out: Sown[] = [];
  for (let v = -field.depth / 2; v <= field.depth / 2; v += gap) {
    for (let u = -field.length / 2; u <= field.length / 2; u += step) {
      out.push({ x: field.x + u * cos - v * sin, y: field.y + u * sin + v * cos, scale: 0.9 + random() * 0.25, turn: -field.angle + (random() - 0.5) * 0.3, shade: 0.88 + random() * 0.24 });
    }
  }
  return out;
}
