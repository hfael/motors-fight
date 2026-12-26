import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarModel, CarSetup, WheelStyle } from '../core/types';

export const CAR_MODELS: { value: CarModel; label: string }[] = [
  { value: 'kurve', label: 'Kurve' },
  { value: 'rossa', label: 'Rossa' },
  { value: 'toro', label: 'Toro' },
  { value: 'apex', label: 'Apex' },
];

/** Courbe donnée par des points [x, valeur], de l'arrière (x négatif) vers l'avant. */
type Curve = [number, number][];
/** Point d'une surface : x en long, v en travers. 0 = bas du flanc, 1 = arête, 2 = axe de la voiture. */
type Surface = (x: number, v: number) => THREE.Vector3;
/** Quatre coins [x, v] d'une pièce posée sur la carrosserie. */
type Quad = [[number, number], [number, number], [number, number], [number, number]];

interface Shape {
  /** Lignes tendues et facettes au lieu de courbes. */
  sharp: boolean;
  axles: [front: number, rear: number];
  wheelRadius?: number;
  archRadius?: number;
  roundedEnds?: boolean;
  archBlend?: boolean;
  sideScoop?: { center: number; depth: number; spread: number; angular?: boolean };
  hoodRecess?: number;
  darkSportRims?: boolean;
  darkPaint?: boolean;
  brakeCalipers?: boolean;
  openExhaustSides?: number;
  exhaustRadius?: number;
  loweredDiffuser?: boolean;
  ventLift?: Record<number, number>;
  lightLift?: number;
  trim?: (shape: Shape, body: Surface, cabin: Surface, parts: Parts) => void;
  /** Demi-largeur, hauteur des ailes, hauteur au centre. */
  width: Curve;
  shoulder: Curve;
  deck: Curve;
  /** Habitacle : ligne de toit et demi-largeur à la base. */
  roof: Curve;
  cabin: Curve;
  windshield: Quad;
  rearWindow: Quad;
  sideWindow: Quad;
  headlights: Quad[];
  /** Phares ronds, façon Kurve : [x, z]. */
  roundLights?: [number, number];
  /** Pièces noires : prises d'air, grilles, capot moteur. */
  vents: Quad[];
  taillights: 'bar' | 'round' | 'arrow' | 'blade';
  exhausts: [y: number, z: number][];
  /** Position de l'aileron : x et hauteur du support. */
  wing: [x: number, y: number];
  wingRise?: number;
}

const WHEEL_RADIUS = 4.25;
const ARCH_RADIUS = 4.75;
const SILL = 1.7;
const TAIL = -28;
const NOSE = 28;

