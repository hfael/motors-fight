import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Courbe donnée par des points [x, valeur], dans l'ordre croissant ou décroissant. */
export type Curve = [number, number][];
export type Pt = [number, number];

export const NOSE = 28;
export const TAIL = -28;

/** Ligne de carrosserie qui court de l'arrière à l'avant : hauteur et écart à l'axe. */
export interface Rail {
  y: Curve;
  z: Curve;
  /** 0 : la tôle passe en douceur sur cette ligne. 1 : arête vive. */
  crease?: number;
}

/** Creux dans la tôle : contour, profondeur, et largeur du bord adouci. */
export interface Dent {
  outline: Pt[];
  depth: number;
  soft: number;
}

/** Face avant ou arrière, dessinée en [écart à l'axe, hauteur]. */
export interface Face {
  bottom: number;
  /** Avancée de la face selon la hauteur, vers l'extérieur. */
  profile: Curve;
  dents: Dent[];
  paint: (pen: Pen) => void;
}

/**
 * Plan d'une voiture. Les lignes vont du bas de caisse (0) à l'axe du toit (dernière).
 * La peinture est dessinée en [x, ligne] : 3,5 est à mi-chemin entre les lignes 3 et 4.
 */
export interface Blueprint {
  axles: [front: number, rear: number];
  arch: number;
  rails: Rail[];
  /** Recul des côtés par rapport à l'axe, vu de dessus. */
  bow: { front: number; rear: number };
  dents: Dent[];
  paint: (pen: Pen) => void;
  front: Face;
  rear: Face;
  details: Details;
  /** Peinture mate, sans vernis. */
  matte?: boolean;
}

/** Pièces rapportées, dans le repère [écart à l'axe, hauteur] de la face arrière. */
export interface Details {
  exhausts: { at: Pt; radius: number; sides: number }[];
  /** Feux arrière en relief : anneau rond, ou trait lumineux. */
  rings: { at: Pt; radius: number }[];
  blades: Pt[][];
  /** Lames du diffuseur, à gauche et à droite de l'axe. */
  fins: number[];
  finSize: [length: number, height: number];
  mirror: [x: number, y: number, z: number];
  caliper: number;
  /** Partie du toit que les bandes de la décoration peuvent couvrir. */
  roof: [from: number, to: number];
}

