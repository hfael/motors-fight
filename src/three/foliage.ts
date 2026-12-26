import * as THREE from 'three';
import { seededRandom } from '../core/scenery';
import { merge, part } from './parts';
import { paint } from './textures';

/** Un arbre : le bois, en une pièce colorée, et le feuillage, fait d'images découpées. */
export interface Plant {
  solid: THREE.BufferGeometry | null;
  leaves: THREE.BufferGeometry;
  picture: () => THREE.Texture;
}

const TAU = Math.PI * 2;

// Images découpées.

/** Bouquet de feuilles rondes, plus clairsemé vers le bord. */
const leafy = () => paint(256, 256, (c, w) => {
  const random = seededRandom(11);
  for (let i = 0; i < 520; i++) {
    const r = Math.sqrt(random()) * w * 0.45;
    const a = random() * TAU;
    // Les feuilles du dessous d'abord, plus sombres.
    const light = 22 + (i / 520) * 22 + random() * 8;
    c.fillStyle = `hsl(${82 + random() * 26}, ${36 + random() * 14}%, ${light}%)`;
    c.beginPath();
    c.ellipse(w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r, 5 + random() * 5, 3 + random() * 2.5, random() * TAU, 0, TAU);
    c.fill();
  }
});

/** Touffes d'aiguilles de pin parasol. */
const needles = () => paint(256, 256, (c, w) => {
  const random = seededRandom(23);
  c.lineWidth = 1.8;
  for (let i = 0; i < 95; i++) {
    const r = Math.sqrt(random()) * w * 0.38;
    const a = random() * TAU;
    const [x, y] = [w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r];
    const light = 18 + (i / 95) * 20;
    for (let k = 0; k < 26; k++) {
      const t = random() * TAU;
      const size = 11 + random() * 13;
      c.strokeStyle = `hsl(${88 + random() * 22}, ${32 + random() * 14}%, ${light + random() * 9}%)`;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(t) * size, y + Math.sin(t) * size);
      c.stroke();
    }
  }
});

/** Branche garnie des deux côtés, de la tige (à gauche) à la pointe (à droite). */
function branch(hue: number, count: number, width: number, reach: (t: number) => number, sweep: number): THREE.Texture {
  return paint(256, 128, (c, w, h) => {
    const random = seededRandom(hue);
    c.strokeStyle = '#5b4a34';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, h / 2);
    c.lineTo(w * 0.94, h / 2);
    c.stroke();
    c.lineWidth = width;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const side = i % 2 ? 1 : -1;
      const size = reach(t) * h * 0.48 * (0.8 + 0.2 * random());
      c.strokeStyle = `hsl(${hue + random() * 18}, ${30 + random() * 14}%, ${20 + random() * 18}%)`;
      c.beginPath();
      c.moveTo(t * w * 0.94, h / 2);
      c.lineTo(Math.min(w - 2, t * w * 0.94 + size * sweep), h / 2 + side * size);
      c.stroke();
    }
  });
}
const firBranch = () => branch(105, 210, 3.2, (t) => 1 - t * 0.8, 0.55);
const palmLeaf = () => branch(82, 110, 3.6, (t) => Math.sin(Math.PI * (0.12 + t * 0.8)), 0.8);

// Assemblage.

/** Rassemble des images posées dans l'espace. Chacune est visible des deux côtés, avec le même éclairage. */
export class Cards {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly color: number[] = [];

  /** Quatre coins dans l'ordre (0,0) (1,0) (1,1) (0,1) de l'image, et ce qu'on en prend en largeur. */
  add(corners: THREE.Vector3[], normals: THREE.Vector3[], shades: number[], from = 0, to = 1): void {
    const uv = [[from, 0], [to, 0], [to, 1], [from, 1]];
    for (const i of [0, 1, 2, 0, 2, 3, 2, 1, 0, 3, 2, 0]) {
      this.position.push(...corners[i].toArray());
      this.normal.push(...normals[i].toArray());
      this.uv.push(...uv[i]);
      this.color.push(shades[i], shades[i], shades[i]);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [name, data, size] of [['position', this.position, 3], ['normal', this.normal, 3], ['uv', this.uv, 2], ['color', this.color, 3]] as const) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    }
    return g;
  }
}

