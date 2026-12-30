import * as THREE from 'three';
import { ENGINES } from '../core/engines';
import type { CarModel, CarSetup } from '../core/types';
import { CarBody, type Blueprint } from './carBody';
import { merge, part } from './parts';

/** Ce que montrent les instruments : vitesse en km/h, régime en tours par minute, rapport à partir de 1. */
export interface Dash {
  kmh: number;
  rpm: number;
  gear: number;
}

type Vec3 = [number, number, number];
type Rim = 'round' | 'flat' | 'yoke' | 'formula';

/** Ambiance d'un habitacle. Les x sont ceux de la voiture : le pare-brise va de `cowl` (bas) à `header` (haut). */
interface Cabin {
  cowl: number;
  header: number;
  eye: Vec3;
  leather: number;
  trim: number;
  metal: number;
  accent: number;
  rim: Rim;
  /** Fond et chiffres des instruments. */
  dial: [face: string, ink: string, needle: string];
  /** Écran central, tourné vers le pilote. */
  screen: 'none' | 'wide' | 'tall';
  /** Lumières d'ambiance. */
  glow: number | null;
}

/** Conduite à gauche. */
const SIDE = -3.7;

const CABINS: Record<CarModel, Cabin> = {
  // Course des années 80 : feutrine grise, trois compteurs et rien d'autre.
  rossa: { cowl: 11.4, header: 0.6, eye: [-1.6, 11.95, SIDE], leather: 0x5b5d60, trim: 0x23252a, metal: 0xb9bec4, accent: 0xc8231c, rim: 'round', dial: ['#101113', '#ffb52e', '#ff5a2a'], screen: 'none', glow: null },
  // Tableau droit et daim noir, avec le repère jaune en haut du volant.
  kurve: { cowl: 9.8, header: 1.6, eye: [-1, 13.15, SIDE], leather: 0x1c1d20, trim: 0x2f3238, metal: 0x9aa1a8, accent: 0xf2c21a, rim: 'round', dial: ['#0c0d0f', '#ffffff', '#ff3b2e'], screen: 'wide', glow: null },
  toro: { cowl: 12.4, header: -0.2, eye: [-1.8, 11.15, SIDE], leather: 0x17181b, trim: 0x34383f, metal: 0x8b9299, accent: 0xe07a12, rim: 'flat', dial: ['#08090b', '#ffd34d', '#ff7a1a'], screen: 'wide', glow: 0xff8a1f },
  // Carbone apparent, daim, surpiqûres orange et écran vertical.
  apex: { cowl: 13.8, header: 0.8, eye: [-1, 11.85, SIDE], leather: 0x1b1d22, trim: 0x111317, metal: 0x8d959f, accent: 0xff7a1f, rim: 'flat', dial: ['#06080b', '#f5f7fa', '#ff7a1f'], screen: 'tall', glow: 0xff7a1f },
  // Compte-tours au centre, écran haut perché, console tournée vers le pilote.
  ronin: { cowl: 9.2, header: -0.2, eye: [-1.4, 13.85, SIDE], leather: 0x1b1c1f, trim: 0x3a3e44, metal: 0xaab1b8, accent: 0xb3202a, rim: 'round', dial: ['#141619', '#f2f4f6', '#e3262e'], screen: 'wide', glow: null },
  // Cuir havane et console en aluminium bouchonné.
  titan: { cowl: 10.4, header: 0.6, eye: [-1.4, 12.35, SIDE], leather: 0x7a4a2a, trim: 0x23262b, metal: 0xd3d8dd, accent: 0x7a4a2a, rim: 'round', dial: ['#14202f', '#f6eedd', '#ff5a36'], screen: 'none', glow: null },
  monoplace: { cowl: 6, header: -1.6, eye: [2.9, 11.1, 0], leather: 0x16171a, trim: 0x101113, metal: 0x8d959d, accent: 0xf4cf1f, rim: 'formula', dial: ['#04090c', '#ffffff', '#5fe3ff'], screen: 'none', glow: null },
  nocturne: { cowl: 3.8, header: -4.4, eye: [-6.2, 12.65, 0], leather: 0x141518, trim: 0x22252a, metal: 0x4b5159, accent: 0x58c8ff, rim: 'yoke', dial: ['#071017', '#e6f6ff', '#58c8ff'], screen: 'wide', glow: 0x58c8ff },
};

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Volume rond le long d'une ligne. */
function bar(points: THREE.Vector3[], radius: number, color: number, flat = 1, radialSegments = 8): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  return part(new THREE.TubeGeometry(curve, Math.max(2, points.length * 5), radius, radialSegments), color, 0, 0, 0, [1, 1, flat]);
}

