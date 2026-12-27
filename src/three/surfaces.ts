import * as THREE from 'three';
import { reliefMap, type Grain } from './relief';

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Ajoute une étape à la fabrication du programme, sans perdre celles déjà posées. */
export function extend(material: THREE.Material, key: string, change: (shader: Shader) => void): void {
  const before = material.onBeforeCompile;
  const beforeKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    change(shader);
  };
  material.customProgramCacheKey = () => `${beforeKey}|${key}`;
}

/** Sol fait de cette matière. Le relief suit le terrain, sans tenir compte du découpage des images. */
export type GroundKind = { grain: Grain; tile: number; bump: number; rough: number; shade: number };

export const GROUND: Record<'grass' | 'gravel' | 'sand' | 'asphalt' | 'runoff', GroundKind> = {
  grass: { grain: 'earth', tile: 150, bump: 0.75, rough: 0.2, shade: 0.42 },
  gravel: { grain: 'earth', tile: 80, bump: 0.8, rough: 0.2, shade: 0.35 },
  sand: { grain: 'sand', tile: 130, bump: 0.7, rough: 0.2, shade: 0.2 },
  asphalt: { grain: 'asphalt', tile: 62, bump: 0.4, rough: 0.25, shade: 0.2 },
  runoff: { grain: 'asphalt', tile: 70, bump: 0.35, rough: 0.3, shade: 0.22 },
};

const WORLD_VARYING = '#include <common>\nvarying vec3 vOnMap;';
const WORLD_VERTEX = '#include <begin_vertex>\nvOnMap = (modelMatrix * vec4(transformed, 1.0)).xyz;';

/** Reflet de la piste : ce qui est au-dessus du sol, dessiné vu d'en dessous. */
export interface Mirrored {
  map: { value: THREE.Texture | null };
  matrix: { value: THREE.Matrix4 };
  /** Force du reflet, de 0 (éteint) à 1. */
  strength: { value: number };
  center: { value: THREE.Vector3 };
}

/** `wet` : part de la piste mouillée. Même sèche, elle luit un peu à contre-jour. */
export function texturedGround(material: THREE.MeshStandardMaterial, kind: GroundKind, road?: { wet: number; mirrored: Mirrored }): void {
  const f = (x: number) => x.toFixed(4);
  const wet = road?.wet ?? 0;
  extend(material, `ground ${JSON.stringify(kind)} ${wet} ${Boolean(road)}`, (shader) => {
    shader.uniforms.reliefMap = { value: reliefMap(kind.grain) };
    if (road) Object.assign(shader.uniforms, { mirrorMap: road.mirrored.map, mirrorMatrix: road.mirrored.matrix, mirrorStrength: road.mirrored.strength, mirrorCenter: road.mirrored.center });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', WORLD_VARYING).replace('#include <begin_vertex>', WORLD_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${WORLD_VARYING}
        uniform sampler2D reliefMap;
        ${road ? 'uniform sampler2D mirrorMap; uniform mat4 mirrorMatrix; uniform float mirrorStrength; uniform vec3 mirrorCenter;' : ''}
        float puddle = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 close = texture2D(reliefMap, vOnMap.xz / ${f(kind.tile)});
        vec4 coarse = texture2D(reliefMap, vOnMap.zx / ${f(kind.tile * 7.3)} + 0.37);
        diffuseColor.rgb *= 1.0 + ${f(kind.shade)} * (0.65 * close.a + 0.35 * coarse.a - 0.5);
        ${road ? `puddle = smoothstep(${f(0.74 - 0.5 * wet)}, ${f(0.86 - 0.3 * wet)}, coarse.a * 0.75 + 0.25 * texture2D(reliefMap, vOnMap.xz / 1900.0).a + 0.06 * (0.5 - close.a)) * ${f(Math.min(1, wet * 1.4))};
        diffuseColor.rgb *= 1.3 - 0.55 * puddle - ${f(0.18 * wet)};` : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + ${f(kind.rough)} * (0.6 * close.b + 0.4 * coarse.b - 0.5) - ${f(0.3 * wet)}, 0.05, 1.0);
        roughnessFactor = mix(roughnessFactor, 0.07, puddle);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 tilt = ((close.rg - 0.5) + (coarse.rg - 0.5) * 0.4) * ${f(2 * kind.bump)} * (1.0 - 0.94 * puddle);
        normal = normalize(normal + (viewMatrix * vec4(tilt.x, 0.0, tilt.y, 0.0)).xyz);`);
    // Un creux reçoit moins de lumière du ciel.
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n        reflectedLight.indirectDiffuse *= 0.72 + 0.42 * close.a;');
    if (!road) return;
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        if (mirrorStrength > 0.0) {
          vec4 at = mirrorMatrix * vec4(vOnMap, 1.0);
          vec2 spot = at.xy / at.w + tilt * vec2(0.03, 0.09);
          // Le bitume disperse le reflet vers le bas, l'eau le garde net.
          float spread = mix(0.012, 0.0015, puddle);
          vec4 seen = vec4(0.0);
          for (int i = 0; i < 5; i++) seen += 0.2 * texture2D(mirrorMap, spot + vec2(0.35 * float((i * 2) % 5 - 2), float(i - 2)) * spread);
          float graze = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 4.0);
          float amount = mirrorStrength * mix(${f(0.05 + 0.3 * wet)} + 0.45 * graze, 0.22 + 0.78 * graze, puddle);
          amount *= smoothstep(1100.0, 350.0, distance(vOnMap, mirrorCenter)) * step(0.0, at.w);
          outgoingLight = mix(outgoingLight, seen.rgb / max(seen.a, 0.001), clamp(seen.a * amount, 0.0, 0.9));
        }
        #include <opaque_fragment>`);
  });
}

