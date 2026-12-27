import * as THREE from 'three';
import { outsideEdge } from '../core/pits';
import { inZone, placeFields, placeVenue, seededRandom, shoreOf } from '../core/scenery';
import { CELL, heightAt, terrainOf } from '../core/terrain';
import type { Track } from '../core/types';
import type { Look } from './looks';

/** Points de la carte par case de terrain. */
const FINE = 2;
/** Au-delà de cette distance au bord, la carte dit seulement « loin ». */
const FAR = 400;

/** Carte du terrain pour la carte graphique : hauteur du sol, et distance au bord de la piste (négative là où rien ne pousse). */
function groundMap(track: Track): { map: THREE.DataTexture; from: THREE.Vector2; size: THREE.Vector2 } {
  const { area, columns, rows } = terrainOf(track);
  const zones = [...Object.values(placeVenue(track)).flat(), ...placeFields(track)];
  const shore = shoreOf(track);
  const coarse = new Float32Array(columns * rows);
  for (let i = 0; i < coarse.length; i++) {
    const p = { x: area.left + (i % columns) * CELL, y: area.top + Math.floor(i / columns) * CELL };
    const closed = zones.some((zone) => inZone(zone, p, 40)) || (shore && p.y > shore.beach - 60);
    coarse[i] = closed ? -FAR : Math.min(FAR, outsideEdge(track, p));
  }
  const [w, h] = [(columns - 1) * FINE + 1, (rows - 1) * FINE + 1];
  const data = new Float32Array(w * h * 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [u, v] = [x / FINE, y / FINE];
      const [i, j] = [Math.min(columns - 2, Math.floor(u)), Math.min(rows - 2, Math.floor(v))];
      const at = (k: number, l: number) => coarse[(j + l) * columns + i + k];
      const [a, b] = [u - i, v - j];
      data[(y * w + x) * 2] = heightAt(track, { x: area.left + u * CELL, y: area.top + v * CELL });
      data[(y * w + x) * 2 + 1] = (at(0, 0) * (1 - a) + at(1, 0) * a) * (1 - b) + (at(0, 1) * (1 - a) + at(1, 1) * a) * b;
    }
  }
  const map = new THREE.DataTexture(data, w, h, THREE.RGFormat, THREE.FloatType);
  map.needsUpdate = true;
  return { map, from: new THREE.Vector2(area.left, area.top), size: new THREE.Vector2(CELL / FINE, CELL / FINE) };
}

/** Une touffe : quelques brins qui s'écartent, larges au pied et pointus en haut. La hauteur vaut 1. */
function blades(count: number): THREE.BufferGeometry {
  const random = seededRandom(count * 13);
  const position: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = random() * Math.PI * 2;
    const [x, z] = [(random() - 0.5) * 1.5, (random() - 0.5) * 1.5];
    const [lean, tall, wide] = [0.25 + random() * 0.5, 0.55 + random() * 0.45, 0.07 + random() * 0.04];
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const at = (t: number, side: number) => [x + dx * lean * t * t - dz * wide * side * (1 - t), tall * t, z + dz * lean * t * t + dx * wide * side * (1 - t)];
    const [p, q, r, s, tip] = [at(0, -1), at(0, 1), at(0.5, -1), at(0.5, 1), at(1, 0)];
    position.push(...p, ...q, ...r, ...r, ...q, ...s, ...r, ...s, ...tip);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  // Éclairés comme le sol, pour s'y fondre.
  return g.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
}

/** Un caillou cabossé, posé à plat. */
function stone(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.6, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const bump = 0.8 + 0.28 * Math.sin(x * 5 + z * 3) * Math.cos(y * 4 + x * 2);
    p.setXYZ(i, x * bump, y * bump * 0.62 + 0.18, z * bump);
  }
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/** Une feuille morte, presque à plat. */
function leaf(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0.05, 0, 0, 0.12, 0.28, 0.5, 0.2, 0, -0.5, 0.05, 0, 0.5, 0.2, 0, 0, 0.12, -0.28], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 1, 0]).flat(), 3));
  return g;
}

interface Seed {
  geometry: THREE.BufferGeometry;
  /** Nombre d'objets, et côté du carré qui suit la caméra. */
  count: number;
  range: number;
  size: [from: number, to: number];
  colors: [number, number];
  /** Pousse par plaques : part du sol couverte, de 0 à 1. */
  cover: number;
  /** Souplesse au vent, 0 pour une pierre. */
  sway: number;
}

const GRASS = (colors: [number, number], cover: number, tall = 9, count = 26000): Seed => ({ geometry: blades(5), count, range: 760, size: [tall * 0.55, tall], colors, cover, sway: 1 });
const STONES = (colors: [number, number], cover: number, count = 2600): Seed => ({ geometry: stone(), count, range: 900, size: [1.2, 4.6], colors, cover, sway: 0 });

/** Ce qui est semé sur chaque sol. */
function seedsFor(look: Look): Seed[] {
  if (look.runoff === 'street') return [GRASS([0x16301a, 0x24451f], 0.35, 6, 9000)];
  if (look.ground === 'sand') return [STONES([0x9a6a44, 0xc99a68], 0.6, 4200), GRASS([0x8f7f45, 0xb8a05c], 0.16, 8, 12000)];
  if (look.ground === 'gravel') return [STONES([0x77766c, 0xa8a698], 0.7, 4200), GRASS([0x767a3c, 0xa39a56], 0.4, 9)];
  if (look.ground === 'asphalt') return [];
  if (look.homes === 'chalet' && look.mood) return [GRASS([0x5c6a26, 0x9a8a38], 0.6), { ...STONES([0xa8481a, 0xd8982c], 0.75, 9000), geometry: leaf(), size: [2.4, 4.4] }];
  if (look.homes === 'chalet') return [GRASS([0x2f5c22, 0x5f8a34], 0.9), STONES([0x74787a, 0xa3a6a4], 0.2)];
  return [GRASS([0x566a28, 0x9a9a48], 0.68), STONES([0xa09a88, 0xcdc6b2], 0.3)];
}