const SHAPES: Record<CarModel, Shape> = {
  kurve: {
    sharp: false,
    axles: [16.4, -14.25],
    wheelRadius: 4.55,
    archRadius: 5.13,
    roundedEnds: true,
    archBlend: true,
    sideScoop: { center: 9.4, depth: 0.77, spread: 10 },
    darkSportRims: true,
    openExhaustSides: 16,
    brakeCalipers: true,
    trim: addKurveTrim,
    width: [[-28, 10.7], [-26.5, 12.5], [-21, 14.05], [-14, 14.5], [-6, 13.1], [3, 12.35], [10, 12.85], [16, 13.55], [22, 12.75], [26, 11.5], [28, 9.15]],
    shoulder: [[-28, 8.6], [-25, 10.45], [-20, 11.25], [-14, 11.65], [-5, 10.4], [6, 9.95], [15, 11.35], [20, 10.9], [25, 8.55], [28, 5.65]],
    deck: [[-28, 8.95], [-25, 10.12], [-20, 11.39], [-12, 12], [0, 10.6], [10, 9.7], [17, 8.95], [24, 7.45], [28, 5.4]],
    roof: [[-25, 9.9], [-19, 12.7], [-13, 15.05], [-6, 16.75], [-0.75, 17.15], [4.1, 16.45], [8.2, 13.66], [13.35, 9]],
    cabin: [[-25, 7.75], [-17, 9.65], [-7, 10.8], [4, 10.55], [13.35, 9.25]],
    windshield: [[4, 1.06], [12.4, 1.04], [12.4, 2], [4, 2]],
    rearWindow: [[-21, 1.3], [-9.1, 1.17], [-9.1, 2], [-21, 2]],
    sideWindow: [[-14.15, 0.41], [9.6, 0.34], [3.05, 0.94], [-8.35, 0.91]],
    headlights: [],
    roundLights: [22.15, 9.3],
    vents: [
      [[7.3, 0.29], [10.5, 0.36], [11.05, 0.84], [9.4, 0.89]],
      [[-9.85, 0.38], [-5.7, 0.56], [-7.6, 0.77], [-11.05, 0.85]],
      [[14.8, 1.43], [18.5, 1.37], [17.6, 1.57], [14.2, 1.63]],
    ],
    taillights: 'bar',
    exhausts: [[3.8, 1.45]],
    wing: [-25.75, 10.2],
    wingRise: 7.65,
  },
  rossa: {
    sharp: false,
    axles: [16.6, -14.6],
    wheelRadius: 4.65,
    archRadius: 5.23,
    roundedEnds: true,
    archBlend: true,
    sideScoop: { center: -7.15, depth: 1.45, spread: 15 },
    hoodRecess: 0.18,
    darkSportRims: true,
    darkPaint: true,
    brakeCalipers: true,
    loweredDiffuser: true,
    ventLift: { 0: 0.22 },
    lightLift: 0.09,
    trim: addRossaTrim,
    width: [[-28, 11.5], [-26, 13.2], [-20, 14.2], [-14, 14.5], [-8, 13.4], [-2, 12.2], [7, 12.3], [16, 13.2], [22, 12.9], [26, 11.8], [28, 9.7]],
    shoulder: [[-28, 9.9], [-25, 10.6], [-19, 11.65], [-13, 11.95], [-6, 10.8], [4, 9.25], [12, 10.4], [17, 11.05], [21, 9.9], [25, 7.8], [28, 5.6]],
    deck: [[-28, 9], [-24, 9.8], [-16, 10.65], [-6, 10.4], [4, 9.15], [12, 9.1], [18, 8.25], [22.5, 7.25], [25.7, 6.1], [28, 5.1]],
    roof: [[-22, 9.3], [-15, 11.5], [-9, 13.65], [-4, 15.1], [1, 15.45], [5, 14.75], [9, 12.25], [14, 7.85]],
    cabin: [[-22, 6.3], [-14, 8.8], [-8, 9.55], [0, 10.2], [7, 10.35], [14, 9.2]],
    windshield: [[3, 1.08], [13.1, 1.04], [13.1, 2], [3, 2]],
    rearWindow: [[-20.2, 1.29], [-7.3, 1.17], [-7.3, 2], [-20.2, 2]],
    sideWindow: [[-9.25, 0.35], [10.25, 0.35], [3.65, 0.95], [-5.5, 0.95]],
    headlights: [[[19.3, 1.075], [25.3, 1.14], [24.9, 1.19], [19.85, 1.139]]],
    vents: [
      [[-9.55, 0.42], [-3.75, 0.69], [-6.2, 0.88], [-10.15, 0.95]],
      [[18.85, 1.045], [25.6, 1.12], [25.26, 1.23], [19.05, 1.183]],
      [[15.8, 1.51], [19.25, 1.48], [18.4, 1.57], [15.3, 1.61]],
      [[-22.1, 1.32], [-19.9, 1.38], [-19.9, 1.64], [-22.1, 1.62]],
    ],
    taillights: 'round',
    exhausts: [[4.05, 7.5]],
    wing: [-25, 10.8],
  },
  toro: {
    sharp: true,
    axles: [17, -14.5],
    wheelRadius: 4.65,
    archRadius: 5.16,
    sideScoop: { center: -6.15, depth: 1.4, spread: 6.5, angular: true },
    darkSportRims: true,
    openExhaustSides: 6,
    exhaustRadius: 1.33,
    ventLift: { 0: 0.22 },
    trim: addToroTrim,
    width: [[-28, 11.8], [-26, 13.6], [-17, 14.65], [-12, 14.4], [-7, 13.6], [3, 12.1], [12, 12.55], [18, 13.35], [23, 12.8], [26, 11.6], [28, 8.6]],
    shoulder: [[-28, 9.55], [-24, 11.1], [-16, 11.55], [-10, 11.35], [-2, 9.6], [7, 9.05], [13, 10.45], [18, 10.5], [23, 8.05], [28, 4.7]],
    deck: [[-28, 9.1], [-23, 10.85], [-11, 11.1], [-3, 10.6], [5, 8.85], [15, 7.35], [22, 5.85], [28, 4.6]],
    roof: [[-25, 9.7], [-18, 11.1], [-9, 13.55], [-3.75, 14.55], [1.65, 14.5], [15.6, 7.05]],
    cabin: [[-25, 5.8], [-14, 8.2], [-7, 9.4], [1.7, 10.15], [15.6, 9.5]],
    windshield: [[1.8, 1.09], [14.2, 1.045], [14.2, 2], [1.8, 2]],
    rearWindow: [[-22.1, 1.34], [-6, 1.18], [-6, 2], [-22.1, 2]],
    sideWindow: [[-11.2, 0.38], [11.4, 0.35], [2.95, 0.94], [-5.4, 0.88]],
    headlights: [
      [[19.65, 1.075], [25.2, 1.12], [24.8, 1.165], [19.9, 1.125]],
      [[21, 1.118], [22.15, 1.135], [20.5, 1.29], [19.8, 1.245]],
    ],
    vents: [
      [[-9.2, 0.21], [-2.7, 0.37], [-6.25, 0.9], [-10.2, 0.94]],
      [[19, 1.025], [25.45, 1.085], [25.2, 1.245], [19.2, 1.245]],
      [[24.2, 0.17], [27.7, 0.18], [27.7, 0.72], [25.65, 0.77]],
      [[-25.95, 1.32], [-22.5, 1.25], [-22.5, 1.86], [-25.95, 1.9]],
    ],
    taillights: 'arrow',
    exhausts: [[6.2, 2.2]],
    wing: [-25.5, 10.6],
  },
  apex: {
    sharp: false,
    axles: [16.85, -14.35],
    wheelRadius: 4.6,
    archRadius: 5.23,
    roundedEnds: true,
    sideScoop: { center: -5.15, depth: 1.65, spread: 26 },
    hoodRecess: 0.2,
    darkSportRims: true,
    openExhaustSides: 14,
    ventLift: { 1: 0.22 },
    trim: addApexTrim,
    width: [[-28, 11.6], [-26, 13.35], [-20, 14.2], [-14, 14.35], [-8, 13.5], [-2, 11.85], [4, 11.55], [9, 12.2], [16, 13.5], [21, 13], [25.5, 11.4], [28, 9]],
    shoulder: [[-28, 9.45], [-24, 10.8], [-17, 11.8], [-12, 11.5], [-4, 9.5], [4, 8.85], [12, 10.25], [17, 10.8], [21, 9.6], [25, 7.2], [28, 5.4]],
    deck: [[-28, 9.1], [-23, 10.15], [-16, 10.5], [-6, 10.45], [4, 8.6], [12, 7.8], [19, 6.75], [25, 5.75], [28, 5.15]],
    roof: [[-24, 9.4], [-17, 11.25], [-9, 13.75], [-2, 15.15], [2.3, 14.85], [7, 13.3], [11, 10.1], [15, 6.4]],
    cabin: [[-24, 4.6], [-14, 7.3], [-4, 9.5], [5, 9.7], [15, 8.1]],
    windshield: [[2.65, 1.04], [13.35, 1.02], [13.35, 2], [2.65, 2]],
    rearWindow: [[-20.4, 1.35], [-8.65, 1.24], [-8.65, 2], [-20.4, 2]],
    sideWindow: [[-12.15, 0.41], [10, 0.31], [2.75, 0.94], [-5.7, 0.94]],
    headlights: [[[18.25, 1.09], [25.1, 1.25], [24.9, 1.29], [18.7, 1.135]]],
    vents: [
      [[17.4, 1.035], [25.45, 1.19], [25.05, 1.37], [18.35, 1.21]],
      [[-9.7, 0.25], [-0.5, 0.52], [-4.7, 0.84], [-10.2, 0.93]],
      [[25.2, 0.12], [27.55, 0.12], [27.55, 0.57], [25.4, 0.51]],
    ],
    taillights: 'blade',
    exhausts: [[7.35, 0.95], [7.35, 2.85]],
    wing: [-25, 10],
  },
};

