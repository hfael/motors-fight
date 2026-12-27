import * as THREE from 'three';

/** Une bouffée : gomme brûlée, poussière, embruns ou étincelles. */
export interface Puff {
  at: THREE.Vector3;
  speed: THREE.Vector3;
  color: THREE.Color;
  /** Taille au départ et à la fin, en unités du jeu. */
  size: [number, number];
  life: number;
  opacity: number;
  /** Chute, négative si la bouffée monte. */
  weight: number;
}

interface Alive extends Puff {
  age: number;
}

/** Fumée et poussière derrière les voitures : des points ronds et flous, dessinés en une fois. */
export class Particles {
  readonly points: THREE.Points;
  private readonly alive: Alive[] = [];
  private readonly geometry = new THREE.BufferGeometry();

  constructor(private readonly most: number, screenColor: boolean) {
    for (const [name, size] of [['position', 3], ['tint', 4], ['size', 1]] as const) {
      const attribute = new THREE.BufferAttribute(new Float32Array(most * size), size);
      attribute.setUsage(THREE.DynamicDrawUsage);
      this.geometry.setAttribute(name, attribute);
    }
    this.geometry.setDrawRange(0, 0);
    const height = { value: 720 };
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: !screenColor, uniforms: { height },
      vertexShader: /* glsl */ `
        attribute vec4 tint;
        attribute float size;
        uniform float height;
        varying vec4 vTint;
        varying float vTurn;
        void main() {
          vec4 view = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = min(size * projectionMatrix[1][1] * height * 0.5 / max(1.0, -view.z), height * 0.5);
          vTint = tint;
          // Trop près de l'œil, une bouffée cacherait la route.
          vTint.a *= smoothstep(14.0, 70.0, -view.z);
          vTurn = position.x + position.z;
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vTint;
        varying float vTurn;
        float spot(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float cloud(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(spot(i), spot(i + vec2(1, 0)), f.x), mix(spot(i + vec2(0, 1)), spot(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float body = smoothstep(0.5, 0.05, length(p)) * (0.45 + 0.75 * cloud(gl_PointCoord * 5.0 + floor(vTurn)));
          gl_FragColor = vec4(vTint.rgb * (0.85 - 0.3 * p.y), min(1.0, vTint.a * body));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (r) => void (height.value = r.getRenderTarget()?.height ?? r.getDrawingBufferSize(size).y);
  }

  add(puff: Puff): void {
    if (this.alive.length >= this.most) this.alive.shift();
    this.alive.push({ ...puff, age: 0 });
  }

  get count(): number {
    return this.alive.length;
  }

  update(dt: number): void {
    const { position, tint, size } = this.geometry.attributes as Record<string, THREE.BufferAttribute>;
    let n = 0;
    for (const p of this.alive) {
      p.age += dt;
      if (p.age >= p.life) continue;
      this.alive[n] = p;
      p.speed.multiplyScalar(Math.exp(-1.6 * dt));
      p.speed.y -= p.weight * dt;
      p.at.addScaledVector(p.speed, dt);
      const t = p.age / p.life;
      position.setXYZ(n, p.at.x, p.at.y, p.at.z);
      tint.setXYZW(n, p.color.r, p.color.g, p.color.b, p.opacity * Math.min(1, t * 8) * (1 - t) ** 1.4);
      size.setX(n, p.size[0] + (p.size[1] - p.size[0]) * Math.sqrt(t));
      n++;
    }
    this.alive.length = n;
    this.geometry.setDrawRange(0, n);
    position.needsUpdate = tint.needsUpdate = size.needsUpdate = true;
  }
}
