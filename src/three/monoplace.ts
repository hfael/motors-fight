import * as THREE from 'three';

/** Coupe d'une coque : position, hauteur du centre, demi-largeur, demi-hauteur, et forme (2 = ovale, 4 = presque carrée). */
type Section = [x: number, y: number, w: number, h: number, square: number];

/** Coque tendue entre des coupes, fermée aux deux bouts. */
function loft(sections: Section[], z = 0): THREE.BufferGeometry {
  const around = 24;
  const smooth: Section[] = [];
  for (let i = 0; i < sections.length - 1; i++) {
    const at = (k: number) => sections[Math.min(sections.length - 1, Math.max(0, k))];
    for (let s = 0; s < 5; s++) {
      const t = s / 5;
      smooth.push([0, 1, 2, 3, 4].map((c) => {
        const [a, b, d, e] = [at(i - 1)[c], at(i)[c], at(i + 1)[c], at(i + 2)[c]];
        return c === 0 ? b + (d - b) * t : 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t ** 3);
      }) as Section);
    }
  }
  smooth.push(sections[sections.length - 1]);
  const position: number[] = [];
  const index: number[] = [];
  for (const [i, [x, y, w, h, square]] of smooth.entries()) {
    for (let k = 0; k <= around; k++) {
      const a = (k / around) * Math.PI * 2;
      const bend = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / square);
      position.push(x, y + bend(Math.sin(a)) * h, z + bend(Math.cos(a)) * w);
      if (i === 0 || k === 0) continue;
      const d = i * (around + 1) + k;
      const [c, b, a0] = [d - 1, d - around - 1, d - around - 2];
      index.push(a0, b, c, b, d, c);
    }
  }
  for (const [ring, flip] of [[0, false], [smooth.length - 1, true]] as const) {
    const [x, y] = smooth[ring];
    const center = position.length / 3;
    position.push(x, y, z);
    for (let k = 0; k < around; k++) {
      const p = ring * (around + 1) + k;
      if (flip) index.push(center, p + 1, p);
      else index.push(center, p, p + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  // Les coupes vont de l'avant vers l'arrière : les faces regardent vers l'extérieur.
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0) => new THREE.BoxGeometry(w, h, d).rotateZ(tilt).translate(x, y, z);
const both = (make: (side: 1 | -1) => THREE.BufferGeometry) => [make(1), make(-1)];

function tube(a: [number, number, number], b: [number, number, number], radius: number): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b)), 1, radius, 6);
}

/** Aile profilée, bombée vers le bas pour plaquer la voiture. */
function wing(chord: number, span: number, x: number, y: number, tilt: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(chord / 2, 0);
  shape.quadraticCurveTo(0, chord * 0.05, -chord / 2, chord * 0.1);
  shape.quadraticCurveTo(0, -chord * 0.14, chord / 2, 0);
  return new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -span / 2).rotateZ(-tilt).translate(x, y, 0);
}

export const MONOPLACE = {
  axles: [17, -18.5] as const,
  /** Écart des roues à l'axe, et largeur des pneus, à l'avant puis à l'arrière. */
  tracks: [9.6, 9.1] as const,
  widths: [4.2, 5.2] as const,
  exhausts: [new THREE.Vector3(-17.2, 8.3, 2.5), new THREE.Vector3(-17.2, 8.3, -2.5)],
};

/** Montant central de l'arceau. À part, car la vue du pilote le masque. */
export const haloStrut = (): THREE.BufferGeometry => tube([5, 12.8, 0], [6.4, 8.6, 0], 0.32);