/**
 * Herbe, cailloux et feuilles semés par calcul. Rien n'est rangé en mémoire : chaque objet déduit sa place de son numéro.
 * Le carré semé suit la caméra, et ce qui en sort d'un côté rentre de l'autre à une place toujours identique.
 */
export function addScatter(scene: THREE.Scene, track: Track, look: Look): THREE.Mesh[] {
  const { map, from, size } = groundMap(track);
  const time = { value: 0 };
  return seedsFor(look).map((seed) => {
    const geometry = new THREE.InstancedBufferGeometry();
    for (const [name, attribute] of Object.entries(seed.geometry.attributes)) geometry.setAttribute(name, attribute);
    geometry.index = seed.geometry.index;
    geometry.instanceCount = seed.count;
    const material = new THREE.MeshStandardMaterial({ roughness: 0.95, side: seed.sway > 0 ? THREE.DoubleSide : THREE.FrontSide });
    material.userData.textured = true;
    const uniforms = {
      groundMap: { value: map }, groundFrom: { value: from }, groundSize: { value: size }, time,
      eye: { value: new THREE.Vector3() }, ahead: { value: new THREE.Vector2() },
      low: { value: new THREE.Color(seed.colors[0]) }, high: { value: new THREE.Color(seed.colors[1]) },
      range: { value: seed.range }, cover: { value: seed.cover }, sway: { value: seed.sway }, tall: { value: new THREE.Vector2(...seed.size) },
    };
    // Les deux faces d'un brin sont éclairées comme le sol.
    material.customProgramCacheKey = () => 'scatter';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform highp sampler2D groundMap;
          uniform vec2 groundFrom, groundSize, ahead, tall;
          uniform vec3 eye, low, high;
          uniform float time, range, cover, sway;
          varying vec3 vSown;
          float draw(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
          float patches(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(draw(i), draw(i + vec2(1, 0)), f.x), mix(draw(i + vec2(0, 1)), draw(i + vec2(1, 1)), f.x), f.y);
          }
          vec2 groundAt(vec2 p) {
            vec2 g = (p - groundFrom) / groundSize;
            ivec2 last = textureSize(groundMap, 0) - 2;
            if (g.x < 0.0 || g.y < 0.0 || g.x > float(last.x) || g.y > float(last.y)) return vec2(0.0, -1.0);
            ivec2 i = ivec2(g);
            vec2 f = g - vec2(i);
            return mix(mix(texelFetch(groundMap, i, 0).rg, texelFetch(groundMap, i + ivec2(1, 0), 0).rg, f.x), mix(texelFetch(groundMap, i + ivec2(0, 1), 0).rg, texelFetch(groundMap, i + ivec2(1, 1), 0).rg, f.x), f.y);
          }`)
        .replace('#include <beginnormal_vertex>', `
          float number = float(gl_InstanceID);
          // Même place à chaque tour du carré : on tire au sort avec la case du monde où l'objet tombe.
          vec2 home = vec2(draw(vec2(number, 1.7)), draw(vec2(number, 9.2))) * range;
          vec2 middle = eye.xz + ahead * range * 0.38;
          vec2 cell = floor((middle - home) / range + 0.5);
          vec2 place = home + cell * range;
          float luck = draw(cell + number * 0.37);
          float turn = luck * 6.2831853;
          mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
          vec2 field = groundAt(place);
          float far = distance(place, eye.xz);
          float patchy = patches(place / 95.0) * 0.65 + patches(place / 23.0) * 0.35;
          float size = mix(tall.x, tall.y, draw(vec2(luck, number)));
          size *= smoothstep(9.0, 26.0, field.y) * smoothstep(1.0 - cover, 1.12 - cover, patchy + 0.12);
          size *= 1.0 - smoothstep(range * 0.62, range * 0.86, far);
          vec3 objectNormal = normal;
          objectNormal.xz = spin * objectNormal.xz;`)
        .replace('#include <begin_vertex>', `
          vec3 transformed = position;
          transformed.xz = spin * transformed.xz;
          float bend = sway * position.y * position.y * (0.16 * sin(time * 2.1 + place.x * 0.021 + place.y * 0.013) + 0.07 * sin(time * 5.3 + number));
          transformed.x += bend;
          transformed = transformed * size + vec3(place.x, field.x - 0.6, place.y);
          if (size < 0.3) transformed = vec3(place.x, -9000.0, place.y);
          vSown = mix(low, high, clamp(0.15 + 0.7 * patches(place / 40.0 + 7.0) + 0.3 * (luck - 0.5), 0.0, 1.0)) * mix(1.0, 0.55 + 0.6 * position.y, sway);`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSown;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb *= vSown;')
        .replace('#include <normal_fragment_begin>', seed.sway > 0 ? 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;' : '#include <normal_fragment_begin>');
    };
    if (seed.sway === 0) material.customProgramCacheKey = () => 'scatter stones';
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'scatter';
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    const look = new THREE.Vector3();
    mesh.onBeforeRender = (_r, _s, camera) => {
      time.value = performance.now() / 1000;
      uniforms.eye.value.setFromMatrixPosition(camera.matrixWorld);
      camera.getWorldDirection(look);
      uniforms.ahead.value.set(look.x, look.z).normalize();
    };
    mesh.userData.release = () => map.dispose();
    scene.add(mesh);
    return mesh;
  });
}
