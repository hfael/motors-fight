import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Une couche de la flamme : un cône ouvert qui part du pot vers l'arrière, plus sombre à la pointe. */
function layer(radius: number, length: number, root: number, tip: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(radius, length, 12, 4, true).rotateZ(Math.PI / 2).translate(-length / 2, 0, 0).toNonIndexed();
  const p = g.getAttribute('position');
  const [a, b, c] = [new THREE.Color(root), new THREE.Color(tip), new THREE.Color()];
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, -p.getX(i) / length);
    c.lerpColors(a, b, t).multiplyScalar((1 - t) ** 1.2);
    c.toArray(colors, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Flammes qui sortent des échappements d'une voiture sur les retours. */
export class Flames {
  readonly mesh: THREE.Mesh;
  private life = 0;
  private span = 1;
  private size = 0;

  constructor(exhausts: THREE.Vector3[]) {
    // Chaque flamme est à sa place, puis étirée vers l'arrière depuis la sortie du pot la plus reculée.
    const x = Math.min(0, ...exhausts.map((e) => e.x));
    const parts = exhausts.flatMap((e) => [layer(1.25, 1, 0xff5a10, 0x7a1200), layer(0.8, 0.72, 0xffc04a, 0xff4a08), layer(0.45, 0.4, 0xffffff, 0x5a8cff)].map((g) => g.translate(0, e.y, e.z)));
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    this.mesh = new THREE.Mesh(parts.length > 0 ? mergeGeometries(parts)! : new THREE.BufferGeometry(), material);
    this.mesh.position.x = x;
    this.mesh.visible = false;
  }

  /** Une détonation. size va de 0 (petite) à 1 (grosse). */
  fire(size: number): void {
    this.size = Math.max(this.life > 0 ? this.size : 0, Math.min(1, size));
    this.life = this.span = 0.09 + 0.08 * this.size;
  }

  update(dt: number): void {
    this.mesh.visible = this.life > 0;
    if (!this.mesh.visible) return;
    const t = 1 - this.life / this.span;
    // Jaillit d'un coup, puis se rétracte en tremblant.
    const reach = Math.min(1, t * 6 + 0.45) * (1 - t * 0.6) * (0.85 + Math.random() * 0.3);
    this.mesh.scale.set((6 + 13 * this.size) * reach, 1, 1);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t ** 3;
    this.life -= dt;
  }
}