/** Monoplace des années 2000 : museau haut, pontons creusés, boîte à air et roues découvertes. */
export function monoplaceParts(livery: string, kit: string): Record<'paint' | 'accent' | 'black' | 'steel' | 'tail', THREE.BufferGeometry[]> {
  const [front, rear] = MONOPLACE.axles;
  const [zf, zr] = MONOPLACE.tracks;
  // Du plus simple au plus complet : aileron de requin, déflecteurs, puis arceau de protection.
  const level = ['none', 'street', 'race', 'wide', 'extreme'].indexOf(kit);
  const fin = new THREE.Shape([[-6, 9], [-8, 13.4], [-20.5, 13], [-21, 6]].map(([x, y]) => new THREE.Vector2(x, y)));
  const halo = new THREE.CatmullRomCurve3([[-1.8, 9.6, 2.5], [0.6, 12.6, 2.4], [3.8, 12.9, 1.5], [5, 12.8, 0], [3.8, 12.9, -1.5], [0.6, 12.6, -2.4], [-1.8, 9.6, -2.5]].map((p) => new THREE.Vector3(...p)));
  const helmet = new THREE.SphereGeometry(1.75, 24, 16).scale(1.1, 1, 0.95).translate(0.6, 10.3, 0);
  return {
    paint: [
      // Museau et habitacle, jusque derrière le pilote.
      loft([[28, 5, 0.7, 0.45, 2.4], [25, 5.4, 1.2, 0.75, 2.6], [20, 6.1, 1.6, 1.15, 2.8], [14, 6.7, 2.2, 1.7, 3], [8, 6.6, 3, 2.4, 3], [3, 6.3, 3.5, 2.9, 3], [-3, 6.2, 3.6, 3, 3]]),
      // Capot moteur, qui descend de la boîte à air jusqu'à la poupe.
      loft([[-1.6, 10.8, 1.5, 1.9, 2.6], [-5, 9.6, 1.9, 3.4, 2.4], [-10, 8.2, 2, 4, 2.3], [-16, 6.9, 1.7, 3.2, 2.3], [-23, 5.7, 1.1, 1.6, 2.3]]),
      ...both((side) => loft([[4, 5.4, 2.6, 2.6, 4], [0, 5.5, 3.1, 2.7, 3.6], [-6, 5, 2.9, 2.4, 3], [-12, 4.3, 2, 1.7, 2.8], [-18, 3.5, 0.9, 0.9, 2.6]], side * 5.6)),
      // Dérives d'aileron.
      ...both((side) => box(7, 7, 0.3, -25.2, 9.8, side * 6.6)),
      ...both((side) => box(5.6, 2.7, 0.3, 25.6, 2.7, side * 11)),
      wing(4.6, 21.8, 25.4, 2, 0.12),
    ],
    accent: [
      helmet,
      wing(2.4, 21.6, 22.8, 3, 0.5),
      wing(3.4, 13, -26.6, 12.2, 0.5),
      ...(livery === 'none' ? [] : [
        // Bande de décoration sur le capot moteur et les pontons.
        ...both((side) => box(9, 0.9, 0.2, -2, 6.3, side * 8.72)),
        box(9, 0.35, 0.9, 20.5, 7.15, 0, -0.1),
      ]),
      ...(livery === 'racing' || livery === 'bicolor' ? both((side) => box(7.4, 3, 0.34, -25.4, 10.8, side * 6.6)) : []),
    ],
    black: [
      ...(level >= 1 ? [new THREE.ExtrudeGeometry(fin, { depth: 0.25, bevelEnabled: false }).translate(0, 0, -0.125)] : []),
      ...(level >= 2 ? [
        ...both((side) => box(5, 3.2, 0.2, 9, 4, side * 6.2, 0.1)),
        ...both((side) => box(3, 2.4, 0.2, 13, 3.4, side * 4.6, 0.1)),
        ...both((side) => box(3.6, 0.2, 2.6, 23, 5.2, side * 8.6, 0.3)),
      ] : []),
      ...(level >= 3 ? [new THREE.TubeGeometry(halo, 40, 0.36, 8)] : []),
      ...(level >= 4 ? [wing(3, 10, -14, 9.4, 0.25), ...both((side) => box(6, 3.4, 0.2, -11, 3.6, side * 7.4, -0.1))] : []),
      // Fond plat, cockpit, boîte à air et entrées des pontons.
      box(33, 0.5, 15, -4, 1.7, 0),
      box(12, 0.5, 4, 15, 2.2, 0),
      loft([[5.6, 9, 1.4, 0.3, 2.4], [2, 9.05, 2.1, 0.5, 2.6], [-1.6, 9, 1.9, 0.5, 2.6]]),
      new THREE.SphereGeometry(1, 16, 10).scale(0.3, 1.2, 1.05).translate(-1.55, 11.1, 0),
      ...both((side) => box(0.3, 3.6, 4.2, 4.1, 5.5, side * 5.7)),
      new THREE.SphereGeometry(1.35, 18, 10).scale(1, 0.42, 0.95).translate(1.35, 10.45, 0),
      box(0.7, 1.6, 2, 5, 8.9, 0, 0.4),
      wing(4.4, 13, -23.6, 11.2, 0.22),
      wing(3, 12.8, -25, 5.2, 0.15),
      box(4, 4.6, 0.5, -23.6, 7.4, 0),
      // Diffuseur.
      box(7, 0.4, 12, -23, 2.7, 0, -0.28),
      ...[-4.4, -1.6, 1.6, 4.4].map((z) => box(6.4, 1.8, 0.2, -23, 2.7, z, -0.2)),
      // Supports de l'aileron avant.
      ...both((side) => box(2.6, 2.8, 0.25, 25, 3.7, side * 0.9)),
      // Bras de suspension.
      ...both((side) => tube([front - 4.5, 5.2, side * 2], [front, 4, side * (zf - 2)], 0.22)),
      ...both((side) => tube([front + 3.2, 5, side * 1.6], [front, 4, side * (zf - 2)], 0.22)),
      ...both((side) => tube([front - 4, 7.2, side * 2], [front, 5.6, side * (zf - 2)], 0.2)),
      ...both((side) => tube([front + 2.6, 6.8, side * 1.5], [front, 5.6, side * (zf - 2)], 0.2)),
      ...both((side) => tube([rear + 5, 4.4, side * 1.6], [rear, 3.6, side * (zr - 2.4)], 0.26)),
      ...both((side) => tube([rear - 3, 4.4, side * 1.1], [rear, 3.6, side * (zr - 2.4)], 0.26)),
      ...both((side) => tube([rear + 3, 7, side * 1.4], [rear, 5.6, side * (zr - 2.4)], 0.22)),
      ...both((side) => tube([rear, 4.6, 0], [rear, 4.3, side * (zr - 2.2)], 0.5)),
      ...both((side) => tube([5.4, 8.4, side * 3], [5.4, 9.4, side * 5.2], 0.13)),
    ],
    steel: [
      ...MONOPLACE.exhausts.flatMap((e) => [new THREE.CylinderGeometry(0.75, 0.8, 4, 16, 1, true).rotateZ(Math.PI / 2 - 0.12).translate(e.x + 2, e.y - 0.1, e.z)]),
      ...both((side) => new THREE.SphereGeometry(0.75, 12, 8).scale(0.45, 0.65, 1.2).translate(5.4, 9.5, side * 5.6)),
    ],
    tail: [box(0.4, 1.3, 0.9, -26.2, 4, 0)],
  };
}
