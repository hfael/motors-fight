import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarModel, CarSetup, PaintFinish, WheelStyle } from '../core/types';
import { CarBody, NOSE, Pen, TAIL, WHEEL, type Blueprint, type Face, type Pt } from './carBody';
import { APEX, KURVE, NOCTURNE, RONIN, ROSSA, TITAN, TORO } from './carPlans';
import { addNeon, addNumber, addWideKit, isWide, WIDER } from './kits';
import { haloStrut, MONOPLACE, monoplaceParts } from './monoplace';

export const CAR_MODELS: { value: CarModel; label: string }[] = [
  { value: 'kurve', label: 'Kurve' },
  { value: 'rossa', label: 'Rossa' },
  { value: 'toro', label: 'Toro' },
  { value: 'apex', label: 'Apex' },
  { value: 'ronin', label: 'Ronin' },
  { value: 'titan', label: 'Titan' },
  { value: 'monoplace', label: 'Monoplace' },
  { value: 'nocturne', label: 'Nocturne' },
];

export const PLANS: Record<Exclude<CarModel, 'monoplace'>, Blueprint> = { kurve: KURVE, rossa: ROSSA, toro: TORO, apex: APEX, ronin: RONIN, titan: TITAN, nocturne: NOCTURNE };

const MATTE_BLACK = 0x111214;

function box(w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z);
}

const bothSides = (make: (side: 1 | -1) => THREE.BufferGeometry): THREE.BufferGeometry[] => [make(1), make(-1)];

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map((part) => {
    const g = part.index ? part.toNonIndexed() : part;
    g.deleteAttribute('uv');
    return g;
  }));
}

/** Aspects de peinture : vernis, rugosité et métal. */
const FINISHES: Record<PaintFinish, { clearcoat: number; roughness: number; metalness: number }> = {
  gloss: { clearcoat: 1, roughness: 0.5, metalness: 0.15 },
  matte: { clearcoat: 0, roughness: 0.62, metalness: 0.35 },
  metal: { clearcoat: 1, roughness: 0.3, metalness: 0.75 },
  pearl: { clearcoat: 1, roughness: 0.38, metalness: 0.45 },
  chrome: { clearcoat: 1, roughness: 0.06, metalness: 1 },
};

/** Reflets changeants de la peinture nacrée. */
function shimmer(material: THREE.MeshPhysicalMaterial, finish: PaintFinish): void {
  // Sur la carrosserie, la carte du vernis réserve ces reflets à la peinture.
  if (finish === 'pearl') Object.assign(material, { iridescenceMap: material.clearcoatMap, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [260, 260] });
}