function roundedNoseX(x: number, y: number, z: number): number {
  const approach = Math.max(0, (x - 20) / 8);
  return x + approach ** 2 * (0.65 - 2.65 * (z / 11) ** 2 - 0.11 * (y - 4.1) ** 2);
}

function roundedTailX(x: number, y: number, z: number): number {
  const approach = Math.max(0, (-x - 21) / 7);
  const undercut = Math.max(0, (8.5 - y) / 6.5);
  return x + approach ** 2 * (1.7 * undercut ** 2 + 1.35 * (z / 11.5) ** 4);
}

function roundedBodyX(x: number, y: number, z: number): number {
  return x > 0 ? roundedNoseX(x, y, z) : roundedTailX(x, y, z);
}

/** Valeur d'une courbe en x, droite ou lissée sans dépassement. */
function sample(curve: Curve, x: number, sharp: boolean): number {
  let i = 0;
  while (i < curve.length - 2 && x > curve[i + 1]![0]) i++;
  const [x0, y0] = curve[i]!;
  const [x1, y1] = curve[i + 1]!;
  const t = THREE.MathUtils.clamp((x - x0) / (x1 - x0), 0, 1);
  if (sharp) return y0 + (y1 - y0) * t;
  const slope = (k: number): number => {
    const a = curve[k - 1];
    const b = curve[k]!;
    const c = curve[k + 1];
    if (!a) return (c![1] - b[1]) / (c![0] - b[0]);
    if (!c) return (b[1] - a[1]) / (b[0] - a[0]);
    const left = (b[1] - a[1]) / (b[0] - a[0]);
    const right = (c[1] - b[1]) / (c[0] - b[0]);
    return left * right <= 0 ? 0 : (2 * left * right) / (left + right);
  };
  const h = x1 - x0;
  return (
    (2 * t ** 3 - 3 * t ** 2 + 1) * y0 + (t ** 3 - 2 * t ** 2 + t) * h * slope(i) +
    (3 * t ** 2 - 2 * t ** 3) * y1 + (t ** 3 - t ** 2) * h * slope(i + 1)
  );
}

function bodySurface(s: Shape): Surface {
  const { roundedEnds, archBlend, sideScoop, hoodRecess } = s;
  const wheel = s.wheelRadius ?? WHEEL_RADIUS;
  const arch = s.archRadius ?? ARCH_RADIUS;
  return (x, v) => {
    const w = sample(s.width, x, s.sharp);
    const shoulder = sample(s.shoulder, x, s.sharp);
    const deck = sample(s.deck, x, s.sharp);
    let bottom = SILL + 0.5 * Math.max(0, (Math.abs(x) - 23) / 5) ** 2;
    if (v <= 1 || roundedEnds) {
      for (const axle of s.axles) {
        const d = Math.abs(x - axle);
        if (d <= arch) {
          const archTop = archBlend ? Math.sqrt(arch ** 2 - d ** 2 + 0.12) - Math.sqrt(0.12) : Math.sqrt(arch ** 2 - d ** 2);
          bottom = Math.max(bottom, wheel + archTop);
        } else if (roundedEnds && d < arch + 0.65) {
          const t = (d - arch) / 0.65;
          bottom = Math.max(bottom, THREE.MathUtils.lerp(wheel, SILL, t * t * (3 - 2 * t)));
        }
      }
    }
    const top = roundedEnds ? Math.max(shoulder, bottom + 0.4) : shoulder;
    if (v <= 1) {
      const height = bottom + (Math.max(top, bottom + 0.4) - bottom) * v;
      const rise = THREE.MathUtils.clamp((height - SILL) / (top - SILL), 0, 1);
      const side = s.sharp ? 1 - 0.09 * Math.abs(rise - 0.45) * 2 : 1 - 0.07 * (1 - rise) ** 2 - 0.09 * rise ** 5;
      let scoop = 0;
      if (sideScoop) {
        const distance = x - sideScoop.center;
        const profile = sideScoop.angular
          ? Math.max(0, 1 - Math.abs(distance) / sideScoop.spread - Math.abs(v - 0.64) / 0.54)
          : Math.exp(-(distance ** 2) / sideScoop.spread - ((v - 0.69) ** 2) / 0.064) * Math.min(1, (1 - v) * 5);
        scoop = sideScoop.depth * profile;
      }
      const z = w * side - scoop;
      return new THREE.Vector3(roundedEnds ? roundedBodyX(x, height, z) : x, height, z);
    }
    const u = 2 - v;
    const recess = (hoodRecess ?? 0) * Math.exp(-((x - 22.4) ** 2) / 15 - ((v - 1.12) ** 2) / 0.007) * Math.min(1, (v - 1) * 12);
    const y = deck + (top - deck) * u ** (s.sharp ? 1.6 : 2.6) - recess;
    const z = w * 0.91 * u;
    return new THREE.Vector3(roundedEnds ? roundedBodyX(x, y, z) : x, y, z);
  };
}

function cabinSurface(s: Shape): Surface {
  return (x, v) => {
    const roof = sample(s.roof, x, s.sharp);
    const base = Math.min(sample(s.deck, x, s.sharp) - 0.6, roof - 0.1);
    const w = sample(s.cabin, x, s.sharp);
    const lean = THREE.MathUtils.clamp((roof - base) / 6, 0, 1) * 0.27;
    if (v <= 1) return new THREE.Vector3(x, base + (roof - 0.7 - base) * v, w * (1 - lean * v ** 1.4));
    const u = 2 - v;
    return new THREE.Vector3(x, roof - 0.7 * u ** 3, w * (1 - lean) * u);
  };
}

