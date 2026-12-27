import * as THREE from 'three';
import { seededRandom } from '../core/scenery';
import { smoothstep } from '../core/relief';
import type { Look, Range } from './looks';
import { DAY } from './mood';

const SEGMENTS = 420;
const ROWS = 14;

/** Bruit lisse qui se referme sur un tour complet. `turns` : nombre de bosses autour de l'horizon. */
function ringNoise(seed: number): (turn: number, turns: number, row: number) => number {
  const random = seededRandom(seed);
  const table = Array.from({ length: 4096 }, () => random());
  const at = (i: number, j: number, turns: number) => table[(((i % turns) + turns) % turns * 37 + j * 911 + turns * 17) % 4096];
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (turn, turns, row) => {
    const x = turn * turns;
    const [i, j] = [Math.floor(x), Math.floor(row)];
    const [u, v] = [ease(x - i), ease(row - j)];
    const line = (k: number) => at(i, j + k, turns) * (1 - u) + at(i + 1, j + k, turns) * u;
    return line(0) * (1 - v) + line(1) * v;
  };
}

/** Chaîne de montagnes ou de collines autour de la caméra, avec ses ravins, éclairée par le soleil. */
function range(look: Look, { radius, height, sharp, mesa, low, high, cap, haze }: Range, seed: number, open: (angle: number) => number): THREE.BufferGeometry {
  const noise = ringNoise(seed);
  // Le relief est éclairé du même côté que la piste, et prend la couleur du soleil.
  const { sun, fill } = look.mood ?? DAY;
  const from = new THREE.Vector3(...sun.from).normalize();
  const warm = new THREE.Color(sun.color).multiplyScalar(0.85);
  const cool = look.mood ? new THREE.Color(fill.sky).multiplyScalar(0.5) : new THREE.Color(0.34, 0.34, 0.34);
  if (!look.mood) warm.setScalar(0.85);
  const crest = (turn: number): number => {
    let sum = 0;
    let total = 0;
    for (const [turns, weight] of sharp ? [[5, 1], [13, 0.75], [37, 0.42], [89, 0.2]] : [[7, 1], [16, 0.6], [43, 0.2]]) {
      const n = noise(turn, turns, 0);
      sum += weight * (sharp ? 1 - Math.abs(2 * n - 1) : n);
      total += weight;
    }
    const k = Math.min(1, Math.max(0, (sum / total - 0.24) / 0.56));
    // Des plateaux séparés par des vallées à pic.
    if (mesa) return 0.1 + 0.55 * smoothstep(k, 0.3, 0.42) + 0.35 * smoothstep(k, 0.6, 0.68) + 0.04 * noise(turn, 89, 0);
    return 0.1 + 0.9 * k ** (sharp ? 1.35 : 1.1);
  };
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const turn = i / SEGMENTS;
    const a = turn * Math.PI * 2;
    const top = height * crest(turn) * open(a);
    for (let j = 0; j <= ROWS; j++) {
      const t = j / ROWS;
      // Les ravins creusent la pente, surtout à mi-hauteur.
      const gully = (noise(turn, sharp ? 120 : 60, t * 3) - 0.5 + (sharp ? 0.5 * (noise(turn, 263, t * 7) - 0.5) : 0)) * height * (sharp ? 0.55 : 0.34) * 4 * t * (1.05 - t);
      const out = radius - top * 1.35 * (1 - t) ** 1.3 + gully;
      position.push(Math.cos(a) * out, j === 0 ? -420 : -70 + top * t ** 1.12, Math.sin(a) * out);
    }
  }
  // Du haut vers le bas : le bas est plus proche, il se dessine par-dessus.
  for (let j = ROWS - 1; j >= 0; j--) {
    for (let i = 0; i < SEGMENTS; i++) {
      const p = i * (ROWS + 1) + j;
      const q = p + ROWS + 1;
      index.push(p, q, p + 1, q, q + 1, p + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();

  const normal = g.getAttribute('normal');
  const colors = new Float32Array(position.length);
  const [bottom, summit, mist] = [low, high, look.haze].map((c) => new THREE.Color(c));
  const white = cap && new THREE.Color(cap[0]);
  const n = new THREE.Vector3();
  for (let k = 0; k < normal.count; k++) {
    const turn = Math.floor(k / (ROWS + 1)) / SEGMENTS;
    const y = (position[k * 3 + 1] + 70) / height;
    n.fromBufferAttribute(normal, k);
    // Le relief est vu de l'intérieur du cercle.
    if (n.x * position[k * 3] + n.z * position[k * 3 + 2] > 0) n.negate();
    const patch = noise(turn, 110, y * 9);
    const color = bottom.clone().lerp(summit, smoothstep(y + (patch - 0.5) * 0.3, 0.05, 0.75));
    if (cap && white) color.lerp(white, smoothstep(y + (patch - 0.5) * 0.35, cap[1] - 0.07, cap[1] + 0.09));
    const facing = Math.max(0, n.dot(from));
    const grain = 0.16 * (patch - 0.5);
    color.setRGB(color.r * (cool.r + warm.r * facing + grain), color.g * (cool.g + warm.g * facing + grain), color.b * (cool.b + warm.b * facing + grain));
    // La brume est plus épaisse en bas.
    color.lerp(mist, Math.min(1, haze + 0.22 * (1 - smoothstep(y, 0, 0.3))));
    color.toArray(colors, k * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Relief lointain à ajouter au ciel. Côté mer (`sea`), l'horizon reste dégagé. */
export function addHorizon(sky: THREE.Object3D, look: Look, sea: boolean): void {
  const open = (a: number) => (sea ? Math.min(1, Math.max(0.001, (0.35 - Math.sin(a)) * 3)) : 1);
  look.ranges.forEach((layer, i) => {
    const mesh = new THREE.Mesh(range(look, layer, 100 + i * 31, open), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false, depthWrite: false, toneMapped: false }));
    mesh.renderOrder = -190 + i;
    mesh.frustumCulled = false;
    sky.add(mesh);
  });
}

const NOISE = /* glsl */ `
float spot(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float patches(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(spot(i), spot(i + vec2(1, 0)), f.x), mix(spot(i + vec2(0, 1)), spot(i + vec2(1, 1)), f.x), f.y);
}`;

/** Sol vivant : grandes taches plus vertes ou plus sèches, terre nue par endroits, et motif de l'image cassé. */
export function enrichGround(material: THREE.MeshStandardMaterial, { from, to, bare, amount }: Look['soil']): THREE.MeshStandardMaterial {
  const vec = (c: number[]) => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;
  material.customProgramCacheKey = () => `soil ${from} ${to} ${bare} ${amount}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vGround;${NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 wide = texture2D(map, vMapUv * 0.27 + 0.31).rgb;
        diffuseColor.rgb = mix(diffuseColor.rgb, wide, 0.42);
        float large = patches(vGround / 760.0) * 0.6 + patches(vGround / 210.0) * 0.4;
        float fine = patches(vGround / 62.0);
        diffuseColor.rgb *= mix(${vec(from)}, ${vec(to)}, smoothstep(0.28, 0.72, large));
        float dirt = smoothstep(0.64, 0.8, patches(vGround / 330.0 + 40.0) * 0.72 + fine * 0.28) * ${amount.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, ${vec(bare)} * (0.75 + 0.5 * wide.g), dirt);
        diffuseColor.rgb *= 0.92 + 0.16 * fine;`);
  };
  return material;
}