function createMaterials(setup: CarSetup, caliper: number, finish: PaintFinish = 'gloss') {
  const make = (color: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const rims = {
    silver: () => make(0xb9bec4, 0.28, 0.9), black: () => make(0x16171a, 0.32, 0.6), gold: () => make(0xb98a2c, 0.3, 0.85),
    white: () => make(0xf1f1ee, 0.35, 0.1), red: () => make(0xc4161c, 0.35, 0.35), body: () => make(setup.color, 0.3, 0.45),
  };
  const stock = { classic: 'silver', sport: 'black', star: 'gold', mesh: 'gold', turbine: 'silver' } as const;
  const paint = new THREE.MeshPhysicalMaterial({ color: setup.color, specularIntensity: 0.35, clearcoatRoughness: 0.04, ...FINISHES[finish] });
  shimmer(paint, finish);
  return {
    paint,
    accent: new THREE.MeshPhysicalMaterial({ color: accentOf(setup), roughness: 0.45, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }),
    black: make(0x101114, 0.45, 0.2),
    under: make(0x08080a, 0.95, 0, { side: THREE.DoubleSide }),
    rubber: make(0x141416, 0.88),
    rim: rims[setup.rim ?? stock[setup.wheels]](),
    steel: make(0x8d9298, 0.35, 0.85),
    caliper: make(setup.caliper ?? caliper, 0.4, 0.1),
    tail: make(0xff2018, 0.3, 0, { emissive: 0xff1208, emissiveIntensity: 1.6 }),
  };
}
type Materials = ReturnType<typeof createMaterials>;
type Parts = Record<Exclude<keyof Materials, 'under' | 'rubber' | 'rim' | 'caliper'>, THREE.BufferGeometry[]>;

/** Couleur choisie pour la décoration, sinon celle qui se voit le mieux sur la peinture. */
const accentOf = ({ color, accent }: CarSetup): string => {
  if (accent !== undefined) return `#${accent.toString(16).padStart(6, '0')}`;
  const { r, g, b } = new THREE.Color(color).convertLinearToSRGB();
  return 0.3 * r + 0.59 * g + 0.11 * b > 0.6 ? '#15171b' : '#f4f4f2';
};

/** Décoration peinte, sous les vitres et les joints. */
function paintLivery(pen: Pen, livery: CarSetup['livery'], [front, rear]: Blueprint['axles']): void {
  const band = (from: number, to: number, a: number, b: number) => pen.fill('accent', [[from, a], [to, a], [to, b], [from, b]], 0);
  if (livery === 'stripes') band(-28, 28, 5.5, 5.86);
  if (livery === 'bicolor') {
    band(12, 28.1, 5.05, 6.1);
    pen.fill('accent', [[rear + 5, -0.1], [front - 5, -0.1], [front - 5, 1.1], [rear + 5, 1.9]], 0);
  }
  if (livery === 'flames') paintFlames(pen);
  if (livery === 'camo') paintCamo(pen, [-28, 0], [28, 6], [3.4, 0.42], 60);
  if (livery === 'racing') {
    band(-28, 28, 5.72, 6.1);
    for (const x of [-3, 4]) pen.fill('accent', [[x - 1.2, -0.1], [x + 1.4, -0.1], [x + 4.6, 4.1], [x + 2, 4.1]], 0);
    pen.fill('accent', [[17, 3], [19.4, 3], [16.6, 4.6], [14.2, 4.6]], 0);
  }
}

/** Hasard qui donne toujours le même dessin. */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Taches de camouflage, dans le repère de la pièce peinte. */
function paintCamo(pen: Pen, [x0, y0]: Pt, [x1, y1]: Pt, size: Pt, count: number): void {
  const random = dice(11);
  for (let i = 0; i < count; i++) {
    const [x, y] = [x0 + (x1 - x0) * random(), y0 + (y1 - y0) * random()];
    const spots = Array.from({ length: 9 }, (_, k): Pt => {
      const [a, r] = [(k / 9) * Math.PI * 2, 0.45 + 0.75 * random()];
      return [x + Math.cos(a) * size[0] * r, y + Math.sin(a) * size[1] * r];
    });
    pen.fill(i % 3 === 2 ? 'matte' : 'accent', spots, 1);
  }
}

/** Langues de feu qui partent du museau. */
function paintFlames(pen: Pen): void {
  const random = dice(5);
  const line: Pt[] = [[28.2, -0.2]];
  const tongues = 9;
  for (let i = 0; i < tongues; i++) {
    const r = (6.2 * (i + 0.5)) / tongues;
    line.push([19 - random() * 2, r - 0.34], [9 - random() * 8, r - 0.02 + random() * 0.2], [15, r + 0.16]);
  }
  pen.fill('accent', [...line, [28.2, 6.3]], 0.9);
}

/** Suite de la décoration sur le toit, par-dessus sa couleur noire. */
function paintRoof(pen: Pen, livery: CarSetup['livery'], [from, to]: Pt): void {
  const band = { none: null, stripes: [5.5, 5.86], bicolor: [5.02, 6.1], racing: [5.72, 6.1], flames: null, camo: null }[livery];
  if (band) pen.fill('accent', [[from, band[0]], [to, band[0]], [to, band[1]], [from, band[1]]], 0);
}

function painted(size: Pt, from: Pt, to: Pt, setup: CarSetup, detail: number, finish: PaintFinish, paint: (pen: Pen) => void): THREE.Material {
  const pen = new Pen(size.map((v) => v * (detail < 1 ? 0.5 : 1)) as Pt, from, to, `#${new THREE.Color(setup.color).getHexString()}`, accentOf(setup), detail < 1 ? 0.5 : 1);
  if (finish === 'pearl') pen.dull();
  if (finish !== 'gloss') pen.setPaint(FINISHES[finish]);
  paint(pen);
  const material = pen.material();
  shimmer(material, finish);
  return material;
}

/** Bâton effilé, du moyeu (r0) au bord de la jante (r1), qui avance vers l'extérieur. */
function spoke(angle: number, lean: number, [r0, w0, d0]: number[], [r1, w1, d1]: number[]): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, 1, 4, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5;
    const curve = t ** 1.6;
    p.setXYZ(i, p.getX(i) * (w0 + (w1 - w0) * t) + lean * t, r0 + (r1 - r0) * t, p.getZ(i) * 0.45 + d0 + (d1 - d0) * curve);
  }
  g.computeVertexNormals();
  return g.rotateZ(angle);
}