/** Masse de feuillage : centre, rayon, et hauteur par rapport à la largeur. */
type Lobe = [x: number, y: number, z: number, radius: number, flat: number];

/** Couronne faite de bouquets répartis sur des masses arrondies, plus sombre en dessous. */
function crown(lobes: Lobe[], cards: number, size: number, tilt: number): THREE.BufferGeometry {
  const random = seededRandom(lobes.length * 97 + cards);
  const out = new Cards();
  const heights = lobes.flatMap(([, y, , r, flat]) => [y - r * flat, y + r * flat]);
  const [bottom, top] = [Math.min(...heights), Math.max(...heights)];
  const middle = new THREE.Vector3(...[0, 1, 2].map((k) => lobes.reduce((sum, lobe) => sum + lobe[k], 0) / lobes.length));
  for (const [x, y, z, r, flat] of lobes) {
    for (let i = 0; i < cards; i++) {
      const a = (i / cards) * TAU + random();
      const up = -0.5 + 1.4 * random();
      const ring = Math.sqrt(Math.max(0, 1 - up * up)) * 0.7;
      const center = new THREE.Vector3(x + Math.cos(a) * ring * r, y + up * 0.6 * r * flat, z + Math.sin(a) * ring * r);
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5) * tilt, random() * TAU, (random() - 0.5) * tilt));
      const half = r * size * (0.85 + 0.3 * random());
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => new THREE.Vector3(u * half, v * half * Math.max(flat, 0.55), 0).applyQuaternion(turn).add(center));
      // Éclairé comme une masse ronde : la lumière vient de l'extérieur de la couronne.
      const normals = corners.map((p) => p.clone().sub(middle).setY((p.y - middle.y) * 1.2 + r * 0.5).normalize());
      out.add(corners, normals, corners.map((p) => 0.62 + 0.6 * THREE.MathUtils.clamp((p.y - bottom) / (top - bottom), 0, 1)));
    }
  }
  return out.build();
}

/** Tronc ou branche entre deux points. */
function limb(color: number, from: [number, number, number], to: [number, number, number], r0: number, r1: number): THREE.BufferGeometry {
  const a = new THREE.Vector3(...from);
  const axis = new THREE.Vector3(...to).sub(a);
  const g = new THREE.CylinderGeometry(r1, r0, axis.length(), 7, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize()));
  const center = a.addScaledVector(axis, 0.5);
  return part(g, color, center.x, center.y, center.z);
}

function parasolPine(): Plant {
  const bark = 0x7a5a42;
  return {
    solid: merge([
      limb(bark, [0, 0, 0], [3, 34, 1], 4.6, 3.4),
      limb(bark, [3, 34, 1], [1, 62, -1], 3.4, 2.6),
      limb(bark, [1, 60, -1], [20, 82, 8], 2, 1),
      limb(bark, [1, 60, -1], [-19, 80, 7], 2, 1),
      limb(bark, [2, 50, 0], [6, 82, -20], 2, 1),
      limb(bark, [1, 62, -1], [-4, 86, -4], 2.2, 1),
    ]),
    leaves: crown([[0, 90, 0, 28, 0.42], [21, 84, 9, 21, 0.42], [-20, 83, 8, 21, 0.42], [6, 84, -21, 21, 0.42]], 13, 0.72, 1.9),
    picture: needles,
  };
}