/** Grille de points (rangées en x croissant, colonnes en v croissant) transformée en surface. */
function grid(rows: THREE.Vector3[][], mirror: boolean): THREE.BufferGeometry {
  const cols = rows[0]!.length;
  const positions = rows.flat().flatMap((p) => [p.x, p.y, mirror ? -p.z : p.z]);
  const index: number[] = [];
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + cols;
      if (mirror) index.push(a, a + 1, b, b, a + 1, b + 1);
      else index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Pièce qui épouse une surface, posée juste au-dessus, des deux côtés de la voiture. */
function decal(surface: Surface, [a, b, c, d]: Quad, lift = 0.07, across = 8): THREE.BufferGeometry[] {
  const lengthwise = Math.max(2, Math.ceil(Math.abs(b[0] - a[0]) / 1.2));
  const rows = Array.from({ length: lengthwise + 1 }, (_, i) =>
    Array.from({ length: across + 1 }, (_, j) => {
      const t = i / lengthwise;
      const k = j / across;
      const mix = (n: 0 | 1) => (a[n] * (1 - t) + b[n] * t) * (1 - k) + (d[n] * (1 - t) + c[n] * t) * k;
      const x = mix(0);
      const v = mix(1);
      const p = surface(x, v);
      const e = 0.02;
      const dx = surface(x + e, v).sub(surface(x - e, v));
      const dv = surface(x, Math.min(2, v + e)).sub(surface(x, Math.max(0, v - e)));
      const normal = dx.cross(dv).normalize();
      if (normal.lengthSq() < 0.5) normal.set(0, 1, 0);
      if (v > 1.98) normal.setZ(0);
      return p.addScaledVector(normal, lift);
    }),
  );
  return [grid(rows, false), grid(rows, true)];
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z);
}

const bothSides = (make: (side: 1 | -1) => THREE.BufferGeometry): THREE.BufferGeometry[] => [make(1), make(-1)];

/** Coque : flancs avec passages de roues, capot et ailes, fermée à l'avant et à l'arrière. */
function shell(s: Shape, surface: Surface): THREE.BufferGeometry[] {
  const arch = s.archRadius ?? ARCH_RADIUS;
  const xs = new Set<number>();
  const sections = s.roundedEnds ? 64 : 44;
  for (let i = 0; i <= sections; i++) xs.add(TAIL + ((NOSE - TAIL) * i) / sections);
  for (const axle of s.axles) {
    for (let i = 0; i <= 14; i++) xs.add(axle - Math.cos((i / 14) * Math.PI) * arch);
    xs.add(axle - arch - 0.01).add(axle + arch + 0.01);
    if (s.roundedEnds) {
      for (const span of [0.18, 0.36, 0.6]) xs.add(axle - arch - span).add(axle + arch + span);
    }
  }
  const sorted = [...xs].sort((a, b) => a - b);
  const vs = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.87, 0.95, 1, 1.06, 1.14, 1.25, 1.4, 1.55, 1.7, 1.85, 2];
  const rows = sorted.map((x) => vs.map((v) => surface(x, v)));
  const cap = (row: THREE.Vector3[], front: boolean): THREE.BufferGeometry[] => {
    if (s.roundedEnds) {
      const end = front ? NOSE : TAIL;
      const fascia = Array.from({ length: 10 }, (_, i) => row.map(p => {
        const z = p.z * (front ? 1 - i / 9 : i / 9);
        return new THREE.Vector3(roundedBodyX(end, p.y, z), p.y, z);
      }));
      return [grid(fascia, false), grid(fascia, true)];
    }
    const flat = row.map((p) => new THREE.Vector3(p.x, p.y, 0));
    return [false, true].map((mirror) => grid(front ? [row, flat] : [flat, row], mirror));
  };
  return [grid(rows, false), grid(rows, true), ...cap(rows[0]!, false), ...cap(rows.at(-1)!, true)];
}

function cabinShell(s: Shape, surface: Surface): THREE.BufferGeometry[] {
  const from = s.roof[0]![0];
  const to = s.roof.at(-1)![0];
  const vs = [0, 0.25, 0.5, 0.75, 0.92, 1, 1.1, 1.25, 1.5, 1.75, 2];
  const rows = Array.from({ length: 33 }, (_, i) => vs.map((v) => surface(from + ((to - from) * i) / 32, v)));
  return [grid(rows, false), grid(rows, true)];
}

/** Soubassement et intérieur des passages de roues. */
function underbody(s: Shape, surface: Surface): THREE.BufferGeometry[] {
  const arch = s.archRadius ?? ARCH_RADIUS;
  const wheel = s.wheelRadius ?? WHEEL_RADIUS;
  const parts = [box(44, 3.6, 15, -3, 3.3, 0), box(20, 1, 20, 0.8, 2.1, 0)];
  for (const axle of s.axles) {
    const rows = Array.from({ length: 15 }, (_, i) => {
      const angle = Math.PI * (1 - i / 14);
      const x = axle + Math.cos(angle) * arch * 0.999;
      const edge = s.roundedEnds
        ? surface(x, 0)
        : new THREE.Vector3(x, wheel + Math.sin(angle) * arch, surface(x, 0).z);
      return [edge, new THREE.Vector3(edge.x, edge.y, 6)];
    });
    // Vue de l'intérieur : la face visible est tournée vers la roue.
    parts.push(grid(rows.map((row) => [...row].reverse()), false), grid(rows.map((row) => [...row].reverse()), true));
  }
  return parts;
}

