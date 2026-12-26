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
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}