function wheel(style: WheelStyle, width: number, m: Materials, detail: number): THREE.Group {
  const half = width / 2;
  const r = WHEEL;
  const round = detail < 0.3 ? 12 : detail < 1 ? 20 : 40;
  const lathe = (points: Pt[]) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), round).rotateX(Math.PI / 2);
  // Pneu : flanc bombé, épaule et rainures.
  const tyre = lathe([[3.3, -half + 0.1], [3.7, -half], [r - 0.28, -half + 0.05], [r - 0.06, -half + 0.3], [r, -half + 0.6], [r, -0.62], [r - 0.09, -0.6], [r - 0.09, -0.42], [r, -0.4],
    [r, 0.4], [r - 0.09, 0.42], [r - 0.09, 0.6], [r, 0.62], [r, half - 0.6], [r - 0.06, half - 0.3], [r - 0.28, half - 0.05], [r - 0.55, half], [3.42, half - 0.08]]);
  const face = half - 0.3;
  const rim: THREE.BufferGeometry[] = [lathe([[3.05, -half], [3.05, face - 0.7], [3.2, face - 0.1], [3.46, half - 0.02], [3.52, half - 0.06]])];
  const turn = Math.PI * 2;
  if (style === 'sport') {
    // Cinq paires de bâtons fins.
    for (let i = 0; i < 5; i++) for (const side of [-1, 1]) rim.push(spoke((i / 5) * turn + side * 0.2, side * 0.18, [0.4, 0.62, face - 0.55], [3.25, 0.3, face]));
  } else if (style === 'classic') {
    for (let i = 0; i < 5; i++) rim.push(spoke((i / 5) * turn, 0, [0.4, 1.15, face - 0.4], [3.25, 0.95, face]));
  } else if (style === 'mesh') {
    // Nid d'abeille : deux nappes de bâtons fins qui se croisent, et un rebord vissé.
    for (let i = 0; i < 14; i++) for (const side of [-1, 1]) rim.push(spoke((i / 14) * turn, side * 0.72, [0.5, 0.22, face - 0.5], [3.1, 0.16, face - 0.1]));
    for (let i = 0; i < 20; i++) rim.push(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 6).rotateX(Math.PI / 2).translate(Math.sin((i / 20) * turn) * 3.2, Math.cos((i / 20) * turn) * 3.2, face - 0.02));
  } else if (style === 'turbine') {
    for (let i = 0; i < 16; i++) rim.push(spoke((i / 16) * turn, 1.05, [0.5, 0.36, face - 0.45], [3.2, 0.62, face]));
  } else {
    for (let i = 0; i < 5; i++) {
      rim.push(spoke((i / 5) * turn, 0, [0.4, 1.5, face - 0.2], [3.25, 0.34, face]));
      rim.push(spoke(((i + 0.5) / 5) * turn, 0, [0.4, 0.8, face - 0.5], [3.25, 0.2, face - 0.15]));
    }
  }
  rim.push(new THREE.CylinderGeometry(0.62, 0.85, 0.5, 16).rotateX(Math.PI / 2).translate(0, 0, face - 0.42));
  const disc: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(2.55, 2.55, 0.22, round).rotateX(Math.PI / 2).translate(0, 0, face - 1.15)];
  for (let i = 0; i < 5; i++) disc.push(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 6).rotateX(Math.PI / 2).translate(Math.sin((i / 5) * turn) * 0.42, Math.cos((i / 5) * turn) * 0.42, face - 0.14));
  const backing = new THREE.CylinderGeometry(3.2, 3.2, 0.1, round).rotateX(Math.PI / 2).translate(0, 0, face - 1.5);
  const group = new THREE.Group();
  group.add(new THREE.Mesh(merge([tyre, backing]), m.rubber), new THREE.Mesh(merge(rim), m.rim), new THREE.Mesh(merge(disc), m.steel));
  // Braquage (y) appliqué après la rotation de la roue (z).
  group.rotation.order = 'YXZ';
  return group;
}