/** Interpolation lisse qui ne dépasse jamais les points donnés (Fritsch-Carlson). */
export function sample(curve: Curve, x: number): number {
  const c = curve[0][0] < curve[curve.length - 1][0] ? curve : [...curve].reverse();
  const n = c.length;
  if (x <= c[0][0]) return c[0][1];
  if (x >= c[n - 1][0]) return c[n - 1][1];
  let i = 0;
  while (c[i + 1][0] < x) i++;
  const slope = (k: number) => (c[k + 1][1] - c[k][1]) / (c[k + 1][0] - c[k][0]);
  const tangent = (k: number) => {
    if (k === 0) return slope(0);
    if (k === n - 1) return slope(n - 2);
    const [a, b] = [slope(k - 1), slope(k)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = c[i + 1][0] - c[i][0];
  const t = (x - c[i][0]) / h;
  const [t2, t3] = [t * t, t * t * t];
  return (2 * t3 - 3 * t2 + 1) * c[i][1] + (t3 - 2 * t2 + t) * h * tangent(i) + (3 * t2 - 2 * t3) * c[i + 1][1] + (t3 - t2) * h * tangent(i + 1);
}

/** Matières dessinées dans la peinture. */
export type Finish = 'paint' | 'accent' | 'gloss' | 'matte' | 'glass' | 'grille' | 'gap' | 'chrome' | 'lens' | 'lamp' | 'red' | 'tail' | 'smoke';

interface Look {
  color: string;
  clearcoat: number;
  roughness: number;
  metalness: number;
  glow?: string;
}

const LOOKS: Record<Exclude<Finish, 'paint' | 'accent'>, Look> = {
  gloss: { color: '#0b0c0e', clearcoat: 1, roughness: 0.35, metalness: 0.1 },
  matte: { color: '#141518', clearcoat: 0, roughness: 0.75, metalness: 0.1 },
  glass: { color: '#06080a', clearcoat: 1, roughness: 0.06, metalness: 0.55 },
  grille: { color: '#050506', clearcoat: 0, roughness: 0.9, metalness: 0 },
  gap: { color: '#0a0a0b', clearcoat: 0, roughness: 0.9, metalness: 0 },
  chrome: { color: '#c9ced4', clearcoat: 0.5, roughness: 0.2, metalness: 0.95 },
  lens: { color: '#2a2e33', clearcoat: 1, roughness: 0.12, metalness: 0.7 },
  smoke: { color: '#3c4147', clearcoat: 1, roughness: 0.18, metalness: 0.5 },
  lamp: { color: '#ffffff', clearcoat: 1, roughness: 0.2, metalness: 0, glow: '#eef5ff' },
  red: { color: '#4a0508', clearcoat: 1, roughness: 0.15, metalness: 0.2 },
  tail: { color: '#ff2a22', clearcoat: 1, roughness: 0.2, metalness: 0, glow: '#ff1a12' },
};

/** Dessine en même temps la couleur, la matière et la lumière, dans le repère de la carrosserie. */
export class Pen {
  private readonly layers: CanvasRenderingContext2D[];
  readonly looks: Record<Finish, Look>;

  constructor(private readonly size: Pt, private readonly from: Pt, private readonly to: Pt, paint: string, accent: string, private readonly scale = 1) {
    this.looks = {
      ...LOOKS,
      paint: { color: paint, clearcoat: 1, roughness: 0.5, metalness: 0.15 },
      accent: { color: accent, clearcoat: 1, roughness: 0.45, metalness: 0.1 },
    };
    this.layers = [1, 0.5, 0.5].map((k) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [size[0] * k, size[1] * k];
      const c = canvas.getContext('2d')!;
      c.scale(k, k);
      c.lineJoin = c.lineCap = 'round';
      return c;
    });
    this.each('paint', (c) => c.fillRect(0, 0, ...size));
  }

  private at([a, b]: Pt): Pt {
    return [((a - this.from[0]) / (this.to[0] - this.from[0])) * this.size[0], (1 - (b - this.from[1]) / (this.to[1] - this.from[1])) * this.size[1]];
  }

  private each(finish: Finish, draw: (c: CanvasRenderingContext2D) => void): void {
    const { color, clearcoat, roughness, metalness, glow = '#000000' } = this.looks[finish];
    const matter = `rgb(${[clearcoat, roughness, metalness].map((v) => Math.round(v * 255)).join()})`;
    this.layers.forEach((c, i) => {
      c.fillStyle = c.strokeStyle = [color, matter, glow][i];
      draw(c);
    });
  }

  /** Contour arrondi : `round` va de 0 (angles vifs) à 1. */
  private trace(c: CanvasRenderingContext2D, points: Pt[], round: number, closed: boolean): void {
    const p = points.map((q) => this.at(q));
    c.beginPath();
    const n = p.length;
    for (let i = 0; i < n; i++) {
      const [a, b, d] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n]];
      if (!closed && (i === 0 || i === n - 1)) c.lineTo(...b);
      else {
        const near = (q: Pt): Pt => [b[0] + ((q[0] - b[0]) * round) / 2, b[1] + ((q[1] - b[1]) * round) / 2];
        c.lineTo(...near(a));
        c.quadraticCurveTo(...b, ...near(d));
      }
    }
    if (closed) c.closePath();
  }

  fill(finish: Finish, points: Pt[], round = 0.25): void {
    this.each(finish, (c) => {
      this.trace(c, points, round, true);
      c.fill();
    });
  }

  /** Trait de largeur donnée en pixels de la peinture. */
  line(finish: Finish, points: Pt[], width: number, round = 0.35, closed = false): void {
    this.each(finish, (c) => {
      c.lineWidth = width * this.scale;
      this.trace(c, points, round, closed);
      c.stroke();
    });
  }

  /** Disque qui reste rond sur la carrosserie : rx et ry sont dans le repère de la carrosserie. */
  disc(finish: Finish, center: Pt, rx: number, ry: number): void {
    const [x, y] = this.at(center);
    const [x1, y1] = this.at([center[0] + rx, center[1] + ry]);
    this.each(finish, (c) => {
      c.beginPath();
      c.ellipse(x, y, Math.abs(x1 - x), Math.abs(y1 - y), 0, 0, Math.PI * 2);
      c.fill();
    });
  }

  /** Remplit un contour avec un nid d'abeille ou des lames. */
  mesh(points: Pt[], kind: 'honeycomb' | 'slats', cell: number, round = 0.25): void {
    this.fill('grille', points, round);
    cell *= this.scale;
    const box = points.map((q) => this.at(q));
    const [x0, x1] = [Math.min(...box.map((q) => q[0])), Math.max(...box.map((q) => q[0]))];
    const [y0, y1] = [Math.min(...box.map((q) => q[1])), Math.max(...box.map((q) => q[1]))];
    this.each('matte', (c) => {
      c.save();
      this.trace(c, points, round, true);
      c.clip();
      c.lineWidth = Math.max(1.2, cell * 0.16);
      if (kind === 'slats') for (let y = y0; y < y1; y += cell) c.fillRect(x0, y, x1 - x0, cell * 0.35);
      else {
        for (let row = 0; row * cell * 0.75 < y1 - y0 + cell; row++) {
          for (let x = x0 + (row % 2) * cell * 0.5; x < x1 + cell; x += cell) {
            c.beginPath();
            for (let i = 0; i <= 6; i++) c.lineTo(x + Math.sin((i * Math.PI) / 3) * cell * 0.52, y0 + row * cell * 0.75 + Math.cos((i * Math.PI) / 3) * cell * 0.52);
            c.stroke();
          }
        }
      }
      c.restore();
    });
  }

  /** Retire le vernis de tout ce qui n'est pas la peinture. */
  dull(): void {
    for (const name of Object.keys(LOOKS) as (keyof typeof LOOKS)[]) this.looks[name] = { ...this.looks[name], clearcoat: 0 };
  }

  /** Aspect de la peinture, à choisir avant de dessiner. */
  setPaint(look: Omit<Look, 'color' | 'glow'>): void {
    this.looks.paint = { ...this.looks.paint, ...look };
    this.each('paint', (c) => c.fillRect(0, 0, ...this.size));
  }

  material(): THREE.MeshPhysicalMaterial {
    const [map, matter, glow] = this.layers.map((c, i) => {
      const texture = new THREE.CanvasTexture(c.canvas);
      if (i !== 1) texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      return texture;
    });
    return new THREE.MeshPhysicalMaterial({
      map, metalness: 1, roughness: 1, metalnessMap: matter, roughnessMap: matter,
      clearcoat: 1, clearcoatMap: matter, clearcoatRoughness: 0.04,
      // Une laque brillante sur une base mate : la couleur reste franche en plein soleil.
      specularIntensity: 0.35,
      emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 1.1,
    });
  }
}

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** Profondeur du creux en un point : 0 dehors, maximale à plus de `soft` du bord. */
function depthAt(dents: Dent[], a: number, b: number, stretch: number): number {
  let total = 0;
  for (const { outline, depth, soft } of dents) {
    let inside = false;
    let distance = Infinity;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const [[x0, y0], [x1, y1]] = [outline[j], outline[i]];
      if (y0 > b !== y1 > b && a < ((x0 - x1) * (b - y1)) / (y0 - y1) + x1) inside = !inside;
      const [dx, dy] = [x1 - x0, (y1 - y0) * stretch];
      const t = Math.min(1, Math.max(0, ((a - x0) * dx + (b - y0) * stretch * dy) / (dx * dx + dy * dy || 1)));
      distance = Math.min(distance, Math.hypot(a - x0 - t * dx, (b - y0) * stretch - t * dy));
    }
    if (inside) total = Math.max(total, depth * smooth(distance / soft));
  }
  return total;
}