/** Vagues : deux fois la même carte, qui glissent l'une sur l'autre. */
export function rippled(material: THREE.MeshStandardMaterial): void {
  const time = { value: 0 };
  const map = reliefMap('water');
  extend(material, 'water', (shader) => {
    shader.uniforms.reliefMap = { value: map };
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', WORLD_VARYING).replace('#include <begin_vertex>', WORLD_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${WORLD_VARYING}\nuniform sampler2D reliefMap;\nuniform float time;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 swell = texture2D(reliefMap, vOnMap.xz / 260.0 + time * vec2(0.012, 0.02)).rg + texture2D(reliefMap, vOnMap.zx / 97.0 - time * vec2(0.03, 0.016)).rg - 1.0;
        normal = normalize(normal + (viewMatrix * vec4(swell.x, 0.0, swell.y, 0.0)).xyz * 0.55);`);
  });
  material.roughness = 0.14;
  material.metalness = 0;
  material.userData.tick = () => void (time.value = performance.now() / 1000);
}

/** Murs, métal, bois : un grain posé sur la face la plus tournée vers nous, sans image à découper. */
function grained(material: THREE.MeshStandardMaterial): void {
  // Le métal est lisse ou brillant, le bois brut tout à fait mat.
  const grain: Grain = material.metalness > 0.3 || material.roughness < 0.5 ? 'metal' : material.roughness === 1 ? 'bark' : 'plaster';
  extend(material, `grained ${grain}`, (shader) => {
    shader.uniforms.reliefMap = { value: reliefMap(grain) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;\nvarying vec3 vFacing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;\nvFacing = abs(normal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;\nvarying vec3 vFacing;\nuniform sampler2D reliefMap;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 onFace = vFacing.y > max(vFacing.x, vFacing.z) ? vSpot.xz : vFacing.x > vFacing.z ? vSpot.zy : vSpot.xy;
        vec4 grain = texture2D(reliefMap, onFace / 58.0);
        diffuseColor.rgb *= 0.91 + 0.18 * grain.a;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + 0.4 * (grain.b - 0.5), 0.08, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 stepX = dFdx(-vViewPosition), stepY = dFdy(-vViewPosition);
        vec3 r1 = cross(stepY, normal), r2 = cross(normal, stepX);
        float size = dot(stepX, r1);
        // Au loin, un pixel couvre tout le motif : le relief s'efface.
        float close = smoothstep(900.0, 150.0, vViewPosition.z);
        normal = normalize(abs(size) * normal - 1.3 * close * sign(size) * (dFdx(grain.a) * r1 + dFdy(grain.a) * r2));`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n        reflectedLight.indirectDiffuse *= 0.7 + 0.45 * grain.a;');
  });
}

/** Feuilles et herbes : à contre-jour, la lumière passe au travers et les jaunit. */
export function translucent(material: THREE.Material): void {
  extend(material, 'leaf', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      {
        vec3 toSun = directionalLights[0].direction;
        float through = 0.9 * pow(saturate(dot(-geometryViewDir, toSun)), 3.0) + 0.35 * saturate(-dot(geometryNormal, toSun));
        reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.15, 1.1, 0.5) * through * RECIPROCAL_PI;
      }
      #endif`);
  });
}

/** Nom donné aux matériaux qui laissent passer la lumière. */
export const LEAF = 'leaf';

/** Donne du grain à tout ce qui n'a pas encore sa matière. */
export function texturedWorld(scene: THREE.Scene): void {
  const done = new Set<THREE.Material>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.Material[]) {
      if (done.has(m) || !(m instanceof THREE.MeshStandardMaterial) || m.name === LEAF || m.userData.textured || m.transparent || m.alphaTest > 0) continue;
      done.add(m);
      grained(m);
    }
  });
}

/** Feuillage de la scène : sur téléphone aussi, car le calcul est léger. */
export function translucentPlants(scene: THREE.Scene): void {
  const done = new Set<THREE.Material>();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material) || o.material.name !== LEAF || done.has(o.material)) return;
    done.add(o.material);
    translucent(o.material);
  });
}