/** Lame horizontale qui suit l'arrondi du pare-chocs. */
function blade(body: CarBody, facing: 1 | -1, y: number, reach: number, depth: number, spread = 0): THREE.BufferGeometry {
  const half = body.halfWidth(facing) + spread;
  const outline = Array.from({ length: 33 }, (_, i) => {
    const z = half * (i / 16 - 1);
    const p = body.facePoint(facing, z, y, false);
    return new THREE.Vector2(p.x + facing * reach, -z);
  });
  const back = [...outline].reverse().map((p) => new THREE.Vector2(p.x - facing * depth, p.y));
  return new THREE.ExtrudeGeometry(new THREE.Shape([...outline, ...back]), { depth: 0.35, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y - 0.3, 0);
}

function addDetails(body: CarBody, { details, axles }: Blueprint, parts: Parts): void {
  const { exhausts, rings, blades, fins, finSize, mirror } = details;
  for (const { at: [z, y], radius, sides } of exhausts) {
    const { x } = body.facePoint(-1, z, y, false);
    const [out, inside] = [new THREE.CylinderGeometry(radius, radius * 0.94, 2.6, sides, 1, true), new THREE.CylinderGeometry(radius * 0.84, radius * 0.84, 2.4, sides)];
    const lip = new THREE.TorusGeometry(radius * 0.93, radius * 0.09, 6, sides).rotateY(Math.PI / 2);
    const spots = z === 0 ? [0] : [z, -z];
    for (const side of spots) {
      parts.steel.push(out.clone().rotateZ(Math.PI / 2).translate(x + 1.3, y, side), lip.clone().translate(x, y, side));
      parts.black.push(inside.clone().rotateZ(Math.PI / 2).translate(x + 1.45, y, side));
    }
  }
  for (const { at: [z, y], radius } of rings) {
    parts.tail.push(...bothSides((side) => new THREE.TorusGeometry(radius, 0.13, 8, 28).rotateY(Math.PI / 2).translate(body.facePoint(-1, z, y).x - 0.12, y, side * z)));
  }
  for (const line of blades) {
    parts.tail.push(...bothSides((side) => {
      const curve = new THREE.CatmullRomCurve3(line.map(([z, y]) => {
        const p = body.facePoint(-1, z, y);
        return new THREE.Vector3(p.x - 0.1, y, side * z);
      }), false, 'catmullrom', 0.1);
      return new THREE.TubeGeometry(curve, 20, 0.16, 6);
    }));
  }
  const [length, height] = finSize;
  for (const z of fins) {
    const x = body.facePoint(-1, z, 3).x + length / 2 - 0.9;
    parts.black.push(...bothSides((side) => box(length, height, 0.22, x, 2 + height / 2, side * z, -0.12)));
  }
  const [x, y, z] = mirror;
  const root = body.at(x + 0.6, 4);
  parts.paint.push(...bothSides((side) => new THREE.SphereGeometry(1, 18, 12).scale(0.95, 0.72, 1.35).translate(x, y, side * z)));
  parts.black.push(
    ...bothSides((side) => box(0.12, 1, 2.1, x - 0.86, y, side * z)),
    ...bothSides((side) => {
      const [a, b] = [new THREE.Vector3(root.x, root.y, side * (root.z - 0.2)), new THREE.Vector3(x, y - 0.3, side * (z - 0.6))];
      return new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.2, 6);
    }),
    // Fond plat et lame avant.
    box(axles[0] - axles[1] - 9, 1.2, 20, (axles[0] + axles[1]) / 2, 2.6, 0),
    box(NOSE - TAIL - 12, 2.5, 12, -1, 4, 0),
    blade(body, 1, 1.95, 0.35, 4),
  );
}