/** Carrosserie calculée à partir du plan : position de chaque point, puis géométries. */
export class CarBody {
  private readonly last: number;

  constructor(readonly plan: Blueprint) {
    this.last = plan.rails.length - 1;
    this.extents = { 1: this.extent(1), [-1]: this.extent(-1) } as Record<1 | -1, Pt>;
  }

  /** Recule les côtés de la proue et de la poupe. */
  private bend(x: number, z: number): number {
    const { front, rear } = this.plan.bow;
    const side = (z / 11) ** 2;
    if (x > 6) return x - front * side * ((x - 6) / 22) ** 2;
    if (x < -14) return x + rear * side * ((-14 - x) / 14) ** 2;
    return x;
  }

  private unbend(x: number, z: number): number {
    let [low, high] = [TAIL, NOSE];
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (this.bend(middle, z) < x) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  }

  /** Hauteur du bord des passages de roues, ou -Infinity en dehors. */
  private archAt(x: number): number {
    const { axles, arch } = this.plan;
    return Math.max(...axles.map((axle) => (Math.abs(x - axle) < arch ? WHEEL + Math.sqrt(arch ** 2 - (x - axle) ** 2) : -Infinity)));
  }

  /** Points de la coupe à cette abscisse, un par ligne. */
  private section(x: number): Pt[] {
    const points = this.plan.rails.map(({ y, z }): Pt => [sample(z, x), sample(y, x)]);
    const edge = this.archAt(this.bend(x, points[0][0]));
    points[0][1] = Math.max(points[0][1], edge);
    for (let k = 1; k <= 3; k++) points[k][1] = Math.max(points[k][1], points[k - 1][1] + 0.3);
    return points;
  }

