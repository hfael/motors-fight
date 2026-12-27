import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Effects, type Shot } from './effects';
import { DAY, type Mood } from './mood';
import { EffectBudget, PixelBudget, QUALITY } from './quality';
import { EXPOSURE } from './tone';
import './softShadows';

/** Image 3D plein écran, placée sous l'interface dessinée par Phaser. */
let renderer: THREE.WebGLRenderer | null = null;
const finest = Math.min(window.devicePixelRatio, QUALITY.pixels);
const budget = new PixelBudget(finest, QUALITY.fewestPixels);
const effectBudget = new EffectBudget(finest, QUALITY.fewestPixels);
let effects: Effects | null = null;

function getRenderer(): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: !QUALITY.simple, powerPreference: 'high-performance' });
    renderer.setPixelRatio(finest);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = EXPOSURE;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.id = 'stage';
    document.body.prepend(renderer.domElement);
  }
  return renderer;
}

let reflections: THREE.Texture | null = null;

/** Lumière d'ambiance commune à toutes les scènes, calculée une seule fois. */
export function environment(): THREE.Texture {
  if (!reflections) {
    const generator = new THREE.PMREMGenerator(getRenderer());
    reflections = generator.fromScene(new RoomEnvironment(), 0.04).texture;
    generator.dispose();
  }
  return reflections;
}

const outdoors = new Map<Mood, THREE.Texture>();

/** Reflets d'une route en plein air : ciel, horizon sombre et bitume. Calculés une seule fois par ambiance. */
export function openAir(mood: Mood = DAY): THREE.Texture {
  const known = outdoors.get(mood);
  if (known) return known;
  const scene = new THREE.Scene();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [8, 256];
  const c = canvas.getContext('2d')!;
  const sky = c.createLinearGradient(0, 0, 0, 256);
  const [top, middle, low] = mood.sky.map((color) => `#${new THREE.Color(color).getHexString()}`);
  const land = mood.night ? ['#171b2c', '#14161f', '#1b1d25', '#15161c'] : ['#4d5a45', '#3c3f3a', '#4a4b4d', '#3a3b3d'];
  for (const [at, color] of [[0, top], [0.3, middle], [0.46, low], [0.49, low], [0.505, land[0]], [0.54, land[1]], [0.62, land[2]], [1, land[3]]] as const) sky.addColorStop(at, color);
  c.fillStyle = sky;
  c.fillRect(0, 0, 8, 256);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 32), new THREE.MeshBasicMaterial({ map, side: THREE.BackSide })));
  // Halo du soleil, qui glisse sur les ailes. La nuit, une rangée de lampadaires de chaque côté.
  const spots: [number, number, number, number][] = mood.night
    ? [-1, 1].flatMap((side) => [-36, -18, 0, 18, 36].map((x): [number, number, number, number] => [x, 26, side * 20, 2.4]))
    : [[mood.sun.from[0] / 21, mood.sun.from[1] / 21, mood.sun.from[2] / 21, 5]];
  const glow = new THREE.Color(mood.sun.color).multiplyScalar(14);
  for (const [x, y, z, size] of spots) {
    const spot = new THREE.Mesh(new THREE.CircleGeometry(size, 24), new THREE.MeshBasicMaterial({ color: glow }));
    spot.position.set(x, y, z);
    spot.lookAt(0, 0, 0);
    scene.add(spot);
  }
  const generator = new THREE.PMREMGenerator(getRenderer());
  const texture = generator.fromScene(scene, 0.01).texture;
  outdoors.set(mood, texture);
  generator.dispose();
  disposeScene(scene);
  return texture;
}

/** Lumière d'un vrai ciel, avec son horizon : reflets et clarté viennent du bon côté. À libérer avec la scène. */
export function skyLight(sky: THREE.Object3D, soil: THREE.ColorRepresentation): THREE.Texture {
  const scene = new THREE.Scene();
  const parent = sky.parent;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4900, 32).rotateX(-Math.PI / 2).translate(0, -40, 0), new THREE.MeshBasicMaterial({ color: soil }));
  const place = sky.position.clone();
  sky.position.set(0, 0, 0);
  scene.add(sky, floor);
  const generator = new THREE.PMREMGenerator(getRenderer());
  const texture = generator.fromScene(scene, 0.008, 1, 12000).texture;
  generator.dispose();
  sky.position.copy(place);
  parent?.add(sky);
  floor.geometry.dispose();
  floor.material.dispose();
  return texture;
}

/** Avec « ?mesure » dans l'adresse, affiche de quoi comprendre une lenteur sur un appareil. */
const measure = new URLSearchParams(location.search).has('mesure') ? createMeter() : null;