function addKit(kit: CarSetup['kit'], body: CarBody, plan: Blueprint, parts: Parts): void {
  const { axles, details } = plan;
  if (kit === 'none') return;
  const race = kit === 'race' || kit === 'extreme';
  parts.black.push(blade(body, 1, 1.7, race ? 2.2 : 1.1, 5, race ? 1.4 : 0.6));
  const middle = (axles[0] + axles[1]) / 2;
  const sill = body.at(middle, 0);
  addWideKit(kit, body, plan, parts);
  if (!isWide(kit)) parts.black.push(...bothSides((side) => box(axles[0] - axles[1] - 10.4, 0.45, 2.4, middle, 1.6, side * (sill.z + (race ? 0.6 : 0.1)))));
  if (!race) return;
  // Ailettes avant, dérives de bas de caisse et prise d'air de toit.
  for (const y of [4, 5.6]) parts.black.push(...bothSides((side) => box(3.4, 0.2, 1.6, 24.4, y, side * (body.at(24, 1).z + 0.3), 0.24)));
  if (!isWide(kit)) parts.black.push(...bothSides((side) => box(3, 1.8, 0.25, axles[1] + 6.8, 2.5, side * (sill.z + 1.5))));
  const x = (details.roof[0] + details.roof[1]) / 2;
  const top = body.at(x, 6).y;
  parts.paint.push(new THREE.CylinderGeometry(1.1, 1.8, 7, 20, 1).rotateZ(Math.PI / 2).scale(1, 0.7, 1.4).translate(x, top - 0.1, 0));
  parts.black.push(new THREE.CylinderGeometry(1.55, 1.55, 0.2, 20).rotateZ(Math.PI / 2).scale(1, 0.7, 1.4).translate(x + 3.5, top - 0.1, 0));
}

/** Aile profilée, tendue entre deux dérives. */
function aerofoil(chord: number, span: number, x: number, y: number, tilt: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(chord / 2, 0);
  shape.quadraticCurveTo(chord / 4, chord * 0.1, -chord / 2, chord * 0.04);
  shape.quadraticCurveTo(chord / 5, -chord * 0.12, chord / 2, 0);
  return new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -span / 2).rotateZ(tilt).translate(x, y, 0);
}

function addWing(setup: CarSetup, body: CarBody, parts: Parts): void {
  const deck = body.at(TAIL + 3, 6);
  if (setup.spoiler === 'duck') {
    // Béquet relevé, dans le prolongement du coffre.
    parts.paint.push(aerofoil(5.4, 16.6, TAIL + 1.9, deck.y + 0.35, -0.38));
  }
  if (setup.spoiler === 'double') {
    // Deux plans l'un sur l'autre, entre de hautes dérives.
    for (const [y, x, chord] of [[4.4, 0.4, 5.6], [7.4, -0.6, 4.4]]) parts.black.push(aerofoil(chord, 24, TAIL + x, deck.y + y, -0.2));
    parts.paint.push(...bothSides((side) => box(7.6, 5.6, 0.28, TAIL - 0.2, deck.y + 5.6, side * 12)));
    parts.black.push(...bothSides((side) => box(2.2, 5, 0.4, TAIL + 1.4, deck.y + 2.2, side * 5.4, 0.12)));
  }
  if (setup.spoiler === 'small') {
    parts.paint.push(aerofoil(4, 19, TAIL + 1.8, deck.y + 1.5, -0.2));
    parts.black.push(...bothSides((side) => box(1.8, 1.6, 0.35, TAIL + 2.4, deck.y + 0.6, side * 6)));
  }
  if (setup.spoiler === 'large') {
    const y = deck.y + 5;
    parts.black.push(aerofoil(5.6, 24, TAIL + 0.8, y, -0.16), aerofoil(2, 24, TAIL - 2.6, y + 1.1, -0.45));
    // Supports en col de cygne : ils passent par-dessus l'aile.
    for (const side of [1, -1]) {
      const neck = new THREE.CatmullRomCurve3([[5.4, deck.y - 0.2], [4.6, y - 1.5], [2.6, y + 1], [0.6, y + 0.3]].map(([x, h]) => new THREE.Vector3(TAIL + x, h, side * 5.6)));
      parts.black.push(new THREE.TubeGeometry(neck, 14, 0.42, 6).translate(0, 0, -side * 5.6).scale(1, 1, 0.5).translate(0, 0, side * 5.6));
    }
    parts.paint.push(...bothSides((side) => box(7.4, 3, 0.25, TAIL - 0.4, y + 0.1, side * 12)));
  }
}