function oak(): Plant {
  const bark = 0x5f4a39;
  return {
    solid: merge([
      limb(bark, [0, 0, 0], [1, 30, 0], 5.4, 3.8),
      limb(bark, [1, 28, 0], [17, 55, 6], 2.8, 1.2),
      limb(bark, [1, 28, 0], [-16, 54, 7], 2.8, 1.2),
      limb(bark, [1, 30, 0], [0, 66, -9], 3.2, 1.2),
    ]),
    leaves: crown([[0, 82, 0, 23, 0.9], [18, 62, 9, 22, 0.85], [-18, 61, 9, 22, 0.85], [1, 60, -19, 23, 0.85], [2, 50, 18, 17, 0.8]], 13, 0.72, 2.4),
    picture: leafy,
  };
}

function bush(): Plant {
  return { solid: null, leaves: crown([[0, 7, 0, 13, 0.7], [9, 5, 5, 9, 0.7], [-9, 5, -5, 9, 0.7]], 6, 0.8, 1.6), picture: leafy };
}

function fir(): Plant {
  const out = new Cards();
  const tiers = 11;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const y = 15 + t * 80;
    const reach = 31 * (1 - t) ** 0.85 + 4;
    const count = Math.max(5, Math.round(9 - t * 4));
    for (let k = 0; k < count; k++) {
      const a = ((k + (i % 2) / 2) / count) * TAU + i * 0.3;
      const along = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const across = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(reach * 0.42);
      // Les branches retombent, et leur dessous reste sombre.
      const root = new THREE.Vector3(0, y + 5, 0);
      const tip = along.clone().multiplyScalar(reach).setY(y - reach * 0.34);
      const lit = along.clone().setY(0.75).normalize();
      const deep = 0.42 + 0.3 * t;
      out.add([root.clone().sub(across), tip.clone().sub(across), tip.clone().add(across), root.clone().add(across)], [lit, lit, lit, lit], [deep, 1.05 + 0.15 * t, 1.05 + 0.15 * t, deep]);
    }
  }
  return {
    solid: merge([
      part(new THREE.CylinderGeometry(1, 3.6, 98, 7, 1, true), 0x594433, 0, 49),
      // Cœur sombre, pour qu'on ne voie pas à travers l'arbre.
      part(new THREE.ConeGeometry(13, 80, 7, 1, true), 0x1c3022, 0, 58),
    ]),
    leaves: out.build(),
    picture: firBranch,
  };
}

function palm(): Plant {
  const out = new Cards();
  const random = seededRandom(5);
  const count = 17;
  const top = new THREE.Vector3(7, 92, 0);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU * 3 + random() * 0.3;
    const lift = 0.95 - (i / count) * 1.35;
    const along = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const across = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(8.5);
    const steps = 4;
    // La palme part vers le haut, puis se courbe sous son poids.
    const at = (t: number) => top.clone().addScaledVector(along, 45 * t * (1 - 0.2 * t)).add(new THREE.Vector3(0, 45 * (lift * t - 0.95 * t * t), 0));
    for (let k = 0; k < steps; k++) {
      const [t0, t1] = [k / steps, (k + 1) / steps];
      const [p, q] = [at(t0), at(t1)];
      const lit = along.clone().multiplyScalar(0.4 + t0 * 0.5).setY(1).normalize();
      out.add([p.clone().sub(across), q.clone().sub(across), q.clone().add(across), p.clone().add(across)], [lit, lit, lit, lit], [0.7 + 0.4 * t0, 0.7 + 0.4 * t1, 0.7 + 0.4 * t1, 0.7 + 0.4 * t0], t0, t1);
    }
  }
  const bark = 0x94785a;
  const trunk = Array.from({ length: 9 }, (_, i) => {
    const bend = (k: number) => 7 * (k / 9) ** 2;
    return limb(i % 2 ? bark : 0x836a4f, [bend(i), i * 10.2, 0], [bend(i + 1), (i + 1) * 10.2, 0], 3.9 - i * 0.16, 3.2 - i * 0.16);
  });
  return { solid: merge([...trunk, part(new THREE.IcosahedronGeometry(4.5, 0), 0x6f5a35, 7, 91, 0)]), leaves: out.build(), picture: palmLeaf };
}

export const PLANTS = { tree: parasolPine, oak, fir, palm, bush };
export type PlantKind = keyof typeof PLANTS;
