import * as THREE from 'three';
import type { BodyKit, CarSetup } from '../core/types';
import { TAIL, WHEEL, type Blueprint, type CarBody } from './carBody';

type Part = THREE.BufferGeometry;
type KitParts = Record<'paint' | 'black' | 'steel', Part[]>;

/** Les ailes élargies repoussent les roues d'autant vers l'extérieur. */
export const isWide = (kit: BodyKit): boolean => kit === 'wide' || kit === 'extreme';
export const WIDER = 0.9;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): Part => new THREE.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z);
const bothSides = (make: (side: 1 | -1) => Part): Part[] => [make(1), make(-1)];

/** Surface tendue sur une grille de points du côté droit, ou recopiée à gauche. */
function sheet(rows: THREE.Vector3[][], side: 1 | -1): Part {
  const width = rows[0].length;
  const position = rows.flatMap((row) => row.flatMap((p) => [p.x, p.y, p.z * side]));
  const index: number[] = [];
  const uv = rows.flatMap((row, i) => row.flatMap((_, j) => [i / (rows.length - 1), j / (width - 1)]));
  for (let i = 1; i < rows.length; i++) {
    for (let j = 1; j < width; j++) {
      const [a, b, c, d] = [(i - 1) * width + j - 1, i * width + j - 1, (i - 1) * width + j, i * width + j];
      if (side === 1) index.push(a, b, c, b, d, c);
      else index.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Élargisseur d'aile vissé autour d'un passage de roue. */
function flare(body: CarBody, axle: number, arch: number): { shell: Part[]; bolts: Part[] } {
  const steps = 36;
  const around = (i: number) => -0.2 + (Math.PI + 0.4) * (i / steps);
  const skin = (a: number, radius: number) => {
    const y = WHEEL + Math.sin(a) * radius;
    return body.onSide(axle + Math.cos(a) * radius, y).setY(y);
  };
  // De la tôle au bord du pneu : une bosse, puis un retour vers l'intérieur.
  const profile: [radius: number, out: number][] = [[1.75, -0.12], [1.6, 0.16], [1.25, 0.55], [0.7, 1], [0.2, 1.2], [-0.12, 1.16], [-0.12, -0.9]];
  const rows = Array.from({ length: steps + 1 }, (_, i) => {
    const a = around(i);
    const edge = skin(a, arch + 0.15);
    return profile.map(([more, out]) => {
      const p = more > 0.15 ? skin(a, arch + more) : edge.clone();
      p.z = more > 1.3 ? p.z + out : Math.max(p.z, edge.z - 0.3) + out;
      return p.set(axle + Math.cos(a) * (arch + more), WHEEL + Math.sin(a) * (arch + more), p.z);
    });
  });
  const bolts = [0.12, 0.31, 0.5, 0.69, 0.88].flatMap((t) => {
    const p = skin(around(t * steps), arch + 1.42);
    return bothSides((side) => new THREE.SphereGeometry(0.17, 8, 6).translate(p.x, p.y, side * (p.z + 0.36)));
  });
  return { shell: bothSides((side) => sheet(rows, side)), bolts };
}

/** Kits larges : élargisseurs, bas de caisse et diffuseur. Le kit extrême y ajoute tout l'appui d'une voiture de piste. */
export function addWideKit(kit: BodyKit, body: CarBody, { axles, arch }: Blueprint, parts: KitParts): void {
  if (!isWide(kit)) return;
  const extreme = kit === 'extreme';
  for (const axle of axles) {
    const { shell, bolts } = flare(body, axle, arch);
    parts[extreme ? 'black' : 'paint'].push(...shell);
    parts[extreme ? 'steel' : 'black'].push(...bolts);
  }
  // Bas de caisse larges, relevés devant les roues arrière.
  const middle = (axles[0] + axles[1]) / 2;
  const length = axles[0] - axles[1] - 2 * arch;
  const sill = body.at(middle, 0).z;
  parts.black.push(
    ...bothSides((side) => box(length, 0.4, 3, middle, 1.5, side * (sill + 0.7))),
    ...bothSides((side) => box(length, 1.5, 0.3, middle, 2.2, side * (sill + 0.35))),
    ...bothSides((side) => box(3.4, 1.9, 0.25, axles[1] + arch + 1.8, 2.5, side * (sill + 2.1), 0.15)),
  );
  // Diffuseur : un plan incliné et ses lames, qui dépassent sous le pare-chocs.
  const half = body.halfWidth(-1);
  const reach = extreme ? 1.6 : 0.6;
  const count = extreme ? 4 : 3;
  parts.black.push(box(5 + reach, 0.35, half * 1.62, TAIL + 2.6 - reach / 2, 2.2, 0, -0.2));
  for (let i = 1; i <= count; i++) parts.black.push(...bothSides((side) => box(4.6 + reach, 1.3, 0.22, TAIL + 2.5 - reach / 2, 1.9, side * ((i - 0.4) / count) * half * 0.78, -0.16)));
  if (!extreme) return;
  // Persiennes du capot, qui laissent sortir l'air des roues avant.
  for (const x of [13.4, 14.7, 16]) {
    parts.black.push(...bothSides((side) => {
      const [a, b] = [body.above(x, 4.75, 0.12), body.above(x, 5.4, 0.12)];
      const g = new THREE.BoxGeometry(0.9, 0.12, a.distanceTo(b)).rotateZ(0.35);
      return g.rotateX(side * Math.atan2(b.y - a.y, a.z - b.z)).translate((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.1, (side * (a.z + b.z)) / 2);
    }));
  }
  // Dérives verticales aux coins du pare-chocs arrière.
  parts.black.push(...bothSides((side) => box(3.6, 3.4, 0.25, TAIL + 2.4, 4.2, side * (body.at(TAIL + 3, 1).z + 0.25), -0.2)));
}

/** Autocollant rond avec le numéro de course. */
function numberMaterial(value: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#f6f6f3';
  c.beginPath();
  c.arc(128, 128, 122, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 9;
  c.strokeStyle = c.fillStyle = '#111215';
  c.beginPath();
  c.arc(128, 128, 112, 0, Math.PI * 2);
  c.stroke();
  c.font = `900 ${value > 9 ? 142 : 176}px "Arial Black", Arial, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(value), 128, 136, 190);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.5, transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** Pose le numéro sur les deux portes, collé à la tôle. Sans carrosserie : sur le capot moteur d'une monoplace. */
export function addNumber(car: THREE.Group, value: number | undefined, body: CarBody | null): void {
  if (!value) return;
  const material = numberMaterial(value);
  const [x, y, size] = body ? [-1.6, 6, 5] : [-9, 8.9, 4];
  const steps = 10;
  for (const side of [1, -1] as const) {
    // Le texte se lit de gauche à droite des deux côtés de la voiture.
    const rows = Array.from({ length: steps + 1 }, (_, i) => Array.from({ length: steps + 1 }, (_, j) => {
      const [px, py] = [x + (i / steps - 0.5) * size, y + (0.5 - j / steps) * size];
      if (!body) return new THREE.Vector3(px, py, 2.25);
      const p = body.onSide(px, py);
      return p.setZ(p.z + 0.07);
    }));
    const g = sheet(rows.reverse(), side);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, side === 1 ? 1 - uv.getX(i) : uv.getX(i), 1 - uv.getY(i));
    car.add(new THREE.Mesh(g, material));
  }
}

/** Éclairage coloré sous la caisse : un halo au sol et deux tubes. */
export function addNeon(car: THREE.Group, color: CarSetup['neon']): void {
  if (color === undefined) return;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [256, 128];
  const c = canvas.getContext('2d')!;
  c.filter = 'blur(14px)';
  c.fillStyle = '#ffffff';
  c.beginPath();
  c.roundRect(38, 30, 180, 68, 26);
  c.fill();
  const map = new THREE.CanvasTexture(canvas);
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(82, 46).rotateX(-Math.PI / 2).translate(0, 0.3, 0),
    new THREE.MeshBasicMaterial({ color, map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const tube = new THREE.MeshBasicMaterial({ color });
  car.add(halo);
  for (const side of [1, -1]) car.add(new THREE.Mesh(box(20, 0.3, 0.3, 0, 1.5, side * 8.6), tube));
}