/** Pièces propres à une voiture : sa signature. */
function addSignature({ model, spoiler }: CarSetup, body: CarBody, parts: Parts): void {
  if (model === 'ronin' && spoiler === 'none') {
    const deck = body.at(TAIL + 2.6, 6).y;
    parts.paint.push(aerofoil(3.4, 19.4, TAIL + 1, deck + 2, -0.1), ...bothSides((side) => box(2.4, 2.4, 0.6, TAIL + 1.6, deck + 0.8, side * 8.6, -0.2)));
  }
  if (model === 'titan') {
    // Deux grandes prises d'air chromées sur le pavillon.
    for (const side of [1, -1]) {
      const y = body.at(-9, 5.3).y - 0.1;
      parts.steel.push(new THREE.CylinderGeometry(1.05, 0.4, 6, 24).rotateZ(-Math.PI / 2 + 0.1).translate(-10, y, side * 3.9), new THREE.TorusGeometry(1.02, 0.14, 8, 24).rotateY(Math.PI / 2).translate(-7, y + 0.3, side * 3.9));
      parts.black.push(new THREE.CircleGeometry(0.98, 24).rotateY(Math.PI / 2).translate(-6.95, y + 0.3, side * 3.9));
    }
  }
  if (model === 'nocturne') {
    // Dérives, découpées en vagues.
    const fin = new THREE.Shape();
    fin.moveTo(-6, 11.2);
    fin.quadraticCurveTo(-15, 13.4, -31.5, 20);
    fin.quadraticCurveTo(-28.6, 17.4, -28.8, 15.4);
    fin.quadraticCurveTo(-26.6, 14.6, -26.8, 12.6);
    fin.lineTo(-26.8, 10.6);
    fin.lineTo(-8, 10);
    parts.paint.push(...bothSides((side) => new THREE.ExtrudeGeometry(fin, { depth: 0.6, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 1, curveSegments: 10 }).translate(0, -11, -0.3).rotateX(side * 0.2).translate(0, 11, side * 9.4)));
    // Turbine dans le museau.
    const { x } = body.facePoint(1, 0, 3.9, false);
    parts.steel.push(new THREE.TorusGeometry(2, 0.24, 10, 32).rotateY(Math.PI / 2).translate(x + 0.2, 3.9, 0), new THREE.ConeGeometry(0.6, 1.4, 16).rotateZ(-Math.PI / 2).translate(x + 0.4, 3.9, 0));
    for (let i = 0; i < 14; i++) parts.steel.push(new THREE.BoxGeometry(0.12, 1.4, 0.34).rotateY(0.6).translate(0, 1.2, 0).rotateX((i / 14) * Math.PI * 2).translate(x + 0.15, 3.9, 0));
    // Turbine du réacteur, incandescente.
    const jet = body.facePoint(-1, 0, 7, false).x + 1.6;
    parts.tail.push(new THREE.TorusGeometry(1.5, 0.16, 8, 28).rotateY(Math.PI / 2).translate(jet, 7, 0));
    for (let i = 0; i < 10; i++) parts.steel.push(new THREE.BoxGeometry(0.2, 2, 0.4).translate(0, 1.2, 0).rotateX((i / 10) * Math.PI * 2).translate(jet - 0.3, 7, 0));
  }
}

type Axle = [x: number, z: number, width: number];

/** Quatre roues et leurs étriers. */
function addWheels(car: THREE.Group, setup: CarSetup, m: Materials, detail: number, front: Axle, rear: Axle): void {
  const calipers: THREE.BufferGeometry[] = [];
  for (const [name, [x, z, width], side] of [['wheel-fl', front, -1], ['wheel-fr', front, 1], ['wheel-rl', rear, -1], ['wheel-rr', rear, 1]] as const) {
    const w = wheel(setup.wheels, width, m, detail);
    // La face de la jante est tournée vers l'extérieur.
    if (side < 0) for (const child of w.children) (child as THREE.Mesh).geometry.rotateY(Math.PI);
    w.name = name;
    w.position.set(x, WHEEL, side * z);
    car.add(w);
    calipers.push(new THREE.TorusGeometry(2.3, 0.42, 6, 8, 1.1).rotateZ(Math.PI - 0.75).translate(x, WHEEL, w.position.z + side * (width / 2 - 1.15)));
  }
  car.add(new THREE.Mesh(merge(calipers), m.caliper));
  car.traverse((o) => { o.castShadow = true; });
}

