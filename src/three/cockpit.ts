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
  apex: { cowl: 13.8, header: 0.8, eye: [-1, 11.85, SIDE], leather: 0x202226, trim: 0x15171a, metal: 0x767d85, accent: 0xff7a1f, rim: 'flat', dial: ['#07090c', '#ffffff', '#ff7a1f'], screen: 'tall', glow: null },
  // Compte-tours au centre, écran haut perché, console tournée vers le pilote.
  ronin: { cowl: 9.2, header: -0.2, eye: [-1.4, 13.85, SIDE], leather: 0x1b1c1f, trim: 0x3a3e44, metal: 0xaab1b8, accent: 0xb3202a, rim: 'round', dial: ['#141619', '#f2f4f6', '#e3262e'], screen: 'wide', glow: null },
  // Cuir havane et console en aluminium bouchonné.
  titan: { cowl: 10.4, header: 0.6, eye: [-1.4, 12.35, SIDE], leather: 0x7a4a2a, trim: 0x23262b, metal: 0xd3d8dd, accent: 0x7a4a2a, rim: 'round', dial: ['#14202f', '#f6eedd', '#ff5a36'], screen: 'none', glow: null },
  monoplace: { cowl: 6, header: -1.6, eye: [2.9, 11.1, 0], leather: 0x16171a, trim: 0x101113, metal: 0x8d959d, accent: 0xf4cf1f, rim: 'formula', dial: ['#04090c', '#ffffff', '#5fe3ff'], screen: 'none', glow: null },
  nocturne: { cowl: 3.8, header: -4.4, eye: [-6.2, 12.65, 0], leather: 0x141518, trim: 0x22252a, metal: 0x4b5159, accent: 0x58c8ff, rim: 'yoke', dial: ['#071017', '#e6f6ff', '#58c8ff'], screen: 'wide', glow: 0x58c8ff },
};

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Volume rond le long d'une ligne. */
function bar(points: THREE.Vector3[], radius: number, color: number, flat = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  return part(new THREE.TubeGeometry(curve, Math.max(2, points.length * 5), radius, 8), color, 0, 0, 0, [1, 1, flat]);
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Surface tendue entre deux lignes, visible des deux côtés. */
function sheet(a: THREE.Vector3[], b: THREE.Vector3[], color: number): THREE.BufferGeometry {
  const at: number[] = [];
  for (let i = 0; i + 1 < a.length; i++) for (const p of [a[i], b[i], a[i + 1], a[i + 1], b[i], b[i + 1]]) at.push(p.x, p.y, p.z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.computeVertexNormals();
  return part(g, color);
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
function glove(side: 1 | -1, radius: number, color: number): THREE.BufferGeometry[] {
  const z = side * radius;
  const parts = [
    part(new THREE.SphereGeometry(0.46, 14, 10), 0x1a1b1e, -0.05, 0.25, z, [0.85, 1.15, 0.8]),
    // Bande de couleur sur le dos du gant.
    part(box(0.1, 0.5, 0.2), color, -0.42, 0.28, z),
    // Pouce, posé le long de la jante.
    bar([v(-0.2, 0.35, z - side * 0.25), v(-0.28, 0.7, z - side * 0.2), v(-0.2, 1, z - side * 0.05)], 0.12, 0x1a1b1e),
  ];
  for (let i = 0; i < 4; i++) parts.push(bar([v(-0.1, 0.62 - i * 0.24, z + side * 0.3), v(0.24, 0.6 - i * 0.24, z + side * 0.16), v(0.27, 0.58 - i * 0.24, z - side * 0.22)], 0.12, 0x1a1b1e));
  return parts;
}

/** Instruments dessinés sur une petite toile, redessinée quelques fois par seconde. */
class Instruments {
  readonly texture: THREE.CanvasTexture;
  private readonly c: CanvasRenderingContext2D;
  private shown = '';

  constructor(private readonly cabin: Cabin, private readonly maxRpm: number) {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [512, 256];
    this.c = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.draw({ kmh: 0, rpm: 0, gear: 1 });
  }

  draw({ kmh, rpm, gear }: Dash): void {
    const state = `${Math.round(kmh)}/${Math.round((rpm / this.maxRpm) * 60)}/${gear}`;
    if (state === this.shown) return;
    this.shown = state;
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
    this.texture.needsUpdate = true;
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

  /** `plan` est le plan de la carrosserie, ou null pour une voiture sans toit. */
  constructor(setup: CarSetup, plan: Blueprint | null) {
    const cabin = CABINS[setup.model];
    this.eye = v(...cabin.eye);
    this.ratio = cabin.rim === 'formula' || cabin.rim === 'yoke' ? 1.3 : 2.4;
    this.instruments = new Instruments(cabin, ENGINES[setup.model].maxRpm);
    const soft: THREE.BufferGeometry[] = [];
    const shiny: THREE.BufferGeometry[] = [];
    const light: THREE.BufferGeometry[] = [];
    const [ex, ey, ez] = cabin.eye;
    const open = plan === null;
    // Volant : à bout de bras, un peu plus bas que les yeux.
    const hub = v(ex + (open ? 3.9 : 6.2), ey - (open ? 1.75 : 3), ez);

    if (plan) this.shell(new CarBody(plan), cabin, hub, soft, shiny, light);
    else {
      // Bord du cockpit rembourré, autour du pilote.
      soft.push(bar([v(-1.6, 9.5, -2.1), v(2, 9.5, -2.2), v(5, 9.2, -1.9), v(6.4, 9, 0), v(5, 9.2, 1.9), v(2, 9.5, 2.2), v(-1.6, 9.5, 2.1)], 0.42, cabin.leather));
      soft.push(part(box(8, 0.3, 4), 0x0c0d0f, 2.4, 6.6, 0));
    }

    const lens = (color: number) => new THREE.MeshBasicMaterial({ color });
    const add = (parent: THREE.Object3D, list: THREE.BufferGeometry[], material: THREE.Material) => {
      if (list.length > 0) parent.add(new THREE.Mesh(merge(list), material));
    };
    const fabric = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, envMapIntensity: 0.5 });
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.75 });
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

  /** Montants, pavillon, portes, planche de bord et console, taillés sur la carrosserie. */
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
      this.group.add(map(w, h, accent, v(face - 0.24, y, middle), turn));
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
  }
}

/** Écran de navigation, dessiné une fois : tracé et jauges. */
function map(w: number, h: number, accent: number, at: THREE.Vector3, turn: Vec3): THREE.Mesh {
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