  /** Point de la carrosserie côté droit. r va de 0 (bas de caisse) à la dernière ligne (axe). */
  at(x: number, r: number): THREE.Vector3 {
    return this.on(this.section(x), x, r);
  }

  private on(p: Pt[], x: number, r: number): THREE.Vector3 {
    const i = Math.min(this.last - 1, Math.floor(r));
    const t = r - i;
    const point = (k: number): Pt => (k > this.last ? [-p[2 * this.last - k][0], p[2 * this.last - k][1]] : p[Math.max(0, k)]);
    const [b, c] = [point(i), point(i + 1)];
    const chord: Pt = [c[0] - b[0], c[1] - b[1]];
    const size = Math.hypot(...chord);
    // Tangente en chaque bout : celle des voisins, ou celle du segment sur une arête vive.
    const tangent = (before: Pt, after: Pt, crease: number): Pt => {
      const [u, v] = [after[0] - before[0], after[1] - before[1]];
      const k = size / (Math.hypot(u, v) || 1);
      return [u * k * (1 - crease) + chord[0] * crease, v * k * (1 - crease) + chord[1] * crease];
    };
    const crease = (k: number) => this.plan.rails[k].crease ?? 0;
    const m0 = i === 0 ? chord : tangent(point(i - 1), c, crease(i));
    const m1 = tangent(b, point(i + 2), crease(i + 1));
    const [t2, t3] = [t * t, t * t * t];
    const [z, y] = [0, 1].map((k) => (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m0[k] + (3 * t2 - 2 * t3) * c[k] + (t3 - t2) * m1[k]);
    return new THREE.Vector3(this.bend(x, z), y, z);
  }

  /** Point du flanc droit à cette abscisse et à cette hauteur réelles. */
  onSide(x: number, y: number): THREE.Vector3 {
    const s = this.unbend(x, 9.5);
    const p = this.section(s);
    let [low, high] = [0, 3.8];
    for (let i = 0; i < 18; i++) {
      const middle = (low + high) / 2;
      if (this.on(p, s, middle).y < y) low = middle;
      else high = middle;
    }
    return this.on(p, s, (low + high) / 2);
  }

  /** Point posé à une petite distance au-dessus de la tôle. */
  above(x: number, r: number, lift: number): THREE.Vector3 {
    const e = 0.05;
    const dx = this.at(x + e, r).sub(this.at(x - e, r));
    const dr = this.at(x, Math.min(this.last, r + e)).sub(this.at(x, Math.max(0, r - e)));
    return this.at(x, r).addScaledVector(dx.cross(dr).normalize(), lift);
  }

  skin(detail = 1): THREE.BufferGeometry {
    const { axles, arch, dents } = this.plan;
    const xs: number[] = [];
    const step = 0.72 / detail;
    for (let x = TAIL; x <= NOSE + 1e-6; x += (NOSE - TAIL) / Math.round((NOSE - TAIL) / step)) xs.push(x);
    // Points serrés sur le bord des passages de roues.
    for (const axle of axles) {
      const z = sample(this.plan.rails[0].z, axle);
      for (let i = 0; i <= 22; i++) xs.push(this.unbend(axle + Math.cos((i / 22) * Math.PI) * arch, z));
    }
    xs.sort((a, b) => a - b);
    const columns = xs.filter((x, i) => i === 0 || x - xs[i - 1] > 0.02);
    const rows = Math.round(this.last * 7 * detail);
    return this.surface(columns.length, rows + 1, (i, j) => {
      const x = columns[i];
      const r = (j / rows) * this.last;
      const p = this.on(this.section(x), x, r);
      const depth = depthAt(dents, x, r, 3);
      if (depth > 0) {
        const top = smooth((r - 3.6) / 1);
        p.z -= depth * (1 - top);
        p.y -= depth * top;
      }
      return [p, (x - TAIL) / (NOSE - TAIL), r / this.last];
    }, false);
  }

  /** Point d'une face, à cet écart de l'axe et à cette hauteur. */
  facePoint(facing: 1 | -1, z: number, y: number, dents = true): THREE.Vector3 {
    const face = facing === 1 ? this.plan.front : this.plan.rear;
    const side = Math.abs(z);
    // La face rejoint la tôle des côtés, sans jour entre les deux.
    const join = 1 - Math.min(1, side / this.halfWidth(facing)) ** 10;
    const out = sample(face.profile, y) * join - (dents ? depthAt(face.dents, side, y, 1) : 0);
    return new THREE.Vector3(this.bend(facing * NOSE, side) + facing * out, y, z);
  }

  /** Face avant (1) ou arrière (-1), entre le bord de la carrosserie et le sol. */
  face(facing: 1 | -1, detail = 1): THREE.BufferGeometry {
    const face = facing === 1 ? this.plan.front : this.plan.rear;
    const x = facing * NOSE;
    const p = this.section(x);
    const edge = Array.from({ length: 121 }, (_, i) => this.on(p, x, (i / 120) * this.last));
    const half = this.halfWidth(facing);
    const top = (z: number) => {
      let best = face.bottom;
      for (let i = 1; i < edge.length; i++) {
        const [a, b] = [edge[i - 1], edge[i]];
        if ((a.z - z) * (b.z - z) <= 0 && a.z !== b.z) best = Math.max(best, a.y + ((z - a.z) / (b.z - a.z)) * (b.y - a.y));
      }
      return best;
    };
    const [columns, rows] = [Math.round(40 * detail), Math.round(30 * detail)];
    return this.surface(columns + 1, rows + 1, (i, j) => {
      const z = half * (1 - (1 - i / columns) ** 1.4) * 0.9995;
      const y = face.bottom + (top(z) - face.bottom) * (j / rows);
      return [this.facePoint(facing, z, y), z / half, (y - face.bottom) / (this.faceTop(facing) - face.bottom)];
    }, facing === 1);
  }

  /** Demi-largeur et hauteur de chaque face. */
  private readonly extents: Record<1 | -1, Pt>;

  private extent(facing: 1 | -1): Pt {
    const p = this.section(facing * NOSE);
    const edge = Array.from({ length: 121 }, (_, i) => this.on(p, facing * NOSE, (i / 120) * this.last));
    return [Math.max(...edge.map((q) => q.z)), Math.max(...edge.map((q) => q.y))];
  }

  halfWidth(facing: 1 | -1): number {
    return this.extents[facing][0];
  }

  faceTop(facing: 1 | -1): number {
    return this.extents[facing][1];
  }

  /** Retour de tôle sous la caisse et intérieur des passages de roues. */
  under(): THREE.BufferGeometry {
    const steps = 150;
    return this.surface(steps + 1, 2, (i, j) => {
      const p = this.at(TAIL + ((NOSE - TAIL) * i) / steps, 0);
      // Vers l'intérieur, le fond descend pour rester sous le capot.
      return [new THREE.Vector3(p.x, j ? p.y : p.y * 0.65, j ? p.z : 1), 0, 0];
    }, false);
  }

  /** Grille de points côté droit, recopiée en miroir côté gauche. */
  private surface(columns: number, rows: number, at: (i: number, j: number) => [THREE.Vector3, number, number], flip: boolean): THREE.BufferGeometry {
    const halves = [1, -1].map((side) => {
      const position: number[] = [];
      const uv: number[] = [];
      const index: number[] = [];
      for (let i = 0; i < columns; i++) {
        for (let j = 0; j < rows; j++) {
          const [p, u, v] = at(i, j);
          position.push(p.x, p.y, p.z * side);
          uv.push(u, v);
          if (i === 0 || j === 0) continue;
          const [d, c, b, a] = [i * rows + j, i * rows + j - 1, (i - 1) * rows + j, (i - 1) * rows + j - 1];
          if ((side === 1) !== flip) index.push(a, c, b, b, c, d);
          else index.push(a, b, c, b, d, c);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(index);
      g.computeVertexNormals();
      // Les deux moitiés se rejoignent dans l'axe : la tôle y est de niveau, sans arête.
      const normal = g.getAttribute('normal');
      for (let k = 0; k < normal.count; k++) {
        if (Math.abs(position[k * 3 + 2]) > 1e-4) continue;
        const n = new THREE.Vector3(normal.getX(k), normal.getY(k), 0).normalize();
        normal.setXYZ(k, n.x, n.y, 0);
      }
      return g;
    });
    return mergeGeometries(halves);
  }
}

/** Rayon des roues. */
export const WHEEL = 4.25;