function wheel(style: WheelStyle, width: number, materials: Materials, darkRim: boolean, radius: number): THREE.Group {
  const half = width / 2;
  const r = WHEEL_RADIUS;
  const tyre = new THREE.LatheGeometry(
    [[3.3, -half], [r - 0.5, -half], [r - 0.1, -half + 0.35], [r, 0], [r - 0.1, half - 0.35], [r - 0.5, half], [3.3, half]].map(([x, y]) => new THREE.Vector2(x, y)),
    28,
  ).rotateX(Math.PI / 2);

  const rim: THREE.BufferGeometry[] = [];
  const face = half - 0.35;
  const barrel = new THREE.LatheGeometry([[2.95, -half], [2.95, face - 0.2], [3.2, half + 0.03], [3.45, half + 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 28);
  rim.push(barrel.rotateX(Math.PI / 2));
  const spokes = { classic: 5, sport: 10, star: 5 }[style];
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2;
    if (style === 'star') {
      const point = new THREE.CylinderGeometry(0.25, 1, 2.7, 4).translate(0, 1.75, 0).scale(1, 1, 0.35);
      rim.push(point.rotateZ(angle).translate(0, 0, face));
    } else {
      rim.push(box(style === 'classic' ? 1.05 : 0.38, 2.6, 0.5, 0, 1.8, face).rotateZ(angle));
    }
  }
  rim.push(new THREE.CylinderGeometry(0.75, 0.75, 0.7, 16).rotateX(Math.PI / 2).translate(0, 0, face));

  const backing = new THREE.CylinderGeometry(3.35, 3.35, 0.2, 24).rotateX(Math.PI / 2).translate(0, 0, face - 1.4);
  const group = new THREE.Group();
  const finish = style === 'star' ? materials.gold : darkRim ? materials.black : materials.rim;
  group.add(new THREE.Mesh(merge([tyre, backing]), materials.rubber), new THREE.Mesh(merge(rim), finish));
  group.add(new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.3, 20).rotateX(Math.PI / 2).translate(0, 0, face - 0.7), materials.steel));
  // Braquage (y) appliqué après la rotation de la roue (z).
  group.rotation.order = 'YXZ';
  group.scale.set(radius / r, radius / r, 1);
  return group;
}

function createMaterials(color: number) {
  const { r, g, b } = new THREE.Color(color).convertLinearToSRGB();
  const light = 0.3 * r + 0.59 * g + 0.11 * b > 0.6;
  const standard = (c: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color: c, roughness, metalness, ...extra });
  return {
    paint: standard(color, 0.28, 0.35),
    accent: standard(light ? 0x15171b : 0xf4f4f2, 0.35, 0.1),
    glass: standard(0x0a0e13, 0.08, 0.6),
    black: standard(0x101114, 0.65, 0.1),
    rubber: standard(0x17181a, 0.9),
    rim: standard(0xc9ced4, 0.3, 0.8),
    gold: standard(0xc9962e, 0.3, 0.8),
    steel: standard(0x6d7278, 0.45, 0.8),
    lamp: standard(0xffffff, 0.2, 0, { emissive: 0xdfeaff, emissiveIntensity: 0.9 }),
    tail: standard(0xc3121a, 0.3, 0, { emissive: 0xff1a1a, emissiveIntensity: 0.8 }),
  };
}
type Materials = ReturnType<typeof createMaterials>;

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = parts.map((part) => {
    const g = part.index ? part.toNonIndexed() : part;
    g.deleteAttribute('uv');
    return g;
  });
  return mergeGeometries(clean);
}

function taillights(s: Shape): THREE.BufferGeometry[] {
  const x = TAIL - 0.1;
  const w = sample(s.width, TAIL, s.sharp);
  const y = sample(s.shoulder, TAIL, s.sharp) - 1.6;
  switch (s.taillights) {
    case 'bar':
      return [curvedInsert(-1, [[-9.4, y], [-8.65, y - 0.27], [8.65, y - 0.27], [9.4, y], [8.7, y + 0.22], [-8.7, y + 0.22]])];
    case 'round':
      return [w - 2, w - 5].flatMap((z) => bothSides((side) =>
        new THREE.TorusGeometry(0.94, 0.16, 5, 14).rotateY(Math.PI / 2).translate(roundedTailX(TAIL, y, z) - 0.34, y, side * z),
      ));
    case 'arrow':
      return bothSides((side) => bumperInsert(x - 0.08, -1,
        [[3.4, y], [7.6, y], [10.2, y + 1.05], [10.1, y + 0.57], [8, y - 0.2],
          [10, y - 1.22], [10, y - 1.63], [7.48, y - 0.41], [3.4, y - 0.37]]
          .map(([z, height]) => [z * side, height]),
      ));
    case 'blade':
      return bothSides((z) => new THREE.BoxGeometry(0.4, 0.23, 6.75).rotateX(z * -0.15).translate(roundedTailX(TAIL, y + 0.7, w - 3.5) - 0.22, y + 0.7, z * (w - 3.5)));
  }
}

