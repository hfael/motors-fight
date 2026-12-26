import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** Image 3D plein écran, placée sous l'interface dessinée par Phaser. */
let renderer: THREE.WebGLRenderer | null = null;

function getRenderer(): THREE.WebGLRenderer {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

let outdoors: THREE.Texture | null = null;

/** Reflets d'une route en plein air : ciel clair, horizon sombre et bitume. Calculés une seule fois. */
export function openAir(): THREE.Texture {
  if (!outdoors) {
    const scene = new THREE.Scene();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [8, 256];
    const c = canvas.getContext('2d')!;
    const sky = c.createLinearGradient(0, 0, 0, 256);
    for (const [at, color] of [[0, '#4f8fd0'], [0.3, '#8fbbe2'], [0.46, '#eaf3fa'], [0.49, '#e2ebf0'], [0.505, '#4d5a45'], [0.54, '#3c3f3a'], [0.62, '#4a4b4d'], [1, '#3a3b3d']] as const) sky.addColorStop(at, color);
    c.fillStyle = sky;
    c.fillRect(0, 0, 8, 256);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 32), new THREE.MeshBasicMaterial({ map, side: THREE.BackSide }));
    // Halo du soleil, qui glisse sur les ailes.
    const sun = new THREE.Mesh(new THREE.CircleGeometry(5, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 13, 11) }));
    sun.position.set(-20, 36, -16);
    sun.lookAt(0, 0, 0);
    scene.add(dome, sun);
    const generator = new THREE.PMREMGenerator(getRenderer());
    outdoors = generator.fromScene(scene, 0.01).texture;
    generator.dispose();
    disposeScene(scene);
  }
  return outdoors;
}

export function renderStage(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
  const r = getRenderer();
  const { innerWidth: w, innerHeight: h } = window;
  const size = r.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) r.setSize(w, h);
  if (camera.aspect !== w / h) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  r.domElement.style.display = 'block';
  r.render(scene, camera);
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

export function hideStage(): void {
  if (renderer) renderer.domElement.style.display = 'none';
}

/** Libère la mémoire graphique d'une scène qui ne servira plus. */
export function disposeScene(scene: THREE.Scene): void {
  scene.traverse((object) => {
    if (object instanceof THREE.InstancedMesh || object instanceof THREE.Light) object.dispose();
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of [object.material].flat() as THREE.Material[]) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture && value !== outdoors) value.dispose();
      material.dispose();
    }
  });
}
