import * as THREE from 'three';

/**
 * Cartes de matière fabriquées à partir de bruit, qui se répètent sans raccord :
 * pente dans le rouge et le vert, rugosité dans le bleu, hauteur dans la transparence.
 */
export type Grain = 'asphalt' | 'earth' | 'sand' | 'plaster' | 'metal' | 'bark' | 'water';

const SIZE = 512;

/** Bruit lissé à `cells` cases par image. Il boucle, donc deux images voisines se raccordent. */
export function loopNoise(cells: number, seed: number): (u: number, v: number) => number {
  const values = new Float32Array(cells * cells);
  let state = seed * 7919 + 17;
  for (let i = 0; i < values.length; i++) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    values[i] = state / 0x7fffffff;
  }
  return (u, v) => {
    const [x, y] = [u * cells, v * cells];
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [a, b] = [x - i, y - j];
    const [p, q] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
    const at = (k: number, l: number) => values[(((l % cells) + cells) % cells) * cells + (((k % cells) + cells) % cells)];
    return (at(i, j) * (1 - p) + at(i + 1, j) * p) * (1 - q) + (at(i, j + 1) * (1 - p) + at(i + 1, j + 1) * p) * q;
  };
}

/** Plusieurs bruits de plus en plus fins, de 0 à 1. */
function layered(cells: number, octaves: number, seed: number): (u: number, v: number) => number {
  const parts = Array.from({ length: octaves }, (_, i) => loopNoise(cells * 2 ** i, seed + i));
  const total = 2 - 2 ** (1 - octaves);
  return (u, v) => parts.reduce((sum, part, i) => sum + part(u, v) / 2 ** i, 0) / total;
}

const TAU = Math.PI * 2;

/** Hauteur de chaque matière, de 0 à 1, et force de sa pente. */
const HEIGHTS: Record<Grain, { slope: number; make: () => (u: number, v: number) => number }> = {
  // Cailloux serrés, arasés sur le dessus par les pneus.
  asphalt: { slope: 2.2, make: () => {
    const [stones, wear] = [layered(80, 2, 3), layered(6, 3, 9)];
    return (u, v) => Math.min(0.78, 1.25 * stones(u, v)) * 0.8 + 0.2 * wear(u, v);
  } },
  earth: { slope: 3.4, make: () => layered(14, 5, 21) },
  // Rides du vent, tordues par un bruit large.
  sand: { slope: 2.6, make: () => {
    const [bend, dust] = [layered(4, 3, 33), layered(90, 2, 37)];
    return (u, v) => 0.4 + 0.34 * Math.sin(TAU * (v * 14 + 1.6 * bend(u, v))) + 0.2 * dust(u, v);
  } },
  plaster: { slope: 2, make: () => layered(18, 5, 45) },
  // Tôle : fines rayures dans un sens, et quelques bosses.
  metal: { slope: 0.9, make: () => {
    const [lines, dents] = [layered(128, 1, 81), layered(5, 2, 83)];
    return (u, v) => 0.35 * lines(0.5 + 0.03 * u, v) + 0.65 * dents(u, v);
  } },
  // Écorce : crevasses en long.
  bark: { slope: 4.5, make: () => {
    const [cracks, bend] = [layered(22, 3, 91), layered(5, 2, 95)];
    return (u, v) => Math.min(0.9, 3 * Math.abs(cracks(u + 0.06 * bend(u, v), 0.2) - 0.45));
  } },
  water: { slope: 2.4, make: () => layered(9, 4, 57) },
};

const known = new Map<Grain, THREE.DataTexture>();

export function reliefMap(kind: Grain): THREE.DataTexture {
  const ready = known.get(kind);
  if (ready) return ready;
  const { slope, make } = HEIGHTS[kind];
  const height = make();
  const h = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) h[y * SIZE + x] = height(x / SIZE, y / SIZE);
  const rough = loopNoise(24, 71);
  const wrap = (k: number) => (k + SIZE) % SIZE;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const byte = (k: number) => Math.max(0, Math.min(255, Math.round(k * 255)));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const dx = h[y * SIZE + wrap(x + 1)] - h[y * SIZE + wrap(x - 1)];
      const dy = h[wrap(y + 1) * SIZE + x] - h[wrap(y - 1) * SIZE + x];
      data.set([byte(0.5 - dx * slope), byte(0.5 - dy * slope), byte(0.6 * rough(x / SIZE, y / SIZE) + 0.4 * (1 - h[i])), byte(h[i])], i * 4);
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  known.set(kind, texture);
  return texture;
}