/** Voiture posée au sol, centrée, avant vers +x, y vers le haut, longue d'environ 56. */
export function createCar(setup: CarSetup): THREE.Group {
  const s = SHAPES[setup.model];
  const m = createMaterials(setup.color);
  if (s.darkPaint) {
    m.paint.color.multiplyScalar(0.79);
    m.paint.roughness = 0.22;
    m.glass.color.setHex(0x04070c);
    m.glass.roughness = 0.045;
    m.glass.metalness = 0.48;
  }
  const body = bodySurface(s);
  const cabin = cabinSurface(s);
  const parts: Record<Exclude<keyof Materials, 'rubber' | 'rim' | 'gold'>, THREE.BufferGeometry[]> = {
    paint: [...shell(s, body), ...cabinShell(s, cabin)],
    accent: [],
    glass: [s.windshield, s.rearWindow, s.sideWindow].flatMap((q) => decal(cabin, q)),
    black: [...underbody(s, body), ...s.vents.flatMap((q, i) => decal(body, q, s.ventLift?.[i] ?? 0.07))],
    steel: s.exhausts.flatMap(([y, z]) => bothSides((side) => {
      const x = s.roundedEnds ? roundedTailX(TAIL, y, z) : TAIL;
      const radius = s.exhaustRadius ?? 0.8;
      return new THREE.CylinderGeometry(radius, radius, 1.6, s.openExhaustSides ?? 14, 1, !!s.openExhaustSides)
        .rotateZ(Math.PI / 2).translate(x - 0.4, y, side * z);
    })),
    lamp: s.headlights.flatMap((q) => decal(body, q, s.lightLift ?? 0.13)),
    tail: taillights(s),
  };

  // Bas de pare-chocs arrière, diffuseur et rétroviseurs.
  s.trim?.(s, body, cabin, parts);
  for (const z of [-6, -3, 0, 3, 6]) {
    const fin = s.loweredDiffuser
      ? box(3.2, 1.65, 0.4, TAIL + 2.05, 2.15, z, 0.22)
      : box(3, 1.6, 0.3, TAIL + 1, 2.2, z);
    parts.black.push(fin);
  }
  const mirrorX = s.sideWindow[1][0] - 2;
  const mirror = body(mirrorX, 1);
  parts.paint.push(...bothSides((z) => new THREE.SphereGeometry(1, 12, 8).scale(0.8, 0.65, 1.25).translate(mirrorX, mirror.y + 2, z * (mirror.z + 1.2))));
  parts.black.push(...bothSides((z) => box(0.5, 1.8, 0.4, mirrorX, mirror.y + 1, z * (mirror.z + 0.2))));

  if (s.roundLights) {
    const [x, z] = s.roundLights;
    const width = 0.91 * sample(s.width, x, s.sharp);
    const v = 2 - z / width;
    parts.black.push(...bothSides(side => headlamp(body, x, v, width, 2.43, 0.13, side)));
    parts.lamp.push(...bothSides(side => headlamp(body, x, v, width, 1.94, 0.2, side)));
  }

  addLivery(setup, s, body, cabin, parts);
  addKit(setup, s, parts);
  addWing(setup, s, parts);

  const car = new THREE.Group();
  for (const [name, list] of Object.entries(parts) as [keyof typeof parts, THREE.BufferGeometry[]][]) {
    if (list.length === 0) continue;
    const mesh = new THREE.Mesh(merge(list), m[name]);
    mesh.name = name;
    car.add(mesh);
  }

  const [front, rear] = s.axles;
  const radius = s.wheelRadius ?? WHEEL_RADIUS;
  const calipers: THREE.BufferGeometry[] = [];
  for (const [name, x, side, width] of [['wheel-fl', front, -1, 3.6], ['wheel-fr', front, 1, 3.6], ['wheel-rl', rear, -1, 4.4], ['wheel-rr', rear, 1, 4.4]] as const) {
    const w = wheel(setup.wheels, width, m, !!s.darkSportRims && setup.wheels === 'sport', radius);
    // La face de la jante est tournée vers l'extérieur.
    if (side < 0) for (const child of w.children) (child as THREE.Mesh).geometry.rotateY(Math.PI);
    w.name = name;
    w.position.set(x, radius, side * (sample(s.width, x, s.sharp) - width / 2 - 0.35));
    car.add(w);
    if (s.brakeCalipers) {
      calipers.push(box(1.05, 2.1, 0.6, x - 1.95, radius + 0.65, w.position.z + side * (width / 2 - 0.95), -0.22));
    }
  }
  if (calipers.length) car.add(new THREE.Mesh(merge(calipers), m.gold));
  car.traverse((o) => { o.castShadow = true; });
  return car;
}

type Parts = Record<'paint' | 'accent' | 'black', THREE.BufferGeometry[]>;

