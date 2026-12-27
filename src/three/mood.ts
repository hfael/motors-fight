import * as THREE from 'three';
import type { Grade } from './effects';

/** Lumière et ciel d'un paysage. Sans ambiance propre, un circuit se court en plein jour. */
export interface Mood {
  /** Ciel, du sommet à l'horizon. */
  sky: [top: number, middle: number, low: number];
  /** Soleil, lune, ou projecteurs vus d'en haut. */
  sun: { from: [number, number, number]; color: number; intensity: number; disc: number };
  /** Lumière du ciel, et lumière renvoyée par le sol. */
  fill: { sky: number; ground: number; intensity: number };
  /** Reflets d'ambiance, de 0 à 1. */
  shine: number;
  clouds: { amount: number; lit: number; dark: number };
  night: boolean;
  /** Couleurs de l'image finale, et épaisseur de l'air. */
  grade: Grade;
  /** Part de la piste mouillée, de 0 à 1. */
  wet: number;
  /** Ce que le vent emporte devant la caméra. */
  drift?: { colors: number[]; size: number; speed: number; fall: number };
}

export const DAY: Mood = {
  sky: [0x4f8fd0, 0x8fbbe2, 0xeaf3fa],
  sun: { from: [-420, 760, -340], color: 0xfff1d6, intensity: 3, disc: 0 },
  fill: { sky: 0xcfe4ff, ground: 0x77704f, intensity: 1 },
  shine: 0.45,
  clouds: { amount: 0, lit: 0xffffff, dark: 0xffffff },
  night: false,
  grade: { shadows: [0.004, 0.002, 0.004], lights: [0.022, 0.01, -0.012], contrast: 0.2, saturation: 1.08, air: 0.22 },
  wet: 0,
};

/** Ciel peint par la carte graphique : dégradé, soleil bas, nuages, étoiles. */
export function skyDome({ sky, sun, clouds, night }: Mood): THREE.Mesh {
  const color = (c: number) => ({ value: new THREE.Color(c) });
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      top: color(sky[0]), middle: color(sky[1]), low: color(sky[2]), sunColor: color(sun.color), lit: color(clouds.lit), dark: color(clouds.dark),
      sunDir: { value: new THREE.Vector3(...sun.from).normalize() }, disc: { value: sun.disc }, amount: { value: clouds.amount }, stars: { value: night ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 top, middle, low, sunColor, lit, dark, sunDir;
      uniform float disc, amount, stars;
      float spot(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float smoothNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(spot(i), spot(i + vec2(1, 0)), f.x), mix(spot(i + vec2(0, 1)), spot(i + vec2(1, 1)), f.x), f.y);
      }
      float cloudAt(vec2 p) {
        float sum = 0.0, weight = 0.5;
        for (int i = 0; i < 5; i++) { sum += weight * smoothNoise(p); p = p * 2.1 + 17.0; weight *= 0.5; }
        return sum;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 c = mix(low, middle, smoothstep(0.0, 0.2, h));
        c = mix(c, top, smoothstep(0.14, 0.7, h));
        if (stars > 0.0) {
          vec2 cell = vec2(atan(d.z, d.x) * 90.0, d.y * 150.0);
          float star = step(0.9955, spot(floor(cell))) * smoothstep(0.32, 0.05, length(fract(cell) - 0.5));
          c += star * smoothstep(0.12, 0.4, h) * (0.3 + 0.7 * spot(floor(cell) + 9.0));
        }
        float near = max(dot(d, sunDir), 0.0);
        c += sunColor * disc * (0.16 * pow(near, 5.0) + 0.3 * pow(near, 40.0));
        if (amount > 0.0) {
          // Nuages étirés vers l'horizon, éclairés du côté du soleil.
          vec2 p = d.xz / (h + 0.16) * vec2(1.1, 1.7);
          float body = cloudAt(p);
          float cover = smoothstep(1.0 - amount, 1.24 - amount, body) * smoothstep(0.015, 0.13, h);
          float bright = clamp((body - cloudAt(p + sunDir.xz * 0.16)) * 3.2 + 0.42 + 0.4 * near, 0.0, 1.0);
          c = mix(c, mix(dark, lit, bright), cover * 0.92);
        }
        c += sunColor * smoothstep(0.99915, 0.9995, near) * disc * 1.5;
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), material);
  dome.renderOrder = -200;
  dome.frustumCulled = false;
  return dome;
}

/** Disque du soleil, bien plus lumineux que le ciel : c'est lui qui éblouit et qui brille sur les carrosseries. */
export function sunDisc({ sun, night }: Mood): THREE.Mesh | null {
  if (night) return null;
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    uniforms: { tint: { value: new THREE.Color(sun.color) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 tint;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        float halo = pow(max(0.0, 1.0 - r), 3.0);
        gl_FragColor = vec4(tint * (halo * 1.6 + 38.0 * smoothstep(0.1, 0.07, r)), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3400, 3400), material);
  mesh.position.set(...sun.from).setLength(8600);
  mesh.lookAt(0, 0, 0);
  mesh.renderOrder = -195;
  mesh.frustumCulled = false;
  return mesh;
}

/** Feuilles mortes ou sable, emportés autour de la caméra. Tout se calcule sur la carte graphique. */
export function drifting({ colors, size, speed, fall }: NonNullable<Mood['drift']>): THREE.Points {
  const count = 420;
  const g = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 3).map(() => Math.random());
  const tints = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) new THREE.Color(colors[i % colors.length]).toArray(tints, i * 3);
  g.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(tints, 3));
  const time = { value: 0 };
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time, size: { value: size }, speed: { value: speed }, fall: { value: fall } },
    vertexShader: /* glsl */ `
      attribute vec3 tint;
      uniform float time, size, speed, fall;
      varying vec3 vTint;
      varying float vTurn, vFade;
      void main() {
        // Un cube d'air suit la caméra : ce qui en sort d'un côté rentre de l'autre.
        vec3 room = vec3(900.0, 260.0, 900.0);
        vec3 moved = position * room + vec3(time * speed, -time * fall, time * speed * 0.45);
        moved.xz += sin(time * 1.3 + position.zx * 40.0) * 14.0;
        vec3 world = cameraPosition + mod(moved - cameraPosition, room) - room * 0.5;
        vec4 view = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = size * (0.6 + 0.8 * position.y) * 420.0 / max(40.0, -view.z);
        vTint = tint;
        vTurn = time * (1.0 + 3.0 * position.x) + position.z * 6.0;
        vFade = smoothstep(450.0, 260.0, -view.z) * smoothstep(60.0, 150.0, -view.z);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying float vTurn, vFade;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        p = mat2(cos(vTurn), -sin(vTurn), sin(vTurn), cos(vTurn)) * p;
        p.y *= 1.6 + 1.2 * abs(sin(vTurn * 1.7));
        if (length(p) > 0.46) discard;
        gl_FragColor = vec4(vTint, vFade * 0.9);
        #include <colorspace_fragment>
      }`,
  }));
  points.frustumCulled = false;
  points.onBeforeRender = () => void (time.value = performance.now() / 1000);
  return points;
}