/** Surface tendue entre deux lignes, visible des deux côtés. */
function sheet(a: THREE.Vector3[], b: THREE.Vector3[], color: number): THREE.BufferGeometry {
  const at: number[] = [];
  for (let i = 0; i + 1 < a.length; i++) for (const p of [a[i], b[i], a[i + 1], a[i + 1], b[i], b[i + 1]]) at.push(p.x, p.y, p.z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return part(g, color);
}

/** Texture procédurale fibre de carbone sergé 2×2. */
function makeCarbonTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d')!;
  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const idx = ((x / cell) + (y / cell)) % 4;
      const bright = idx < 2;
      const grad = bright
        ? c.createLinearGradient(x, y, x + cell, y + cell)
        : c.createLinearGradient(x + cell, y, x, y + cell);
      if (bright) {
        grad.addColorStop(0, '#1e2126');
        grad.addColorStop(0.45, '#3b414c');
        grad.addColorStop(0.55, '#464d59');
        grad.addColorStop(1, '#191c21');
      } else {
        grad.addColorStop(0, '#14171c');
        grad.addColorStop(0.5, '#2b3038');
        grad.addColorStop(1, '#111418');
      }
      c.fillStyle = grad;
      c.fillRect(x, y, cell, cell);
      c.strokeStyle = 'rgba(0,0,0,0.45)';
      c.lineWidth = 1;
      c.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Texture procédurale Daim perforé / microfibre mate. */
function makeSuedeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#25282e';
  c.fillRect(0, 0, size, size);
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const shade = 26 + Math.floor(rand() * 22);
    c.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
    c.fillRect(x, y, 2, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Texture procédurale aluminium brossé foncé / titane usiné. */
function makeBrushedMetalTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#a7afb8';
  c.fillRect(0, 0, size, size);
  let seed = 7331;
  const rand = () => {
    seed = (seed * 48271) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let y = 0; y < size; y++) {
    const alpha = 0.04 + rand() * 0.14;
    c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(20,25,30,${alpha})`;
    c.fillRect(0, y, size, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Pose une texture sur des pièces fusionnées, sans coordonnées : chaque face la reçoit selon son orientation. */
function wrap(geometry: THREE.BufferGeometry, tilesPerUnit: number): THREE.BufferGeometry {
  const at = geometry.getAttribute('position');
  const uv = new Float32Array(at.count * 2);
  const corner = [v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)];
  const normal = v(0, 0, 0);
  for (let i = 0; i < at.count; i += 3) {
    corner.forEach((p, k) => p.fromBufferAttribute(at, i + k));
    normal.crossVectors(corner[1].clone().sub(corner[0]), corner[2].clone().sub(corner[0]));
    const [x, y, z] = [Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z)];
    corner.forEach((p, k) => {
      const [a, b] = x > y && x > z ? [p.z, p.y] : y > z ? [p.x, p.z] : [p.x, p.y];
      uv.set([a * tilesPerUnit, b * tilesPerUnit], (i + k) * 2);
    });
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** Volant sculpté de l'Apex : carbone apparent, Daim plat en bas, repère orange, palettes alu. */
function apexSteeringWheel(cabin: Cabin): {
  suede: THREE.BufferGeometry[];
  carbon: THREE.BufferGeometry[];
  metal: THREE.BufferGeometry[];
  glow: THREE.BufferGeometry[];
  radius: number;
} {
  const { accent } = cabin;
  const suede: THREE.BufferGeometry[] = [];
  const carbon: THREE.BufferGeometry[] = [];
  const metal: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const radius = 2.18;

  // Jante D-cut (plat en bas + léger méplat sportif en haut).
  const outline = Array.from({ length: 64 }, (_, i) => {
    const a = (i / 64) * Math.PI * 2;
    const rawY = Math.cos(a) * radius;
    const rawZ = Math.sin(a) * radius;
    const y = Math.max(-radius * 0.78, Math.min(radius * 0.96, rawY));
    const z = rawZ * (1 + 0.05 * Math.cos(2 * a));
    return v(0, y, z);
  });
  suede.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline, true), 120, 0.22, 14, true), 0x1e2025));

  // Ergonomie / renflements de pouce à 9h et 3h.
  for (const side of [-1, 1] as const) {
    suede.push(part(new THREE.SphereGeometry(0.28, 12, 10), 0x22252b, -0.02, 0.56, side * (radius - 0.16), [0.9, 1.35, 0.85]));
    // Bague de surpiqûre orange discrète autour de la prise haute.
    glow.push(part(new THREE.TorusGeometry(0.225, 0.022, 8, 20), accent, 0, 1.15, side * (radius * 0.83), [1, 1, 1], [0.55 * side, 0, 0]));
  }

  // Bande de centrage 12h orange encadrée de fin carbone.
  glow.push(part(new THREE.CylinderGeometry(0.238, 0.238, 0.34, 16), accent, 0, radius * 0.96, 0, [1, 1, 1], [Math.PI / 2, 0, 0]));
  carbon.push(
    part(new THREE.CylinderGeometry(0.235, 0.235, 0.06, 14), 0xffffff, 0, radius * 0.96, -0.2, [1, 1, 1], [Math.PI / 2, 0, 0]),
    part(new THREE.CylinderGeometry(0.235, 0.235, 0.06, 14), 0xffffff, 0, radius * 0.96, 0.2, [1, 1, 1], [Math.PI / 2, 0, 0]),
  );

  // Coque centrale airbag hexagonale / trapézoïdale en cuir mat cerclée d'alu usiné.
  suede.push(
    part(new THREE.CylinderGeometry(0.72, 0.62, 0.42, 6), 0x16181c, 0.1, -0.08, 0, [1, 1, 1.08], [0, 0, Math.PI / 2]),
  );
  metal.push(part(new THREE.TorusGeometry(0.45, 0.038, 10, 6), 0xd4dae0, -0.125, -0.08, 0, [1, 1, 1.06], [0, Math.PI / 2, 0]));

  // Emblème Apex minimaliste (boomerang orange stylisé, sans marque réelle).
  glow.push(
    part(box(0.03, 0.075, 0.34), accent, -0.14, 0.0, -0.04, [1, 1, 1], [-0.42, 0, 0]),
    part(box(0.03, 0.065, 0.22), accent, -0.14, -0.06, 0.12, [1, 1, 1], [0.5, 0, 0]),
  );

  // Trois branches sculptées en carbone forgé avec inserts aluminium.
  for (const side of [-1, 1] as const) {
    carbon.push(
      part(box(0.14, 0.48, 1.55), 0xffffff, 0.08, 0.1, side * 1.25, [1, 1, 1], [side * -0.16, 0, 0]),
    );
    metal.push(
      part(box(0.06, 0.08, 1.32), 0xd6dce2, -0.01, -0.08, side * 1.2, [1, 1, 1], [side * -0.16, 0, 0]),
    );
  }
  // Branche inférieure évidée (double montant carbone).
  for (const side of [-1, 1] as const) {
    carbon.push(part(box(0.14, 1.25, 0.26), 0xffffff, 0.07, -1.12, side * 0.36, [1, 1, 1], [side * 0.16, 0, 0]));
  }
  metal.push(part(box(0.08, 0.28, 0.62), 0xd0d6dd, -0.01, -1.62, 0));

  // Petits boutons tactiles sur les branches (DRS, Launch, Limiteur stand, Mode).
  const buttons: [number, number, number][] = [
    [0.24, -1.35, 0x25d366],
    [0.02, -1.58, accent],
    [0.24, 1.35, 0x3b82f6],
    [0.02, 1.58, 0xe11d48],
  ];
  for (const [y, z, color] of buttons) {
    glow.push(part(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 12), color, -0.02, y, z, [1, 1, 1], [0, 0, Math.PI / 2]));
  }

  // Palettes de vitesses magnétiques en aluminium brossé + dos carbone.
  for (const side of [-1, 1] as const) {
    carbon.push(part(box(0.05, 1.18, 0.34), 0xffffff, 0.44, 0.34, side * 1.66, [1, 1, 1], [side * 0.1, 0, 0]));
    metal.push(
      part(box(0.03, 1.22, 0.1), 0xe1e6ec, 0.41, 0.34, side * 1.81, [1, 1, 1], [side * 0.1, 0, 0]),
      part(box(0.09, 0.22, 0.56), 0xc5ccd4, 0.42, 0.05, side * 1.26),
    );
    // Repère +/- gravé orange.
    glow.push(part(box(0.02, 0.14, 0.04), accent, 0.4, 0.72, side * 1.66));
    if (side === 1) glow.push(part(box(0.02, 0.04, 0.14), accent, 0.4, 0.72, side * 1.66));
  }

  return { suede, carbon, metal, glow, radius };
}

/** Volant posé à plat, face au pilote : l'axe est x, le haut y. Rayon 2,3. */
function steeringWheel(cabin: Cabin): { soft: THREE.BufferGeometry[]; shiny: THREE.BufferGeometry[]; radius: number } {
  const { rim, trim, leather, metal, accent } = cabin;
  const grip = rim === 'round' && leather !== 0x7a4a2a ? 0x17181b : leather;
  const soft: THREE.BufferGeometry[] = [];
  const shiny: THREE.BufferGeometry[] = [];
  if (rim === 'formula' || rim === 'yoke') {
    // Rectangulaire, deux poignées verticales.
    const r = rim === 'formula' ? 1.9 : 2.1;
    for (const side of [1, -1]) {
      soft.push(bar([v(0, 1, side * r * 0.86), v(0.1, 0.4, side * r), v(0, -0.6, side * r), v(-0.1, -1.3, side * r * 0.86)], 0.3, 0x1f2124));
      shiny.push(part(box(0.1, 0.5, 0.9), metal, 0.45, 0.35, side * r * 0.72));
    }
    soft.push(part(box(0.35, rim === 'formula' ? 1.9 : 0.7, r * 1.7), 0x1a1c20, 0.1, rim === 'formula' ? 0 : -0.45, 0));
    if (rim === 'formula') {
      soft.push(part(box(0.4, 0.5, r * 1.75), 0x24272c, 0.1, 0.95, 0));
      const colors = [0x1c9a4b, 0xd6231c, 0xf4cf1f, 0xe8eaec, 0x2378d8, 0xd8a21d];
      colors.forEach((color, i) => shiny.push(part(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 12), color, -0.12, 0.6 - 0.5 * (i % 3), (i < 3 ? -1 : 1) * 1.22, [1, 1, 1], [0, 0, Math.PI / 2])));
    }
    return { soft, shiny, radius: r };
  }
  const radius = 2.25;
  const outline = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    // Jante aplatie en bas pour les sportives récentes.
    const y = Math.cos(a) * radius;
    return v(0, rim === 'flat' ? Math.max(-radius * 0.8, y) : y, Math.sin(a) * radius);
  });
  soft.push(part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline, true), 96, 0.21, 10, true), grip));
  // Repère en haut, comme en course.
  soft.push(part(new THREE.CylinderGeometry(0.235, 0.235, 0.35, 12), accent, 0, radius, 0, [1, 1, 1], [Math.PI / 2, 0, 0]));
  soft.push(part(new THREE.CylinderGeometry(0.72, 0.62, 0.42, 28), trim, 0.1, -0.05, 0, [1, 1, 1], [0, 0, Math.PI / 2]));
  shiny.push(part(new THREE.TorusGeometry(0.4, 0.05, 8, 28), metal, -0.13, -0.05, 0, [1, 1, 1], [0, Math.PI / 2, 0]));
  for (const a of [0, Math.PI / 2, -Math.PI / 2]) {
    // a = 0 : branche du bas.
    const arm = part(box(0.12, 1.5, a === 0 ? 0.34 : 0.3), metal, 0.05, -1.4, a === 0 ? 0 : Math.sign(a) * 0.3);
    arm.applyMatrix4(new THREE.Matrix4().makeRotationX(a));
    shiny.push(arm);
  }
  // Palettes de changement de rapport.
  for (const side of [1, -1]) shiny.push(part(box(0.06, 0.8, 0.22), cabin.metal, 0.42, 0.3, side * 1.82));
  return { soft, shiny, radius };
}

/** Main gantée serrée sur la jante, à la hauteur `angle` du volant. */
function glove(side: 1 | -1, radius: number, color: number, knuckles = false): THREE.BufferGeometry[] {
  const z = side * radius;
  const parts = [
    part(new THREE.SphereGeometry(0.46, 14, 10), 0x1a1b1e, -0.05, 0.25, z, [0.85, 1.15, 0.8]),
    // Bande de couleur sur le dos du gant.
    part(box(0.1, 0.5, 0.2), color, -0.42, 0.28, z),
    // Pouce, posé le long de la jante.
    bar([v(-0.2, 0.35, z - side * 0.25), v(-0.28, 0.7, z - side * 0.2), v(-0.2, 1, z - side * 0.05)], 0.12, 0x1a1b1e),
  ];
  for (let i = 0; i < 4; i++) parts.push(bar([v(-0.1, 0.62 - i * 0.24, z + side * 0.3), v(0.24, 0.6 - i * 0.24, z + side * 0.16), v(0.27, 0.58 - i * 0.24, z - side * 0.22)], 0.12, 0x1a1b1e));
  // Renfort sur le dos de la main, pour le gant de l'Apex.
  if (knuckles) parts.push(part(box(0.08, 0.18, 0.48), 0x2c3038, -0.4, 0.56, z));
  return parts;
}

/** Instruments dessinés sur une toile HD : écran TFT Track Mode exclusif pour l'Apex, cadrans classiques sinon. */
class Instruments {
  readonly texture: THREE.CanvasTexture;
  private readonly c: CanvasRenderingContext2D;
  private readonly isApex: boolean;
  private shown = '';

  constructor(model: CarModel, private readonly cabin: Cabin, private readonly maxRpm: number) {
    this.isApex = model === 'apex';
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = this.isApex ? [1024, 512] : [512, 256];
    this.c = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.draw({ kmh: 0, rpm: 0, gear: 1 });
  }

  draw({ kmh, rpm, gear }: Dash): void {
    const state = `${Math.round(kmh)}/${Math.round((rpm / this.maxRpm) * 80)}/${gear}`;
    if (state === this.shown) return;
    this.shown = state;
    if (this.isApex) this.drawApex(kmh, rpm, gear);
    else this.drawStandard(kmh, rpm, gear);
    this.texture.needsUpdate = true;
  }

  private drawApex(kmh: number, rpm: number, gear: number): void {
    const { c } = this;
    const revs = Math.max(0, Math.min(1, rpm / this.maxRpm));
    const W = 1024;
    const H = 512;

    // Fond OLED profond avec léger halo radial.
    const bg = c.createRadialGradient(W / 2, H * 0.55, 60, W / 2, H * 0.5, 580);
    bg.addColorStop(0, '#101620');
    bg.addColorStop(0.65, '#070a0f');
    bg.addColorStop(1, '#030407');
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);

    // Cadre fin carbone / titane.
    c.strokeStyle = 'rgba(255,122,31,0.35)';
    c.lineWidth = 4;
    c.strokeRect(10, 10, W - 20, H - 20);

    // La jante cache les bords et le moyeu le bas : tout tient dans la partie visible.
    c.save();
    c.translate(W * 0.09, H * 0.12);
    c.scale(0.82, 0.76);

    // Barre de LED progressive en haut.
    const leds = 18;
    const startX = 189;
    const gap = 36;
    for (let i = 0; i < leds; i++) {
      const thresh = 0.45 + (0.5 * i) / (leds - 1);
      const on = revs >= thresh;
      const color = i < 7 ? '#26e07a' : i < 13 ? '#ff911f' : '#ff2f3d';
      c.fillStyle = on ? color : '#182029';
      c.shadowColor = on ? color : 'transparent';
      c.shadowBlur = on ? 18 : 0;
      c.beginPath();
      c.roundRect(startX + i * gap, 28, 27, 20, 5);
      c.fill();
    }
    c.shadowBlur = 0;

    // En-tête mode TRACK.
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillStyle = '#ff7a1f';
    c.font = 'bold 24px Arial, sans-serif';
    c.fillText('TRACK', 120, 78);
    c.fillStyle = '#6c7a89';
    c.font = '600 20px Arial, sans-serif';
    c.fillText('AERO ACTIVE', 216, 78);

    c.textAlign = 'right';
    c.fillStyle = '#8fa0b2';
    c.fillText('APEX', W - 120, 78);

    // Compte-tours numérique arqué.
    const barX = 72;
    const barW = W - 144;
    const segments = 32;
    for (let i = 0; i < segments; i++) {
      const t = i / (segments - 1);
      const x = barX + t * barW;
      const curveY = 182 - Math.sin(t * Math.PI) * 58;
      const h = 28 + Math.sin(t * Math.PI) * 18;
      const active = revs >= t * 0.98;
      const color = t > 0.86 ? '#ff2a38' : t > 0.72 ? '#ff7a1f' : '#f2f6fb';
      c.fillStyle = active ? color : '#1b222c';
      c.beginPath();
      c.roundRect(x - 8, curveY - h / 2, 18, h, 3);
      c.fill();
    }

    // Graduations de régime (×1000).
    const maxK = Math.ceil(this.maxRpm / 1000);
    c.textAlign = 'center';
    c.font = 'bold 22px Arial, sans-serif';
    for (let k = 0; k <= maxK; k++) {
      const t = k / maxK;
      const x = barX + t * barW;
      const y = 218 - Math.sin(t * Math.PI) * 52;
      c.fillStyle = k >= maxK - 1 ? '#ff4646' : '#9fb0c2';
      c.fillText(String(k), x, y);
    }

    // Zone centrale : grand rapport engagé encadré orange.
    c.strokeStyle = revs > 0.93 ? '#ff2f3d' : '#ff7a1f';
    c.lineWidth = 4;
    c.fillStyle = 'rgba(255,122,31,0.08)';
    c.beginPath();
    c.roundRect(W / 2 - 96, 224, 192, 192, 18);
    c.fill();
    c.stroke();

    c.textAlign = 'center';
    c.fillStyle = revs > 0.93 ? '#ff444f' : '#ffffff';
    c.font = 'bold 156px Arial, sans-serif';
    c.fillText(String(gear), W / 2, 316);
    c.fillStyle = '#ff7a1f';
    c.font = 'bold 22px Arial, sans-serif';
    c.fillText('GEAR', W / 2, 396);

    // Bloc gauche : vitesse digitale massive.
    c.textAlign = 'left';
    c.fillStyle = '#ffffff';
    c.font = 'bold 118px Arial, sans-serif';
    c.fillText(String(Math.round(kmh)).padStart(3, '0'), 44, 304);
    c.fillStyle = '#8d9eb0';
    c.font = 'bold 26px Arial, sans-serif';
    c.fillText('KM/H', 48, 366);

    // Mini graphique pneus (gauche bas).
    const tireX = 52;
    const tireY = 408;
    const tireTemp = 0.35 + revs * 0.65;
    const tireCol = tireTemp > 0.85 ? '#ff7a1f' : '#26d97c';
    for (let r = 0; r < 2; r++) {
      for (let col = 0; col < 2; col++) {
        c.fillStyle = tireCol;
        c.beginPath();
        c.roundRect(tireX + col * 38, tireY + r * 40, 22, 30, 5);
        c.fill();
      }
    }
    c.fillStyle = '#8d9eb0';
    c.font = '600 18px Arial, sans-serif';
    c.fillText('TYRES 2.1 BAR', tireX + 82, tireY + 34);

    // Bloc droit : régime exact + barres huile / turbo / eau.
    c.textAlign = 'right';
    c.fillStyle = '#ff7a1f';
    c.font = 'bold 54px Arial, sans-serif';
    c.fillText(String(Math.round(rpm / 100) * 100), W - 46, 278);
    c.fillStyle = '#8d9eb0';
    c.font = 'bold 20px Arial, sans-serif';
    c.fillText('RPM', W - 46, 316);

    const drawBar = (label: string, val: number, y: number, color: string) => {
      c.textAlign = 'right';
      c.fillStyle = '#8d9eb0';
      c.font = '600 18px Arial, sans-serif';
      c.fillText(label, W - 210, y);
      c.fillStyle = '#1b222c';
      c.beginPath();
      c.roundRect(W - 196, y - 9, 150, 18, 4);
      c.fill();
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(W - 196, y - 9, Math.max(8, 150 * val), 18, 4);
      c.fill();
    };
    drawBar('TURBO', 0.25 + revs * 0.72, 366, '#ff7a1f');
    drawBar('OIL °C', 0.62 + revs * 0.16, 404, '#29d87f');
    drawBar('WATER', 0.54 + revs * 0.1, 442, '#4ea3ff');

    c.restore();
    // Ligne d'accent basse.
    c.fillStyle = '#ff7a1f';
    c.fillRect(W / 2 - 120, H - 18, 240, 4);
  }

  private drawStandard(kmh: number, rpm: number, gear: number): void {
    const { c } = this;
    const [face, ink, hand] = this.cabin.dial;
    const text = (value: string, x: number, y: number, size: number, color = ink) => {
      c.font = `bold ${size}px Arial, sans-serif`;
      c.fillStyle = color;
      c.fillText(value, x, y);
    };
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = face;
    c.fillRect(0, 0, 512, 256);
    const revs = Math.min(1, rpm / this.maxRpm);
    if (this.cabin.rim === 'formula') {
      for (let i = 0; i < 15; i++) {
        c.fillStyle = revs > 0.5 + (0.45 * i) / 15 ? (i < 5 ? '#25d366' : i < 10 ? '#ff2a1f' : '#4d7bff') : '#1c2126';
        c.beginPath();
        c.arc(38 + i * 31, 28, 11, 0, Math.PI * 2);
        c.fill();
      }
      text(String(gear), 256, 146, 170, '#ffe100');
      text(String(Math.round(kmh)), 96, 130, 72);
      text('KM/H', 96, 182, 24);
      text(String(Math.round(rpm / 100) / 10), 416, 130, 72, hand);
      text('×1000', 416, 182, 24);
    } else {
      const dial = (x: number, y: number, r: number, max: number, step: number, value: number, divide: number, red: number) => {
        const angle = (at: number) => Math.PI * (0.75 + 1.5 * Math.min(1.02, at / max));
        c.lineWidth = r * 0.05;
        c.strokeStyle = '#5b626a';
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
        c.stroke();
        c.strokeStyle = '#d5271e';
        c.beginPath();
        c.arc(x, y, r * 0.9, angle(red), angle(max));
        c.stroke();
        for (let at = 0; at <= max; at += step / 2) {
          const a = angle(at);
          const big = at % step === 0;
          c.lineWidth = big ? r * 0.035 : r * 0.02;
          c.strokeStyle = ink;
          c.beginPath();
          c.moveTo(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92);
          c.lineTo(x + Math.cos(a) * r * (big ? 0.78 : 0.85), y + Math.sin(a) * r * (big ? 0.78 : 0.85));
          c.stroke();
          if (big) text(String(at / divide), x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62, r * 0.19);
        }
        const a = angle(value);
        c.lineWidth = r * 0.05;
        c.strokeStyle = hand;
        c.beginPath();
        c.moveTo(x - Math.cos(a) * r * 0.15, y - Math.sin(a) * r * 0.15);
        c.lineTo(x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.86);
        c.stroke();
        c.fillStyle = '#23262a';
        c.beginPath();
        c.arc(x, y, r * 0.12, 0, Math.PI * 2);
        c.fill();
      };
      const top = Math.ceil(this.maxRpm / 1000 + 0.5) * 1000;
      dial(86, 150, 78, 360, 60, kmh, 1, 360);
      dial(256, 128, 120, top, 1000, rpm, 1000, this.maxRpm);
      text(String(Math.round(kmh)), 256, 206, 44);
      dial(426, 150, 78, 1, 0.5, 0.5 + 0.1 * revs, 1, 0.9);
      c.fillStyle = face;
      c.beginPath();
      c.arc(426, 150, 46, 0, Math.PI * 2);
      c.fill();
      text(String(gear), 426, 152, 76, revs > 0.95 ? '#ff4a48' : ink);
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Habitacle vu par le pilote : tableau de bord, volant et mains qui tournent, montants et rétroviseur. */
export class Cockpit {
  readonly group = new THREE.Group();
  /** Position des yeux dans la voiture. */
  readonly eye: THREE.Vector3;
  /** Image du rétroviseur : à remplir avec ce qui se passe derrière la voiture. */
  readonly reflection = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private readonly wheel = new THREE.Group();
  private readonly arms: { mesh: THREE.Mesh; hand: THREE.Vector3; elbow: THREE.Vector3 }[] = [];
  private readonly instruments: Instruments;
  /** Un volant de course tourne moins : les mains ne le lâchent jamais. */
  private readonly ratio: number;
  private readonly column: THREE.Group;
  private readonly disposables: { dispose(): void }[] = [];

  /** `plan` est le plan de la carrosserie, ou null pour une voiture sans toit. */
  constructor(setup: CarSetup, plan: Blueprint | null) {
    const cabin = CABINS[setup.model];
    const isApex = setup.model === 'apex' && plan !== null;
    this.eye = v(...cabin.eye);
    this.ratio = cabin.rim === 'formula' || cabin.rim === 'yoke' ? 1.3 : 2.4;
    this.instruments = new Instruments(setup.model, cabin, ENGINES[setup.model].maxRpm);
    const [ex, ey, ez] = cabin.eye;
    const open = plan === null;
    const hub = v(ex + (open ? 3.9 : 6.2), ey - (open ? 1.75 : 3), ez);

    if (isApex) {
      this.column = this.buildApex(setup, plan, cabin, hub);
      this.steer(0);
      return;
    }

    const soft: THREE.BufferGeometry[] = [];
    const shiny: THREE.BufferGeometry[] = [];
    const light: THREE.BufferGeometry[] = [];

    if (plan) this.shell(new CarBody(plan), cabin, hub, soft, shiny, light);
    else {
      // Bord du cockpit rembourré, autour du pilote.
      soft.push(bar([v(-1.6, 9.5, -2.1), v(2, 9.5, -2.2), v(5, 9.2, -1.9), v(6.4, 9, 0), v(5, 9.2, 1.9), v(2, 9.5, 2.2), v(-1.6, 9.5, 2.1)], 0.42, cabin.leather));
      soft.push(part(box(8, 0.3, 4), 0x0c0d0f, 2.4, 6.6, 0));
    }

    const lens = (color: number) => {
      const m = new THREE.MeshBasicMaterial({ color });
      this.disposables.push(m);
      return m;
    };
    const add = (parent: THREE.Object3D, list: THREE.BufferGeometry[], material: THREE.Material) => {
      if (list.length > 0) parent.add(new THREE.Mesh(merge(list), material));
    };
    const fabric = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, envMapIntensity: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.75 });
    this.disposables.push(fabric, metal);
    add(this.group, soft, fabric);
    add(this.group, shiny, metal);
    if (cabin.glow !== null) add(this.group, light, lens(cabin.glow));

    // Le volant et sa colonne, inclinés vers le pilote.
    this.column = new THREE.Group();
    this.column.position.copy(hub);
    this.column.rotation.z = open ? -0.2 : -0.36;
    const { soft: rim, shiny: spokes, radius } = steeringWheel(cabin);
    const suit = accentOf(setup.color);
    for (const side of [1, -1] as const) rim.push(...glove(side, radius, suit));
    add(this.wheel, rim, fabric);
    add(this.wheel, spokes, metal);
    this.column.add(this.wheel);
    this.group.add(this.column);

    const glass = new THREE.MeshBasicMaterial({ map: this.instruments.texture });
    this.disposables.push(glass);
    if (open) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.95), glass);
      screen.rotation.y = -Math.PI / 2;
      screen.position.set(-0.1, 0.12, 0);
      this.wheel.add(screen);
    } else {
      // Derrière le volant, vu entre la jante et le moyeu.
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 1.95), glass);
      screen.rotation.set(0, -Math.PI / 2, 0);
      screen.position.set(0.95, 1.05, 0);
      this.column.add(screen);
      const hood = merge([
        part(box(1.5, 0.18, 4.5), cabin.leather, 0.75, 2.12, 0),
        part(box(1.3, 2.1, 0.18), cabin.leather, 0.85, 1.08, 2.1),
        part(box(1.3, 2.1, 0.18), cabin.leather, 0.85, 1.08, -2.1),
        part(box(0.2, 2.3, 4.5), cabin.trim, 1.2, 1, 0),
        part(new THREE.CylinderGeometry(0.45, 0.6, 2.4, 16), cabin.trim, 1.3, -0.2, 0, [1, 1, 1], [0, 0, Math.PI / 2]),
      ]);
      this.column.add(new THREE.Mesh(hood, fabric));
    }

    // Avant-bras : ils suivent les mains, les coudes ne bougent pas.
    for (const side of [1, -1]) {
      const sleeve = new THREE.CylinderGeometry(0.36, 0.56, 1, 14).translate(0, 0.5, 0);
      const mesh = new THREE.Mesh(merge([part(sleeve, suit), part(new THREE.CylinderGeometry(0.39, 0.39, 0.08, 14), 0x1a1b1e, 0, 0.94, 0)]), fabric);
      this.arms.push({ mesh, hand: v(-0.25, 0, side * radius), elbow: v(ex + 0.8, hub.y - 2.4, ez + side * (open ? 1.9 : 3)) });
      this.group.add(mesh);
    }
    this.steer(0);
  }

  /** Habitacle haute précision de l'Apex : fibre de carbone apparente, Daim, titane brossé, écran TFT + console flottante. */
  private buildApex(setup: CarSetup, plan: Blueprint, cabin: Cabin, hub: THREE.Vector3): THREE.Group {
    const body = new CarBody(plan);
    const { cowl, header, accent } = cabin;
    const [ex, , ez] = cabin.eye;

    const carbonTex = makeCarbonTexture();
    const suedeTex = makeSuedeTexture();
    const metalTex = makeBrushedMetalTexture();
    this.disposables.push(carbonTex, suedeTex, metalTex);

    // Les textures sont sombres : `color` les remonte pour que la matière se voie à l'ombre du toit.
    const suedeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(3.2, 3.2, 3.2),
      map: suedeTex,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.03,
      side: THREE.DoubleSide,
      envMapIntensity: 0.38,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(2.6, 2.6, 2.6),
      map: carbonTex,
      vertexColors: true,
      roughness: 0.28,
      metalness: 0.38,
      side: THREE.DoubleSide,
      envMapIntensity: 0.95,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      map: metalTex,
      vertexColors: true,
      roughness: 0.24,
      metalness: 0.86,
      envMapIntensity: 1.0,
    });
    // Jante, gants et manches portent déjà leur vraie couleur, comme les boutons du volant.
    const gripMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    const buttonMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const glowMat = new THREE.MeshBasicMaterial({ color: accent });
    const ledWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf4f7fb });
    this.disposables.push(suedeMat, carbonMat, metalMat, glowMat, ledWhiteMat, gripMat, buttonMat);

    const suede: THREE.BufferGeometry[] = [];
    const carbon: THREE.BufferGeometry[] = [];
    const metal: THREE.BufferGeometry[] = [];
    const glow: THREE.BufferGeometry[] = [];
    const ledWhite: THREE.BufferGeometry[] = [];

    const inside = (x: number, rail: number, side: number, pull = 0.35) => {
      const p = body.at(x, rail);
      return v(x, p.y - pull * 0.6, side * (p.z - pull));
    };
    const steps = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
    const back = this.eye.x - 5;

    // 1. Montants de pare-brise fins en carbone + portes dièdres sculptées.
    for (const side of [1, -1]) {
      const pillar = [...steps(cowl, header, 6), ...steps(header, back, 3).slice(1)].map((x) => inside(x, 5, side, 0.28));
      carbon.push(bar(pillar, 0.2, 0xd8dee6, 0.85, 10));

      // Tweeter circulaire usiné au pied du montant A.
      const baseP = inside(cowl - 0.6, 4.45, side, 0.34);
      metal.push(part(new THREE.TorusGeometry(0.24, 0.035, 8, 20), 0xcfd6de, baseP.x, baseP.y + 0.12, baseP.z - side * 0.08, [1, 1, 1], [0, Math.PI / 2, 0]));
      carbon.push(part(new THREE.CylinderGeometry(0.21, 0.21, 0.06, 16), 0x1a1d22, baseP.x + 0.03, baseP.y + 0.12, baseP.z - side * 0.08, [1, 1, 1], [0, 0, Math.PI / 2]));

      // Panneau de porte multicouche (Daim + lame carbone + accoudoir surpiqué + sangle).
      const line = steps(cowl, back, 8);
      const belt = line.map((x) => inside(x, 4.05, side, 0.28));
      const low = line.map((x) => v(x, 3.4, side * (body.at(x, 1).z - 0.95)));
      const mid = belt.map((p, i) => v(p.x, p.y - 2.05, low[i].z - side * 0.28));
      const upper = belt.map((p) => v(p.x, p.y - 0.55, p.z - side * 0.08));
      suede.push(sheet(belt, upper, 0xc8cdd4), sheet(mid, low, 0x8e959e), bar(belt, 0.26, 0xbec5cd, 1, 10));
      carbon.push(sheet(upper, mid, 0xd8dee6));

      // Bandeau LED orange d'ambiance glissé sous la lame carbone de porte.
      glow.push(bar(mid.map((p) => v(p.x, p.y + 0.08, p.z - side * 0.12)), 0.028, 0xffffff, 1, 6));

      // Accoudoir sculpté + surpiqûre orange.
      const rest = v(hub.x - 2.4, hub.y - 1.05, mid[3].z - side * 0.45);
      suede.push(part(box(5.4, 0.44, 0.92), 0xaeb6c0, rest.x, rest.y, rest.z));
      glow.push(part(box(4.8, 0.03, 0.04), 0xffffff, rest.x, rest.y + 0.22, rest.z - side * 0.36));

      // Poignée de porte minimaliste en titane usiné.
      metal.push(part(box(1.35, 0.14, 0.18), 0xe2e7ec, rest.x + 1.5, rest.y + 1.18, mid[2].z - side * 0.2));
      carbon.push(part(box(1.65, 0.42, 0.08), 0xffffff, rest.x + 1.5, rest.y + 1.18, mid[2].z - side * 0.12));
    }

    // 2. Pavillon sombre Daim et traverse supérieure carbone.
    const roof = (x: number) => [-1, -0.6, 0, 0.6, 1].map((k) => {
      const edge = body.at(x, 5);
      const top = body.at(x, 6);
      return v(x, top.y - 0.28 - (top.y - edge.y) * k * k, k * (edge.z - 0.2));
    });
    const spans = steps(header, back, 4);
    for (let i = 0; i < 4; i++) suede.push(sheet(roof(spans[i]), roof(spans[i + 1]), 0x7c828c));
    carbon.push(bar(roof(header), 0.19, 0xd8dee6, 1, 10));

    // 3. Planche de bord "flying buttress" en Daim + double surpiqûre orange.
    const deck = hub.y + 1.48;
    const half = body.at(cowl, 4).z - 0.28;
    const slices = Array.from({ length: 17 }, (_, i) => half * (i / 8 - 1));
    const height = (z: number) => {
      const base = Math.min(deck, body.at(cowl - 1, 4.4).y - 0.08);
      // Casquette subtile devant le pilote, ligne basse et épurée côté passager.
      const driverBump = Math.exp(-((z - ez) ** 2) / 5.5) * 0.34;
      return base + driverBump - 0.28 * (z / half) ** 2;
    };
    const far = slices.map((z) => v(cowl + 1.5 - 1.6 * (z / half) ** 2, height(z) + 0.12, z));
    const near = slices.map((z) => v(hub.x + 2.75, height(z), z));
    const lip = slices.map((z) => v(hub.x + 2.28, height(z) - 0.68, z));
    const knee = slices.map((z) => v(hub.x + 3.05, height(z) - 2.95, z));
    const floor = slices.map((z) => v(hub.x + 3.45, 3.2, z));

    suede.push(
      sheet(far, near, 0xbec5ce),
      sheet(near, lip, 0xaab2bc),
      sheet(knee, floor, 0x5c626b),
      bar(near, 0.15, 0xb8bfc8, 1, 10),
    );
    carbon.push(sheet(lip, knee, 0xd8dee6));
    // Double surpiqûre orange le long de la crête du tableau de bord.
    glow.push(bar(near.map((p) => v(p.x - 0.06, p.y + 0.13, p.z)), 0.022, 0xffffff, 1, 6));
    // Fin jonc titane sous la visière de bord.
    metal.push(bar(lip.map((p) => v(p.x - 0.04, p.y - 0.04, p.z)), 0.055, 0xe0e5eb, 1, 8));
    // Baignoire plancher carbone sombre + pédalier aluminium ajouré.
    carbon.push(part(box(16, 0.28, half * 2), 0x858b94, back + 7, 3.3, 0));
    for (const [pz, h] of [[ez - 0.9, 1.0], [ez, 0.78], [ez + 0.85, 0.92]] as [number, number][]) {
      metal.push(part(box(0.08, h, 0.48), 0xd8dee4, hub.x + 4.3, 4.4, pz, [1, 1, 1], [0, 0, -0.35]));
    }

    // 4. Aérateurs turbines multi-ailettes cerclés de titane usiné.
    for (const z of [-1.2, 1.2, -half + 1.25, half - 1.25]) {
      const y = height(z) - 0.78;
      const vx = hub.x + 2.22;
      metal.push(part(new THREE.TorusGeometry(0.46, 0.072, 10, 28), 0xe2e7ec, vx, y, z, [1, 1, 1], [0, Math.PI / 2, 0]));
      carbon.push(part(new THREE.CylinderGeometry(0.44, 0.44, 0.12, 22), 0x2a2e35, vx + 0.06, y, z, [1, 1, 1], [0, 0, Math.PI / 2]));
      // Ailettes radiales façon turbine.
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        metal.push(part(box(0.05, 0.04, 0.74), 0xc5ccd4, vx - 0.02, y, z, [1, 1, 1], [ang, 0, 0]));
      }
      // Bouton central orange.
      glow.push(part(new THREE.SphereGeometry(0.075, 10, 8), 0xffffff, vx - 0.05, y, z));
    }

    // 5. Console centrale flottante + écran vertical tourné vers le pilote.
    const middle = 0;
    const face = hub.x + 2.28;
    const top = height(middle) - 0.76;
    const tiltY = -0.16;
    const tiltZ = -0.24;
    const turn: Vec3 = [0, tiltY, tiltZ];

    // Arche carbone flottante + joues Daim.
    carbon.push(part(box(0.48, 4.9, 2.75), 0xe4e9f0, face + 0.35, top - 2.2, middle, [1, 1, 1], turn));
    metal.push(
      part(box(0.06, 4.85, 0.07), 0xdce2e8, face + 0.14, top - 2.2, middle - 1.38, [1, 1, 1], turn),
      part(box(0.06, 4.85, 0.07), 0xdce2e8, face + 0.14, top - 2.2, middle + 1.38, [1, 1, 1], turn),
    );
    // Tunnel central sculpté + accoudoir surpiqué orange.
    carbon.push(part(box(7.6, 1.5, 2.55), 0xd8dee6, face - 3.9, top - 4.45, middle));
    suede.push(part(box(4.8, 0.38, 2.1), 0xaeb6c0, face - 5.2, top - 3.55, middle));
    glow.push(
      part(box(4.4, 0.03, 0.035), 0xffffff, face - 5.2, top - 3.35, middle - 0.86),
      part(box(4.4, 0.03, 0.035), 0xffffff, face - 5.2, top - 3.35, middle + 0.86),
    );

    // Écran portrait haute définition.
    const sw = 1.66;
    const sh = 2.55;
    const sy = top - 1.52;
    carbon.push(part(box(0.18, sh + 0.22, sw + 0.22), 0x1e2228, face - 0.06, sy, middle, [1, 1, 1], turn));
    const centreScreen = apexScreen(sw, sh, accent, v(face - 0.22, sy, middle), turn);
    this.disposables.push(centreScreen.material, centreScreen.material.map!);
    this.group.add(centreScreen);

    // Deux molettes (Handling / Powertrain) en titane moleté + anneau orange lumineux.
    for (const side of [-1, 1]) {
      const dz = middle + side * 0.78;
      const dy = top - 3.16;
      const dx = face - 0.44;
      metal.push(part(new THREE.CylinderGeometry(0.24, 0.26, 0.28, 20), 0xe2e7ec, dx, dy, dz, [1, 1, 1], [0, 0, Math.PI / 2 + tiltZ]));
      glow.push(part(new THREE.TorusGeometry(0.25, 0.025, 8, 24), 0xffffff, dx - 0.13, dy, dz, [1, 1, 1], [0, Math.PI / 2, 0]));
    }
    // Bouton central ACTIVE orange.
    glow.push(part(new THREE.CylinderGeometry(0.13, 0.13, 0.16, 16), 0xffffff, face - 0.42, top - 3.16, middle, [1, 1, 1], [0, 0, Math.PI / 2 + tiltZ]));

    // Rangée de sélecteurs de vitesse électroniques D / N / R en aluminium brossé (sans pommeau boule).
    for (let i = -1; i <= 1; i++) {
      const bx = face - 1.65;
      const by = top - 3.58;
      const bz = middle + i * 0.56;
      metal.push(part(box(0.55, 0.16, 0.4), 0xe0e5eb, bx, by, bz));
      (i === -1 ? glow : ledWhite).push(part(box(0.16, 0.04, 0.22), 0xffffff, bx - 0.1, by + 0.09, bz));
    }
    // Bouton Engine Start / Stop cerclé rouge + LED orange.
    metal.push(part(new THREE.CylinderGeometry(0.22, 0.24, 0.14, 18), 0xd8dee4, face - 2.65, top - 3.58, middle));
    glow.push(part(new THREE.CylinderGeometry(0.14, 0.14, 0.16, 16), 0xffffff, face - 2.65, top - 3.57, middle));

    // Toggle switches aviation (Aero / Launch / ESC / Hazard).
    for (let i = -1.5; i <= 1.5; i += 1) {
      metal.push(part(box(0.14, 0.22, 0.08), 0xe8edf2, face - 1.25, top - 3.52, middle + i * 0.34, [1, 1, 1], [0, 0, 0.3]));
    }

    // 6. Rétroviseur intérieur sans cadre sur pied carbone sculpté (conserve `this.reflection`).
    const tilt = -0.2;
    const at = header + 2.6;
    const crown = body.at(at, 6).y - 0.92;
    const across = this.eye.z * 0.35;
    carbon.push(
      part(box(0.26, 0.76, 2.74), 0xd8dee6, at, crown, across, [1, 1, 1], [0, tilt, 0]),
      part(box(0.14, 0.68, 0.16), 0xd8dee6, at + 0.1, crown + 0.56, across),
    );
    const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(2.58, 0.64), this.reflection);
    mirrorGlass.rotation.set(0, -Math.PI / 2 + tilt, 0);
    mirrorGlass.position.set(at - 0.15 * Math.cos(tilt), crown, across + 0.15 * Math.sin(tilt));
    this.group.add(mirrorGlass);

    const add = (parent: THREE.Object3D, list: THREE.BufferGeometry[], material: THREE.Material) => {
      if (list.length > 0) parent.add(new THREE.Mesh(wrap(merge(list), 1.5), material));
    };
    add(this.group, suede, suedeMat);
    add(this.group, carbon, carbonMat);
    add(this.group, metal, metalMat);
    add(this.group, glow, glowMat);
    add(this.group, ledWhite, ledWhiteMat);

    // 7. Volant sculpté Apex + gants de course avec renforts carbone.
    const column = new THREE.Group();
    column.position.copy(hub);
    column.rotation.z = -0.36;
    const w = apexSteeringWheel(cabin);
    const suit = accentOf(setup.color);
    for (const side of [1, -1] as const) {
      w.suede.push(...glove(side, w.radius, suit, true));
    }
    add(this.wheel, w.suede, gripMat);
    add(this.wheel, w.carbon, carbonMat);
    add(this.wheel, w.metal, metalMat);
    add(this.wheel, w.glow, buttonMat);
    column.add(this.wheel);
    this.group.add(column);

    // 8. Combiné flottant en carbone biseauté.
    const dashGlass = new THREE.MeshBasicMaterial({ map: this.instruments.texture });
    this.disposables.push(dashGlass);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(4.1, 2.05), dashGlass);
    screen.rotation.set(0, -Math.PI / 2, 0);
    screen.position.set(0.95, 1.08, 0);
    column.add(screen);

    const clusterCarbon = merge([
      // Visière biseautée fine en carbone apparent.
      part(box(1.1, 0.14, 4.46), 0xe2e8f0, 1.02, 2.15, 0),
      part(box(0.8, 0.12, 4.46), 0xd2d8e0, 1.08, 0.02, 0),
      part(box(0.9, 2.18, 0.14), 0xdce2ea, 1.02, 1.08, 2.2),
      part(box(0.9, 2.18, 0.14), 0xdce2ea, 1.02, 1.08, -2.2),
      part(box(0.18, 2.24, 4.46), 0x707680, 1.16, 1.08, 0),
      // Colonne de direction carbone habillée.
      part(new THREE.CylinderGeometry(0.42, 0.58, 2.4, 16), 0xcfd6de, 1.32, -0.22, 0, [1, 1, 1], [0, 0, Math.PI / 2]),
    ]);
    column.add(new THREE.Mesh(wrap(clusterCarbon, 1.5), carbonMat));

    const clusterTrim = merge([
      part(box(0.08, 0.06, 4.3), 0xe8edf2, 0.9, 2.09, 0),
      part(box(0.08, 2.1, 0.06), 0xe8edf2, 0.9, 1.08, 2.13),
      part(box(0.08, 2.1, 0.06), 0xe8edf2, 0.9, 1.08, -2.13),
    ]);
    column.add(new THREE.Mesh(wrap(clusterTrim, 1.5), metalMat));
    // Ligne LED orange fine sous le combiné TFT.
    column.add(new THREE.Mesh(part(box(0.04, 0.04, 3.6), 0xffffff, 0.89, 0.04, 0), glowMat));

    // 9. Avant-bras : le coude droit reste près du corps pour laisser voir l'écran central.
    for (const side of [1, -1]) {
      const sleeve = new THREE.CylinderGeometry(0.34, 0.52, 1, 14).translate(0, 0.5, 0);
      const mesh = new THREE.Mesh(
        merge([
          part(sleeve, suit),
          part(new THREE.CylinderGeometry(0.37, 0.37, 0.1, 14), 0x16181d, 0, 0.93, 0),
          part(new THREE.CylinderGeometry(0.385, 0.385, 0.025, 14), accent, 0, 0.87, 0),
        ]),
        gripMat,
      );
      this.arms.push({ mesh, hand: v(-0.25, 0, side * w.radius), elbow: v(ex + 0.8, hub.y - 2.4, ez + (side > 0 ? 1.7 : -3)) });
      this.group.add(mesh);
    }
    return column;
  }

  /** Montants, pavillon, portes, planche de bord et console, taillés sur la carrosserie (autres modèles). */
  private shell(body: CarBody, cabin: Cabin, hub: THREE.Vector3, soft: THREE.BufferGeometry[], shiny: THREE.BufferGeometry[], light: THREE.BufferGeometry[]): void {
    const { cowl, header, leather, trim, metal, accent, screen } = cabin;
    const inside = (x: number, rail: number, side: number, pull = 0.35) => {
      const p = body.at(x, rail);
      return v(x, p.y - pull * 0.6, side * (p.z - pull));
    };
    const steps = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
    const back = this.eye.x - 5;

    for (const side of [1, -1]) {
      // Montant de pare-brise, puis bord du toit.
      const pillar = [...steps(cowl, header, 5), ...steps(header, back, 3).slice(1)].map((x) => inside(x, 5, side, 0.3));
      soft.push(bar(pillar, 0.24, trim));
      // Porte : du bord de la vitre au plancher, avec accoudoir et poignée.
      const line = steps(cowl, back, 6);
      const belt = line.map((x) => inside(x, 4.05, side, 0.3));
      const low = line.map((x) => v(x, 3.4, side * (body.at(x, 1).z - 1)));
      const mid = belt.map((p, i) => v(p.x, p.y - 2.2, low[i].z - side * 0.3));
      soft.push(sheet(belt, mid, leather), sheet(mid, low, trim), bar(belt, 0.32, leather));
      const rest = v(hub.x - 2.6, hub.y - 1.1, mid[2].z - side * 0.5);
      soft.push(part(box(5, 0.5, 1), leather, rest.x, rest.y, rest.z));
      shiny.push(part(box(1.4, 0.18, 0.22), metal, rest.x + 1.4, rest.y + 1.3, mid[2].z - side * 0.25));
      if (cabin.glow !== null) light.push(bar(mid.map((p) => v(p.x, p.y + 0.1, p.z - side * 0.15)), 0.05, 0xffffff));
    }

    // Pavillon et traverse au-dessus du pare-brise.
    const roof = (x: number) => [-1, -0.6, 0, 0.6, 1].map((k) => {
      const edge = body.at(x, 5);
      const top = body.at(x, 6);
      return v(x, top.y - 0.3 - (top.y - edge.y) * k * k, k * (edge.z - 0.2));
    });
    const spans = steps(header, back, 3);
    for (let i = 0; i < 3; i++) soft.push(sheet(roof(spans[i]), roof(spans[i + 1]), trim));
    soft.push(bar(roof(header), 0.2, trim));

    // Planche de bord : une vague en travers de la voiture, plus basse devant le passager.
    const deck = hub.y + 1.5;
    const half = body.at(cowl, 4).z - 0.3;
    const slices = Array.from({ length: 13 }, (_, i) => half * (i / 6 - 1));
    const height = (z: number) => Math.min(deck, body.at(cowl - 1, 4.4).y - 0.1) - 0.25 * (z / half) ** 2;
    const far = slices.map((z) => v(cowl + 1.4 - 1.6 * (z / half) ** 2, height(z) + 0.1, z));
    const near = slices.map((z) => v(hub.x + 2.7, height(z), z));
    const lip = slices.map((z) => v(hub.x + 2.3, height(z) - 0.7, z));
    const knee = slices.map((z) => v(hub.x + 3, height(z) - 3, z));
    const floor = slices.map((z) => v(hub.x + 3.4, 3.2, z));
    soft.push(sheet(far, near, leather), sheet(near, lip, leather), sheet(lip, knee, trim), sheet(knee, floor, 0x0e0f11), bar(near, 0.16, leather));
    shiny.push(bar(lip.map((p) => v(p.x - 0.05, p.y - 0.08, p.z)), 0.07, metal));
    if (cabin.glow !== null) light.push(bar(lip.map((p) => v(p.x - 0.1, p.y - 0.3, p.z)), 0.05, 0xffffff));
    soft.push(part(box(16, 0.3, half * 2), 0x050506, back + 7, 3.3, 0));

    // Console centrale, sauf dans la machine à une place.
    const middle = this.eye.z === 0 ? half * 0.62 : 0;
    const face = hub.x + 2.3;
    const top = height(middle) - 0.8;
    const consoleColor = leather === 0x7a4a2a ? metal : trim;
    (consoleColor === metal ? shiny : soft).push(part(box(0.5, 4.6, 2.9), consoleColor, face + 0.4, top - 2.1, middle, [1, 1, 1], [0, 0, -0.22]));
    soft.push(part(box(7, 1.6, 2.7), leather, face - 4, top - 4.4, middle));
    shiny.push(part(new THREE.CylinderGeometry(0.12, 0.16, 1.5, 10), metal, face - 3, top - 3, middle), part(new THREE.SphereGeometry(0.4, 14, 10), accent, face - 3, top - 2.2, middle));
    // Aérateurs ronds cerclés de métal.
    for (const z of [middle - 0.75, middle + 0.75, -half + 1.2, half - 1.2]) {
      const y = height(z) - 0.75;
      shiny.push(part(new THREE.TorusGeometry(0.46, 0.08, 8, 24), metal, hub.x + 2.2, y, z, [1, 1, 1], [0, Math.PI / 2, 0]));
      soft.push(part(new THREE.CylinderGeometry(0.44, 0.44, 0.1, 20), 0x08090a, hub.x + 2.26, y, z, [1, 1, 1], [0, 0, Math.PI / 2]));
      for (const k of [-0.18, 0, 0.18]) shiny.push(part(box(0.06, 0.05, 0.8), metal, hub.x + 2.18, y + k, z));
    }
    if (screen !== 'none') {
      // Écran tourné vers le pilote.
      const [w, h] = screen === 'wide' ? [2.6, 1.5] : [1.7, 2.6];
      const y = screen === 'wide' ? top - 1.3 : top - 1.7;
      const turn: Vec3 = [0, middle > this.eye.z ? 0.16 : -0.16, -0.22];
      soft.push(part(box(0.22, h + 0.2, w + 0.2), 0x050607, face - 0.05, y, middle, [1, 1, 1], turn));
      const m = map(w, h, accent, v(face - 0.24, y, middle), turn);
      this.disposables.push(m.material, m.material.map!);
      this.group.add(m);
    }
    // Trois boutons sous l'écran.
    for (let i = -1; i < 2; i++) shiny.push(part(new THREE.CylinderGeometry(0.24, 0.24, 0.25, 16), metal, face - 0.3, top - (screen === 'tall' ? 3.4 : 2.7), middle + i * 0.8, [1, 1, 1], [0, 0, Math.PI / 2]));

    // Rétroviseur, au milieu du haut de pare-brise, tourné vers le pilote.
    const tilt = this.eye.z === 0 ? 0 : -0.2;
    const at = header + 2.6;
    const crown = body.at(at, 6).y - (this.eye.z === 0 ? 0.4 : 0.95);
    const across = this.eye.z * 0.35;
    soft.push(part(box(0.3, 0.8, 2.7), 0x141518, at, crown, across, [1, 1, 1], [0, tilt, 0]), part(box(0.16, 0.7, 0.16), 0x141518, at + 0.1, crown + 0.6, across));
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.66), this.reflection);
    glass.rotation.set(0, -Math.PI / 2 + tilt, 0);
    glass.position.set(at - 0.18 * Math.cos(tilt), crown, across + 0.18 * Math.sin(tilt));
    this.group.add(glass);
  }

  /** Tourne le volant et les mains, puis raccorde les bras. */
  private steer(angle: number): void {
    this.wheel.rotation.x = angle;
    this.column.updateMatrix();
    this.wheel.updateMatrix();
    for (const { mesh, hand, elbow } of this.arms) {
      const at = hand.clone().applyMatrix4(this.wheel.matrix).applyMatrix4(this.column.matrix);
      const way = at.clone().sub(elbow);
      mesh.position.copy(elbow);
      mesh.scale.set(1, way.length(), 1);
      mesh.quaternion.setFromUnitVectors(v(0, 1, 0), way.normalize());
    }
  }

  /** `steer` : braquage des roues avant, en radians, positif à droite. */
  update(steer: number, dash: Dash): void {
    this.steer(steer * this.ratio);
    this.instruments.draw(dash);
  }

  dispose(): void {
    this.instruments.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

/** Écran central vertical de l'Apex : télémétrie, carte de piste, climatisation et statuts. */
function apexScreen(w: number, h: number, accent: number, at: THREE.Vector3, turn: Vec3): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const c = canvas.getContext('2d')!;
  const [cw, ch] = [canvas.width, canvas.height];
  const color = `#${new THREE.Color(accent).getHexString()}`;

  c.fillStyle = '#070b10';
  c.fillRect(0, 0, cw, ch);

  // Barre d'état haute.
  c.fillStyle = '#0e151f';
  c.fillRect(0, 0, cw, 54);
  c.fillStyle = color;
  c.font = 'bold 20px Arial, sans-serif';
  c.textAlign = 'left';
  c.fillText('APEX TELEMETRY', 22, 34);
  c.fillStyle = '#8fa0b2';
  c.textAlign = 'right';
  c.fillText('LIVE', cw - 22, 34);

  // Grille cartographique.
  c.strokeStyle = '#182433';
  c.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    c.beginPath();
    c.moveTo(0, 54 + ((360 * i) / 8));
    c.lineTo(cw, 54 + ((360 * i) / 8));
    c.stroke();
    c.beginPath();
    c.moveTo((cw * i) / 8, 54);
    c.lineTo((cw * i) / 8, 414);
    c.stroke();
  }

  // Tracé circuit avec secteur actif orange.
  c.strokeStyle = '#dce5ef';
  c.lineWidth = 10;
  c.lineJoin = 'round';
  c.beginPath();
  for (const [x, y] of [[0.2, 0.42], [0.16, 0.2], [0.38, 0.14], [0.56, 0.26], [0.76, 0.18], [0.85, 0.34], [0.64, 0.46], [0.42, 0.4]]) {
    c.lineTo(x * cw, y * ch);
  }
  c.closePath();
  c.stroke();

  c.fillStyle = color;
  c.beginPath();
  c.arc(0.56 * cw, 0.26 * ch, 12, 0, Math.PI * 2);
  c.fill();

  // Carte télémétrie G-force / Secteurs.
  c.fillStyle = '#0d141d';
  c.fillRect(24, 434, cw - 48, 178);
  c.strokeStyle = 'rgba(255,122,31,0.35)';
  c.lineWidth = 2;
  c.strokeRect(24, 434, cw - 48, 178);

  const metrics: [string, string, string][] = [
    ['SECTOR 1', '28.41s', '#26d97c'],
    ['SECTOR 2', '31.08s', color],
    ['BRAKE TEMP', '540 °C', '#f2f6fa'],
    ['AERO DRAG', 'LOW', '#4ea3ff'],
  ];
  metrics.forEach(([k, val, col], i) => {
    const colX = i % 2 === 0 ? 44 : 280;
    const rowY = i < 2 ? 474 : 550;
    c.textAlign = 'left';
    c.fillStyle = '#6f8296';
    c.font = 'bold 17px Arial, sans-serif';
    c.fillText(k, colX, rowY);
    c.fillStyle = col;
    c.font = 'bold 30px Arial, sans-serif';
    c.fillText(val, colX, rowY + 34);
  });

  // Barre climatisation / raccourcis tactiles en bas.
  c.fillStyle = '#0e151f';
  c.fillRect(0, 646, cw, 122);
  c.textAlign = 'center';
  c.fillStyle = '#e8edf2';
  c.font = 'bold 36px Arial, sans-serif';
  c.fillText('20.5°', 96, 718);
  c.fillText('20.5°', cw - 96, 718);
  c.fillStyle = color;
  c.font = 'bold 20px Arial, sans-serif';
  c.fillText('A/C SYNC', cw / 2, 712);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture }));
  mesh.position.copy(at);
  mesh.quaternion.setFromEuler(new THREE.Euler(...turn)).multiply(new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), -Math.PI / 2));
  return mesh;
}