function headlamp(surface: Surface, x: number, v: number, width: number, radius: number, lift: number, side: 1 | -1): THREE.BufferGeometry {
  const segments = 32;
  const profile = [0, 0.45, 0.75, 1];
  const positions: number[] = [];
  const indices: number[] = [];
  for (const fraction of profile) {
    for (let i = 0; i < segments; i++) {
      const angle = 2 * Math.PI * i / segments;
      const u = x + Math.cos(angle) * radius * fraction * 0.93;
      const lateral = v + Math.sin(angle) * radius * fraction / width;
      const position = surface(u, lateral);
      const tangent = surface(u + 0.06, lateral).sub(surface(u - 0.06, lateral));
      const normal = tangent.cross(surface(u, lateral + 0.02).sub(surface(u, lateral - 0.02))).normalize();
      position.addScaledVector(normal, lift);
      positions.push(position.x, position.y, position.z * side);
    }
  }
  for (let layer = 0; layer < profile.length - 1; layer++) {
    for (let i = 0; i < segments; i++) {
      const a = layer * segments + i;
      const b = layer * segments + (i + 1) % segments;
      if (side > 0) indices.push(a, a + segments, b + segments, a, b + segments, b);
      else indices.push(a, b + segments, a + segments, a, b, b + segments);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Pièce de calandre définie par son contour (écart à l'axe, hauteur). */
function bumperInsert(x: number, facing: 1 | -1, contour: [number, number][]): THREE.BufferGeometry {
  const shape = new THREE.Shape(contour.map(([z, y]) => new THREE.Vector2(-facing * z, y)));
  return new THREE.ShapeGeometry(shape).rotateY(facing * Math.PI / 2).translate(x, 0, 0);
}

function addKurveTrim(_shape: Shape, body: Surface, cabin: Surface, parts: Parts): void {
  parts.black.push(
    curvedInsert(1, [[-8.05, 2.55], [8.05, 2.55], [8.1, 3.7], [6.9, 4.85], [4.1, 4.72], [3.3, 4.08], [-3.3, 4.08], [-4.1, 4.72], [-6.9, 4.85], [-8.1, 3.7]]),
    curvedInsert(-1, [[-9.15, 2.55], [9.15, 2.55], [9.45, 4.2], [8.15, 5.25], [2.4, 5.55], [-2.4, 5.55], [-8.15, 5.25], [-9.45, 4.2]]),
    box(3.2, 0.4, 18.5, NOSE - 0.55, 2.16, 0),
    ...decal(body, [[-9.5, 0.05], [11.4, 0.05], [11.35, 0.18], [-10.2, 0.17]], 0.085, 2),
    ...decal(cabin, [[-9.2, 1.02], [4.02, 1.02], [4.02, 2], [-9.2, 2]], 0.069, 3),
  );
  for (const x of [13.05, 14, 14.95, 15.9]) {
    parts.black.push(...decal(body, [[x, 1.07], [x + 0.38, 1.07], [x + 0.02, 1.255], [x - 0.32, 1.255]], 0.13, 2));
  }
}

function addApexTrim(_shape: Shape, body: Surface, cabin: Surface, parts: Parts): void {
  parts.black.push(
    curvedInsert(1, [[-7.9, 2.55], [-6.9, 4.55], [-3.8, 4.1], [0, 3.33], [3.8, 4.1], [6.9, 4.55], [7.9, 2.55]]),
    curvedInsert(-1, [[-10.35, 2.45], [10.35, 2.45], [10.25, 5.85], [7.8, 6.9], [5.1, 7.15], [4.1, 8.45], [-4.1, 8.45], [-5.1, 7.15], [-7.8, 6.9], [-10.25, 5.85]]),
    box(3.55, 0.42, 18.5, NOSE - 0.85, 2.18, 0),
    box(4.5, 0.45, 19.5, TAIL + 0.95, 1.98, 0, 0.09),
    ...decal(body, [[-9.9, 0.04], [11, 0.04], [10, 0.18], [-10.1, 0.16]], 0.075, 3),
    ...decal(cabin, [[-8.68, 1.01], [2.68, 1.01], [2.68, 2], [-8.68, 2]], 0.08, 4),
  );
  const lip = box(3.1, 0.48, 21, TAIL + 0.22, 9.65, 0, -0.12);
  parts.paint.push(lip);
}

function addToroTrim(_shape: Shape, body: Surface, cabin: Surface, parts: Parts): void {
  const intake: [number, number][] = [[0.9, 2.41], [7.25, 2.41], [7.55, 3.29], [6.82, 4.26], [3.35, 3.76]];
  parts.black.push(
    bumperInsert(NOSE + 0.045, 1, intake),
    bumperInsert(NOSE + 0.045, 1, intake.map(([z, y]) => [-z, y])),
    bumperInsert(TAIL - 0.06, -1, [[-10.45, 2.53], [10.45, 2.53], [10.45, 6.45], [7.85, 7.65], [4.3, 7.95], [-4.3, 7.95], [-7.85, 7.65], [-10.45, 6.45]]),
    box(3.2, 0.42, 17.7, NOSE - 0.85, 2.08, 0),
    ...decal(body, [[-9.25, 0.05], [11.45, 0.04], [9.4, 0.15], [-10, 0.23]], 0.1, 3),
    ...decal(cabin, [[-6.02, 1.01], [1.82, 1.01], [1.82, 2], [-6.02, 2]], 0.08, 4),
  );
  for (const x of [-21, -19.1, -17.2, -15.3]) {
    parts.black.push(...decal(cabin, [[x, 1.39], [x + 0.55, 1.42], [x + 0.61, 2], [x + 0.05, 2]], 0.14, 2));
  }
}

function curvedInsert(facing: 1 | -1, contour: [number, number][]): THREE.BufferGeometry {
  const x = facing === 1 ? NOSE : TAIL;
  const flat = bumperInsert(x, facing, contour).toNonIndexed();
  const vertices = flat.getAttribute('position');
  const positions: number[] = [];
  const divisions = 8;
  for (let triangle = 0; triangle < vertices.count; triangle += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(vertices, triangle);
    const b = new THREE.Vector3().fromBufferAttribute(vertices, triangle + 1).sub(a).divideScalar(divisions);
    const c = new THREE.Vector3().fromBufferAttribute(vertices, triangle + 2).sub(a).divideScalar(divisions);
    const add = (i: number, j: number) => {
      const { y, z } = a.clone().addScaledVector(b, i).addScaledVector(c, j);
      positions.push(roundedBodyX(x, y, z) + facing * 0.045, y, z);
    };
    for (let i = 0; i < divisions; i++) {
      for (let j = 0; i + j < divisions; j++) {
        add(i, j);
        add(i + 1, j);
        add(i, j + 1);
        if (i + j < divisions - 1) {
          add(i + 1, j);
          add(i + 1, j + 1);
          add(i, j + 1);
        }
      }
    }
  }
  const curved = new THREE.BufferGeometry();
  curved.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  curved.computeVertexNormals();
  return curved;
}

function addRossaTrim(s: Shape, body: Surface, cabin: Surface, parts: Parts): void {
  const frontVent: [number, number][] = [
    [-8.35, 2.6], [8.35, 2.6], [8.35, 3.65], [7.35, 4.7], [5.15, 4.78],
    [2.7, 4.13], [-2.7, 4.13], [-5.15, 4.78], [-7.35, 4.7], [-8.35, 3.65],
  ];
  parts.black.push(
    curvedInsert(1, frontVent),
    curvedInsert(1, [[-8.9, 2.29], [-7.65, 2.14], [7.65, 2.14], [8.9, 2.29], [7.5, 2.6], [-7.5, 2.6]]),
    curvedInsert(-1, [[-10.4, 3.8], [-9, 2.3], [9, 2.3], [10.4, 3.8], [10.2, 5.2], [6.8, 5.6], [3.5, 4.6], [-3.5, 4.6], [-6.8, 5.6], [-10.2, 5.2]]),
    box(3.2, 0.48, 17.1, TAIL + 2.25, 1.88, 0, 0.2),
    ...decal(cabin, [[-7.35, 1.03], [3.03, 1.03], [3.03, 2], [-7.35, 2]], 0.065, 4),
    ...decal(cabin, [[-5.8, 0.92], [3.75, 0.92], [3.8, 1.04], [-5.9, 1.04]], 0.095, 3),
    ...decal(body, [[-9, 0.09], [10.9, 0.09], [10.8, 0.16], [-9.1, 0.16]], 0.05, 2),
    ...decal(body, [[-6.7, 0.61], [-4.3, 0.64], [-4, 0.68], [-6.2, 0.66]], 0.09, 2),
  );
  // Becquet moulé dans la poupe : plus haut et plus reculé aux extrémités.
  const lip = box(3.25, 0.5, 21, TAIL + 0.27, 9.45, 0, 0.13);
  const lipVertices = lip.getAttribute('position');
  for (let i = 0; i < lipVertices.count; i++) {
    const wingtip = (lipVertices.getZ(i) / 10.1) ** 2;
    lipVertices.setX(i, lipVertices.getX(i) - 0.28 * wingtip);
    lipVertices.setY(i, lipVertices.getY(i) + 0.59 * wingtip);
  }
  lip.computeVertexNormals();
  parts.paint.push(lip);
  for (const x of [-19.2, -17.35, -15.5, -13.65]) {
    parts.black.push(...decal(cabin, [[x, 1.47], [x + 0.42, 1.47], [x + 0.42, 2], [x, 2]], 0.13, 3));
  }
  const width = sample(s.width, TAIL, s.sharp);
  const height = sample(s.shoulder, TAIL, s.sharp) - 1.6;
  for (const inset of [2, 5]) {
    parts.black.push(...bothSides(side =>
      new THREE.CylinderGeometry(1.2, 1.2, 0.25, 16).rotateZ(Math.PI / 2).translate(roundedTailX(TAIL, height, width - inset) - 0.18, height, side * (width - inset)),
    ));
  }
}

function addLivery(setup: CarSetup, s: Shape, body: Surface, cabin: Surface, parts: Parts): void {
  const top = (from: number, to: number, a: number, b: number): Quad => [[from, a], [to, a], [to, b], [from, b]];
  const roofFrom = s.rearWindow[1][0] + 0.4;
  const roofTo = s.windshield[0][0] - 0.4;
  const hoodFrom = s.roof.at(-1)![0] - 1;
  if (setup.livery === 'stripes') {
    parts.accent.push(
      ...decal(body, top(hoodFrom, 27.6, 1.66, 1.88), 0.1),
      ...decal(cabin, top(roofFrom, roofTo, 1.66, 1.88), 0.1),
      ...decal(body, top(-27.6, s.roof[0]![0], 1.66, 1.88), 0.12),
    );
  }
  if (setup.livery === 'bicolor') {
    const [front, rear] = s.axles;
    parts.accent.push(
      ...decal(cabin, top(roofFrom, roofTo, 1.05, 2), 0.1),
      ...decal(body, [[rear + 5.4, 0.02], [front - 5.4, 0.02], [front - 5.4, 0.34], [rear + 5.4, 0.42]], 0.06),
      ...decal(body, top(hoodFrom, 26, 1.5, 2), 0.06),
    );
  }
  if (setup.livery === 'racing') {
    for (const x of [-1.5, 6.5]) parts.accent.push(...decal(body, [[x - 1, 0.05], [x + 1.4, 0.05], [x + 4.4, 0.95], [x + 2, 0.95]], 0.09));
    parts.accent.push(
      ...decal(body, top(hoodFrom, 27.4, 1.86, 2), 0.1),
      ...decal(body, [[14, 1.12], [18, 1.12], [16, 1.4], [12, 1.4]], 0.11),
      ...decal(cabin, top(roofFrom, roofTo, 1.7, 2), 0.1),
      ...decal(body, top(-27, -24.8, 1.1, 2), 0.12),
    );
  }
}

function addKit(setup: CarSetup, s: Shape, parts: Parts): void {
  if (setup.kit === 'none') return;
  const race = setup.kit === 'race';
  const mid = (s.axles[0] + s.axles[1]) / 2;
  const reach = race ? 2.6 : 1.4;
  // Lame avant, arrondie comme le pare-chocs, et bas de caisse.
  const splitter = new THREE.CylinderGeometry(1, 1, 0.5, 32, 1, false, 0, Math.PI).scale(6 + reach, 1, 11.5 + reach / 2);
  parts.black.push(splitter.translate(NOSE - 6, 1.5, 0));
  const skirt = sample(s.width, mid, s.sharp);
  parts.black.push(...bothSides((z) => box(s.axles[0] - s.axles[1] - 11.5, 0.6, 2, mid, 1.6, z * (skirt + 0.2))));
  if (!race) return;
  // Kit course : ailettes avant et prise d'air de toit.
  parts.black.push(...bothSides((z) => box(3.6, 0.3, 2, 23.6, 4.6, z * (sample(s.width, 23.6, s.sharp) + 0.2), 0.25)));
  const roof = sample(s.roof, -2, s.sharp);
  parts.paint.push(new THREE.CylinderGeometry(1.3, 2, 6, 16, 1).rotateZ(Math.PI / 2).scale(1, 0.75, 1.3).translate(-4, roof - 0.2, 0));
  parts.black.push(new THREE.CylinderGeometry(1.5, 1.5, 0.3, 16).rotateZ(Math.PI / 2).scale(1, 0.75, 1.3).translate(-0.95, roof - 0.2, 0));
}

function addWing(setup: CarSetup, s: Shape, parts: Parts): void {
  const [x, y] = s.wing;
  if (setup.spoiler === 'small') parts.paint.push(box(3.4, 0.6, 21, x - 1.2, y + 0.9, 0, -0.22), ...bothSides((z) => box(2, 1.4, 0.8, x - 0.6, y + 0.1, z * 7)));
  if (setup.spoiler === 'large') {
    const rise = s.wingRise ?? 5;
    const top = y + rise;
    parts.black.push(box(5, 0.5, 26, x - 1.4, top, 0, -0.14),
      ...bothSides((z) => box(1.6, rise, 0.5, x - 0.6, y + rise / 2 - 0.1, z * 6, s.wingRise ? -0.24 : 0)));
    parts.paint.push(...bothSides((z) => box(6, 2.4, 0.4, x - 1.4, top - 0.2, z * 13)));
  }
}