function createMeter(): (r: THREE.WebGLRenderer) => void {
  const label = document.createElement('div');
  label.style.cssText = 'position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:4;padding:2px 8px;background:#000a;color:#fff;font:12px monospace;pointer-events:none';
  document.body.append(label);
  // Une image compte plusieurs passes : on additionne leurs dessins.
  getRenderer().info.autoReset = false;
  let [since, frames, calls, triangles] = [performance.now(), 0, 0, 0];
  return (r) => {
    frames++;
    calls = r.info.render.calls;
    triangles = r.info.render.triangles;
    r.info.reset();
    const spent = performance.now() - since;
    if (spent < 1000) return;
    label.textContent = `${Math.round((frames * 1000) / spent)} img/s · ${calls} dessins · ${Math.round(triangles / 1000)}k triangles · ${r.domElement.width}×${r.domElement.height}${QUALITY.simple ? '' : ` · effets ${effectBudget.level}`}`;
    [since, frames] = [performance.now(), 0];
  };
}

/** `shot` : ce qu'il faut aux effets d'image d'une course. Sans lui, la scène va droit à l'écran. */
export function renderStage(scene: THREE.Scene, camera: THREE.PerspectiveCamera, shot?: Omit<Shot, 'scene' | 'camera'>, mirror?: (r: THREE.WebGLRenderer) => void): void {
  const r = getRenderer();
  const { innerWidth: w, innerHeight: h } = window;
  const pixels = (shot ? effectBudget : budget).tick(performance.now());
  if (pixels !== null) r.setPixelRatio(pixels);
  const size = r.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) r.setSize(w, h);
  if (camera.aspect !== w / h) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  r.domElement.style.display = 'block';
  if (shot) {
    if (effectBudget.level > 2) mirror?.(r);
    (effects ??= new Effects()).render(r, { scene, camera, ...shot }, effectBudget.level);
  } else r.render(scene, camera);
  measure?.(r);
}

/** Compile les programmes d'une scène, sans figer la page quand le navigateur le permet. */
export async function compileStage(scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
  const r = getRenderer();
  if (QUALITY.simple) await r.compileAsync(scene, camera);
  else await (effects ??= new Effects()).compile(r, scene, camera);
}

/** Filme la scène vers une texture : rétroviseur ou écran géant. Les ombres de l'image principale servent telles quelles. `over` se dessine par-dessus. */
export function filmStage(scene: THREE.Scene, camera: THREE.PerspectiveCamera, target: THREE.WebGLRenderTarget, over?: { scene: THREE.Scene; camera: THREE.Camera }): void {
  const r = getRenderer();
  const shadows = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  r.setRenderTarget(target);
  r.render(scene, camera);
  if (over) {
    r.autoClear = false;
    r.render(over.scene, over.camera);
    r.autoClear = true;
  }
  r.setRenderTarget(null);
  r.shadowMap.autoUpdate = shadows;
}

/** Niveau d'effets en cours, voir `Effects`. */
export const effectLevel = (): number => (QUALITY.simple ? 0 : effectBudget.level);

/** Vrai quand l'appareil peine malgré une image moins fine. */
export const strained = (): boolean => budget.strained;

/**
 * Comme `filmStage`, mais dans un coin de l'écran juste avant l'image principale, qui le recouvre.
 * Filmer vers une texture demande une deuxième version de chaque programme graphique : trop long à préparer sur un téléphone.
 */
export function snapStage(scene: THREE.Scene, camera: THREE.PerspectiveCamera, picture: THREE.FramebufferTexture, over?: { scene: THREE.Scene; camera: THREE.Camera }): void {
  const r = getRenderer();
  const { width, height } = picture.image as { width: number; height: number };
  const { innerWidth, innerHeight } = window;
  const ratio = r.getPixelRatio();
  // L'écran vient de changer de taille : on filmera la prochaine fois.
  if (r.domElement.width < width || r.domElement.height < height) return;
  const shadows = r.shadowMap.autoUpdate;
  r.shadowMap.autoUpdate = false;
  r.setViewport(0, 0, width / ratio, height / ratio);
  r.render(scene, camera);
  if (over) {
    r.autoClear = false;
    r.render(over.scene, over.camera);
    r.autoClear = true;
  }
  r.copyFramebufferToTexture(picture);
  r.setViewport(0, 0, innerWidth, innerHeight);
  r.shadowMap.autoUpdate = shadows;
}

/** Montre une copie d'écran telle quelle : elle a déjà ses couleurs finales. */
export function showSnap(material: THREE.MeshBasicMaterial, picture: THREE.FramebufferTexture): THREE.MeshBasicMaterial {
  picture.minFilter = picture.magFilter = THREE.LinearFilter;
  Object.assign(material, { map: picture, toneMapped: false, fog: false });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>', '');
  };
  material.needsUpdate = true;
  return material;
}

export function hideStage(): void {
  if (renderer) renderer.domElement.style.display = 'none';
}

/** Libère la mémoire graphique d'une scène qui ne servira plus. */
export function disposeScene(scene: THREE.Scene): void {
  const shared = new Set<unknown>(outdoors.values());
  scene.traverse((object) => {
    if (object instanceof THREE.InstancedMesh || object instanceof THREE.Light) object.dispose();
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
    object.geometry.dispose();
    for (const material of [object.material].flat() as THREE.Material[]) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture && !shared.has(value)) value.dispose();
      material.dispose();
    }
  });
}