/** Écran de navigation standard, dessiné une fois : tracé et jauges. */
function map(w: number, h: number, accent: number, at: THREE.Vector3, turn: Vec3): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [Math.round(w * 100), Math.round(h * 100)];
  const c = canvas.getContext('2d')!;
  const [cw, ch] = [canvas.width, canvas.height];
  const color = `#${new THREE.Color(accent).getHexString()}`;
  c.fillStyle = '#0a0f14';
  c.fillRect(0, 0, cw, ch);
  c.strokeStyle = '#1b2731';
  c.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    c.strokeRect(0, (ch * i) / 8, cw, 0);
    c.strokeRect((cw * i) / 8, 0, 0, ch);
  }
  c.strokeStyle = '#e8edf1';
  c.lineWidth = 7;
  c.lineJoin = 'round';
  c.beginPath();
  for (const [x, y] of [[0.2, 0.7], [0.16, 0.34], [0.36, 0.2], [0.52, 0.42], [0.72, 0.24], [0.84, 0.5], [0.66, 0.74], [0.44, 0.66]]) c.lineTo(x * cw, y * ch);
  c.closePath();
  c.stroke();
  c.fillStyle = color;
  c.beginPath();
  c.arc(0.52 * cw, 0.42 * ch, 9, 0, Math.PI * 2);
  c.fill();
  for (let i = 0; i < 4; i++) c.fillRect(cw * (0.08 + i * 0.22), ch * 0.88, cw * (0.08 + 0.03 * i), ch * 0.05);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture }));
  mesh.position.copy(at);
  mesh.quaternion.setFromEuler(new THREE.Euler(...turn)).multiply(new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), -Math.PI / 2));
  return mesh;
}

/** Combinaison du pilote : la couleur de la voiture, assombrie pour rester lisible. */
const accentOf = (color: number): number => new THREE.Color(color).multiplyScalar(0.55).getHex();
