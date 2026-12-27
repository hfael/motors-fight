import * as THREE from 'three';
import { QUALITY } from './quality';

export const EXPOSURE = 1.05;

/** Plus claire couleur d'écran qu'on sache ramener à une lumière : au-delà, la courbe est presque plate. */
const BRIGHTEST = 0.95;

const INVERSE = new THREE.Matrix3().set(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777).invert();
const OUTPUT_INVERSE = new THREE.Matrix3().set(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602).invert();

const uncurve = (screen: number) => {
  const y = Math.min(BRIGHTEST, Math.max(0, screen));
  const [a, b] = [1 - 0.983729 * y, 0.0245786 - 0.432951 * y];
  return (-b + Math.sqrt(b * b + 4 * a * (0.000090537 + 0.238081 * y))) / (2 * a);
};

/** Lumière qui donne cette couleur à l'écran, une fois passée par la courbe ACES. */
export function lightOf(color: THREE.ColorRepresentation): THREE.Color {
  const v = new THREE.Vector3(...new THREE.Color(color).toArray()).applyMatrix3(OUTPUT_INVERSE);
  v.set(uncurve(v.x), uncurve(v.y), uncurve(v.z)).applyMatrix3(INVERSE).multiplyScalar(0.6 / EXPOSURE);
  return new THREE.Color(Math.max(0, v.x), Math.max(0, v.y), Math.max(0, v.z));
}

const matrix = (m: THREE.Matrix3) => `mat3(${m.elements.map((x) => x.toFixed(6)).join(', ')})`;

/**
 * Le ciel, l'horizon et les enseignes sont peints dans les couleurs de l'écran.
 * Quand l'image passe d'abord par une texture à haute dynamique, on les ramène à des lumières.
 */
if (!QUALITY.simple) {
  THREE.ShaderChunk.colorspace_fragment = /* glsl */ `
#ifdef SCREEN_COLOR
  {
    vec3 y = clamp(${matrix(OUTPUT_INVERSE)} * gl_FragColor.rgb, 0.0, ${BRIGHTEST});
    vec3 a = 1.0 - 0.983729 * y;
    vec3 b = 0.0245786 - 0.432951 * y;
    vec3 v = (-b + sqrt(b * b + 4.0 * a * (0.000090537 + 0.238081 * y))) / (2.0 * a);
    gl_FragColor.rgb = max(vec3(0.0), ${matrix(INVERSE)} * v * ${(0.6 / EXPOSURE).toFixed(6)});
  }
#endif
${THREE.ShaderChunk.colorspace_fragment}`;
}

/** À appeler une fois la scène construite, seulement si elle passe par les effets d'image. */
export function useLight(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return;
    for (const material of [o.material].flat() as THREE.Material[]) {
      // Une lueur s'ajoute à la lumière déjà là : elle reste telle quelle.
      if (material.toneMapped || material.blending === THREE.AdditiveBlending) continue;
      material.defines = { ...material.defines, SCREEN_COLOR: '' };
      material.needsUpdate = true;
    }
  });
  if (root instanceof THREE.Scene && root.fog) root.fog.color.copy(lightOf(root.fog.color));
}