function createMonoplace(setup: CarSetup, detail: number): THREE.Group {
  const m = createMaterials(setup, 0x202226, setup.finish);
  const car = new THREE.Group();
  for (const [name, list] of Object.entries(monoplaceParts(setup.livery, setup.kit)) as [keyof Parts, THREE.BufferGeometry[]][]) car.add(new THREE.Mesh(merge(list), m[name]));
  if (isWide(setup.kit)) {
    const strut = new THREE.Mesh(haloStrut(), m.black);
    strut.name = 'halo-strut';
    car.add(strut);
  }
  car.userData.exhausts = MONOPLACE.exhausts.map((e) => e.clone());
  const axle = (i: 0 | 1): Axle => [MONOPLACE.axles[i], MONOPLACE.tracks[i], MONOPLACE.widths[i]];
  addWheels(car, setup, m, detail, axle(0), axle(1));
  addNumber(car, setup.number, null);
  addNeon(car, setup.neon);
  return car;
}

/**
 * Voiture posée au sol, centrée, avant vers +x, y vers le haut, longue d'environ 56.
 * `detail` : 1 pour une voiture en course, 0,5 pour une voiture vue de loin.
 */
export function createCar(setup: CarSetup, detail = 1): THREE.Group {
  if (setup.model === 'monoplace') return createMonoplace(setup, detail);
  if (setup.model === 'nocturne') setup = { ...setup, color: MATTE_BLACK, livery: 'none', spoiler: 'none' };
  const plan = PLANS[setup.model as keyof typeof PLANS];
  const finish = plan.matte ? 'matte' : (setup.finish ?? 'gloss');
  const body = new CarBody(plan);
  const m = createMaterials(setup, plan.details.caliper, finish);
  const car = new THREE.Group();

  const skin = painted([2048, 1024], [TAIL, 0], [NOSE, plan.rails.length - 1], setup, detail, finish, (pen) => {
    paintLivery(pen, setup.livery, plan.axles);
    plan.paint(pen);
    paintRoof(pen, setup.livery, plan.details.roof);
  });
  car.add(new THREE.Mesh(body.skin(detail), skin));
  for (const facing of [1, -1] as const) {
    const face: Face = facing === 1 ? plan.front : plan.rear;
    const material = painted([1024, 512], [0, face.bottom], [body.halfWidth(facing), body.faceTop(facing)], setup, detail, finish, (pen) => {
      if (setup.livery === 'flames' && facing === 1) pen.fill('accent', [[-1, -1], [20, -1], [20, 20], [-1, 20]], 0);
      if (setup.livery === 'camo') paintCamo(pen, [0, face.bottom], [body.halfWidth(facing), body.faceTop(facing)], [1.8, 1.1], 16);
      face.paint(pen);
    });
    car.add(new THREE.Mesh(body.face(facing, detail), material));
  }
  car.add(new THREE.Mesh(body.under(), m.under));

  const parts: Parts = { paint: [], accent: [], black: [], steel: [], tail: [] };
  addDetails(body, plan, parts);
  addKit(setup.kit, body, plan, parts);
  addWing(setup, body, parts);
  addSignature(setup, body, parts);
  for (const [name, list] of Object.entries(parts) as [keyof Parts, THREE.BufferGeometry[]][]) {
    if (list.length > 0) car.add(new THREE.Mesh(merge(list), m[name]));
  }

  // Sorties d'échappement, pour les flammes.
  car.userData.exhausts = plan.details.exhausts.flatMap(({ at: [z, y] }) => {
    const { x } = body.facePoint(-1, z, y, false);
    return (z === 0 ? [0] : [z, -z]).map((side) => new THREE.Vector3(x - 0.2, y, side));
  });

  const [front, rear] = plan.axles;
  const offset = (x: number, width: number) => body.at(x, 1).z - width / 2 - 0.3 + (isWide(setup.kit) ? WIDER : 0);
  addWheels(car, setup, m, detail, [front, offset(front, 3.2), 3.2], [rear, offset(rear, 4), 4]);
  addNumber(car, setup.number, body);
  addNeon(car, setup.neon);
  return car;
}
