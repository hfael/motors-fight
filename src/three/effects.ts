import * as THREE from 'three';

/** Étalonnage d'un paysage, appliqué sur l'image finale. */
export interface Grade {
  /** Teintes ajoutées aux ombres et aux lumières, autour de 0. */
  shadows: [number, number, number];
  lights: [number, number, number];
  contrast: number;
  saturation: number;
  /** Épaisseur de l'air où le soleil se voit, de 0 à 1. */
  air: number;
}

/** Une voiture qui se déplace, pour ne pas la rendre floue avec le décor. */
export interface Mover {
  matrix: THREE.Matrix4;
  before: THREE.Matrix4;
}

export interface Shot {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  grade: Grade;
  movers: Mover[];
  /** Durée de l'image, en secondes. Zéro pendant une pause : pas de flou. */
  dt: number;
}

/** Voitures suivies par le flou de mouvement. */
const MOVERS = 4;
/** Durée d'ouverture de l'obturateur, en secondes. */
const SHUTTER = 1 / 110;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const SHARED = /* glsl */ `
varying vec2 vUv;
uniform sampler2D depthMap;
uniform mat4 fromScreen;
uniform vec2 range;
float noiseAt(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float farness(float d) { return range.x * range.y / (range.y - d * (range.y - range.x)); }
vec3 placeAt(vec2 uv, float d) {
  vec4 p = fromScreen * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}`;

/** Occlusion ambiante : un point entouré de matière reçoit moins de lumière du ciel. Calculée dans le repère de la caméra. */
const OCCLUSION = /* glsl */ `
${SHARED}
uniform vec2 pixel;
uniform float zoom;
void main() {
  float d = texture2D(depthMap, vUv).r;
  float z = farness(d);
  if (d >= 1.0 || z > 2200.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = placeAt(vUv, d);
  // La normale se déduit des voisins, du côté le plus proche pour ne pas baver sur les bords.
  vec2 dx = vec2(pixel.x, 0.0), dy = vec2(0.0, pixel.y);
  vec3 r = placeAt(vUv + dx, texture2D(depthMap, vUv + dx).r) - p, l = p - placeAt(vUv - dx, texture2D(depthMap, vUv - dx).r);
  vec3 u = placeAt(vUv + dy, texture2D(depthMap, vUv + dy).r) - p, b = p - placeAt(vUv - dy, texture2D(depthMap, vUv - dy).r);
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  // Dans l'habitacle, tout est proche : le rayon rétrécit avec la distance.
  float reach = clamp(z * 0.035, min(9.0, z * 0.12), 34.0);
  float turn = noiseAt(gl_FragCoord.xy) * 6.2831853;
  float hidden = 0.0;
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + 0.5) / 12.0;
    float a = turn + float(i) * 2.399963;
    vec2 at = vUv + vec2(cos(a), sin(a) * zoom) * sqrt(k) * min(reach / z, 0.09);
    vec3 v = placeAt(at, texture2D(depthMap, at).r) - p;
    float far = length(v);
    hidden += max(0.0, dot(n, v) / (far + 0.001) - 0.12) * smoothstep(reach * 2.2, reach * 0.4, far);
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - 2.1 * hidden / 12.0, 0.0, 1.0)), 1.0);
}`;

/** Lumière volumétrique : le long du regard, on compte les endroits que le soleil atteint. */
const SHAFTS = /* glsl */ `
${SHARED}
uniform sampler2DShadow shadowMap;
uniform mat4 shadowMatrix;
uniform vec3 eye, toSun, sunColor;
uniform float air;
const int STEPS = 18;
void main() {
  float d = texture2D(depthMap, vUv).r;
  vec3 ray = placeAt(vUv, d) - eye;
  float far = min(length(ray), 1300.0);
  ray = normalize(ray);
  float lit = 0.0;
  float jitter = noiseAt(gl_FragCoord.xy);
  for (int i = 0; i < STEPS; i++) {
    float k = (float(i) + jitter) / float(STEPS);
    vec3 p = eye + ray * far * k;
    vec4 s = shadowMatrix * vec4(p, 1.0);
    vec3 at = s.xyz / s.w;
    bool known = all(greaterThan(at, vec3(0.0))) && all(lessThan(at, vec3(1.0)));
    lit += (known ? texture(shadowMap, vec3(at.xy, at.z - 0.001)) : 1.0) * exp(-max(0.0, p.y - eye.y) / 260.0);
  }
  float toward = dot(ray, toSun);
  // Le ciel contient déjà la lumière de l'air : seuls les rayons s'y ajoutent.
  float phase = (d < 1.0 ? 0.045 : 0.0) + 0.22 * pow(max(0.0, 0.5 + 0.5 * toward), 6.0) + 0.55 * pow(max(0.0, toward), 24.0);
  gl_FragColor = vec4(sunColor * phase * air * (far / 1300.0) * lit / float(STEPS), 1.0);
}`;

/** Garde ce qui éblouit, puis l'étale en deux passes. */
const GLARE = /* glsl */ `
varying vec2 vUv;
uniform sampler2D source;
uniform vec2 stride;
uniform float threshold;
void main() {
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  for (int i = -5; i <= 5; i++) {
    float w = exp(-float(i * i) / 11.0);
    vec3 c = min(texture2D(source, vUv + float(i) * stride).rgb, 24.0);
    float peak = max(c.r, max(c.g, c.b));
    sum += w * c * (threshold > 0.0 ? max(0.0, peak - threshold) / max(peak, 0.001) : 1.0);
    weight += w;
  }
  gl_FragColor = vec4(sum / weight, 1.0);
}`;

const FINAL = /* glsl */ `
${SHARED}
uniform sampler2D picture, occlusion, shafts, glare, haze;
uniform mat4 toBefore, carInverse[${MOVERS}], carBefore[${MOVERS}];
uniform float blur, hasOcclusion, hasShafts, contrast, saturation, time;
uniform vec2 pixel, occlusionPixel, shaftPixel;
uniform vec3 tintLow, tintHigh;
void main() {
  float d = texture2D(depthMap, vUv).r;
  float z = farness(d);
  vec3 c = texture2D(picture, vUv).rgb;

  if (blur > 0.0) {
    vec3 world = placeAt(vUv, d);
    vec4 origin = vec4(world, 1.0);
    // Ce qui appartient à une voiture se déplace avec elle, pas avec le décor.
    for (int i = 0; i < ${MOVERS}; i++) {
      vec3 own = (carInverse[i] * vec4(world, 1.0)).xyz;
      if (abs(own.x) < 33.0 && abs(own.z) < 15.0 && own.y > 0.7 && own.y < 24.0) { origin = carBefore[i] * vec4(own, 1.0); break; }
    }
    vec4 was = toBefore * origin;
    vec2 move = (vUv - (was.xy / was.w * 0.5 + 0.5)) * blur;
    float size = length(move);
    move *= min(1.0, 0.035 / max(size, 0.00001));
    if (was.w > 0.0 && size > 0.0006) {
      float jitter = noiseAt(gl_FragCoord.xy + 17.0) - 0.5;
      float weight = 1.0;
      for (int i = 0; i < 9; i++) {
        vec2 at = vUv + move * ((float(i) + 0.5 + jitter) / 9.0 - 0.5);
        // Un objet net et plus proche ne doit pas déteindre sur le décor.
        float w = step(z * 0.72, farness(texture2D(depthMap, at).r));
        c += w * texture2D(picture, at).rgb;
        weight += w;
      }
      c /= weight;
    }
  }

  if (hasOcclusion > 0.0) {
    float sum = 0.0, weight = 0.0001;
    for (int x = -2; x <= 1; x++) for (int y = -2; y <= 1; y++) {
      vec2 at = vUv + (vec2(x, y) + 0.5) * occlusionPixel;
      float w = 0.02 + step(abs(farness(texture2D(depthMap, at).r) - z), 0.6 + z * 0.02);
      sum += w * texture2D(occlusion, at).r;
      weight += w;
    }
    // En plein soleil, l'occlusion se voit moins : elle ne cache que la lumière du ciel.
    float bright = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c *= mix(sum / weight, 1.0, 0.25 + 0.4 * smoothstep(0.3, 1.4, bright));
  }
  if (hasShafts > 0.0) {
    vec3 sum = vec3(0.0);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) sum += texture2D(shafts, vUv + vec2(x, y) * shaftPixel).rgb;
    c += sum / 9.0;
  }
  // Bloom : un halo serré, et un autre très large.
  c += texture2D(glare, vUv).rgb * 0.15 + texture2D(haze, vUv).rgb * 0.09;
  c *= 1.1;

  c = toneMapping(c);
  // Étalonnage, dans l'espace où l'œil voit des écarts réguliers.
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += tintLow * (1.0 - smoothstep(0.0, 0.55, grey)) + tintHigh * smoothstep(0.35, 1.0, grey);
  c = mix(c, c * c * (3.0 - 2.0 * c), contrast);
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, saturation);
  vec2 edge = vUv - 0.5;
  c *= 1.0 - 0.2 * smoothstep(0.4, 1.0, length(edge * vec2(1.15, 1.0)) * 1.25);
  // Un peu de grain évite les bandes dans le ciel.
  c += (noiseAt(gl_FragCoord.xy + time) - 0.5) * 0.012;
  gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`;

/** Une passe : un programme qui remplit tout l'écran. */
class Pass {
  private static readonly eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private static readonly plane = new THREE.PlaneGeometry(2, 2);
  private readonly scene = new THREE.Scene();
  readonly material: THREE.ShaderMaterial;

  constructor(fragmentShader: string, uniforms: Record<string, unknown>) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
    });
    const mesh = new THREE.Mesh(Pass.plane, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  set(values: Record<string, unknown>): void {
    for (const [name, value] of Object.entries(values)) if (this.material.uniforms[name]) this.material.uniforms[name].value = value;
  }

  draw(r: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null): void {
    r.setRenderTarget(target);
    r.render(this.scene, Pass.eye);
  }
}

const light = (options: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...options });

/**
 * Image d'une course sur ordinateur. La scène est dessinée en lumière réelle, puis passe par les effets.
 * Le niveau baisse quand l'appareil peine : 3 tout, 2 sans reflets ni flou, 1 sans occlusion ni rayons, 0 couleurs seules.
 */
export class Effects {
  private readonly picture = light({ depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) });
  private readonly shade = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly rays = light();
  private readonly glareA = light();
  private readonly glareB = light();
  private readonly hazeA = light();
  private readonly hazeB = light();
  private readonly shared = { depthMap: this.picture.depthTexture, fromScreen: new THREE.Matrix4(), range: new THREE.Vector2(), pixel: new THREE.Vector2() };
  private readonly occlusion = new Pass(OCCLUSION, { ...this.shared, zoom: 1 });
  private readonly shafts = new Pass(SHAFTS, { ...this.shared, shadowMap: null, shadowMatrix: null, eye: new THREE.Vector3(), toSun: new THREE.Vector3(), sunColor: new THREE.Color(), air: 0 });
  private readonly glare = new Pass(GLARE, { source: null, stride: new THREE.Vector2(), threshold: 0 });
  private readonly final = new Pass(FINAL, {
    ...this.shared, picture: this.picture.texture, occlusion: this.shade.texture, shafts: this.rays.texture, glare: this.glareA.texture, haze: this.hazeA.texture,
    toBefore: new THREE.Matrix4(), carInverse: Array.from({ length: MOVERS }, () => new THREE.Matrix4()), carBefore: Array.from({ length: MOVERS }, () => new THREE.Matrix4()),
    blur: 0, hasOcclusion: 0, hasShafts: 0, contrast: 0, saturation: 1, time: 0,
    occlusionPixel: new THREE.Vector2(), shaftPixel: new THREE.Vector2(), tintLow: new THREE.Vector3(), tintHigh: new THREE.Vector3(),
  });
  /** Point de vue de l'image précédente. */
  private readonly before = new THREE.Matrix4();
  private last: THREE.Scene | null = null;

  private resize(w: number, h: number): void {
    if (this.picture.width === w && this.picture.height === h) return;
    this.picture.setSize(w, h);
    const half = [Math.ceil(w / 2), Math.ceil(h / 2)] as const;
    const quarter = [Math.ceil(w / 4), Math.ceil(h / 4)] as const;
    this.shade.setSize(...half);
    this.rays.setSize(...quarter);
    this.glareA.setSize(...quarter);
    this.glareB.setSize(...quarter);
    for (const t of [this.hazeA, this.hazeB]) t.setSize(Math.ceil(w / 14), Math.ceil(h / 14));
  }

  /** Compile avec les réglages de la vraie image : lumière brute, vers une texture. */
  async compile(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    r.setRenderTarget(this.picture);
    const ready = r.compileAsync(scene, camera);
    r.setRenderTarget(null);
    await ready;
  }

  render(r: THREE.WebGLRenderer, { scene, camera, sun, grade, movers, dt }: Shot, level: number): void {
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    this.resize(size.x, size.y);
    r.setRenderTarget(this.picture);
    r.render(scene, camera);

    const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const fromWorld = view.clone().invert();
    const range = new THREE.Vector2(camera.near, camera.far);
    const pixel = (t: THREE.WebGLRenderTarget) => new THREE.Vector2(1 / t.width, 1 / t.height);

    if (level > 1) {
      this.occlusion.set({ fromScreen: camera.projectionMatrixInverse, range, pixel: pixel(this.picture), zoom: camera.aspect });
      this.occlusion.draw(r, this.shade);
    }
    const shadow = sun.shadow.map?.depthTexture;
    const rays = level > 1 && grade.air > 0 && shadow;
    if (rays) {
      this.shafts.set({
        fromScreen: fromWorld, range, shadowMap: shadow, shadowMatrix: sun.shadow.matrix, eye: camera.position, air: grade.air,
        toSun: sun.position.clone().sub(sun.target.position).normalize(), sunColor: sun.color.clone().multiplyScalar(sun.intensity),
      });
      this.shafts.draw(r, this.rays);
    }
    const spread = pixel(this.glareA);
    const wide = pixel(this.hazeA);
    const blur = (source: THREE.WebGLRenderTarget, x: number, y: number, threshold: number, to: THREE.WebGLRenderTarget) => {
      this.glare.set({ source: source.texture, stride: new THREE.Vector2(x, y), threshold });
      this.glare.draw(r, to);
    };
    blur(this.picture, spread.x * 1.2, 0, 1.6, this.glareB);
    blur(this.glareB, 0, spread.y * 1.2, 0, this.glareA);
    blur(this.glareA, wide.x * 1.4, 0, 0, this.hazeB);
    blur(this.hazeB, 0, wide.y * 1.4, 0, this.hazeA);

    const near = movers.map((m) => ({ m, far: new THREE.Vector3().setFromMatrixPosition(m.matrix).distanceTo(camera.position) })).sort((a, b) => a.far - b.far).slice(0, MOVERS);
    this.final.set({
      fromScreen: fromWorld, range, toBefore: this.before.clone(), contrast: grade.contrast, saturation: grade.saturation, time: (performance.now() % 1000) / 10,
      carInverse: near.map(({ m }) => m.matrix.clone().invert()), carBefore: near.map(({ m }) => m.before),
      blur: level > 2 && dt > 0 && this.last === scene ? Math.min(1, SHUTTER / dt) : 0, hasOcclusion: level > 1 ? 1 : 0, hasShafts: rays ? 1 : 0,
      occlusionPixel: pixel(this.shade), shaftPixel: pixel(this.rays), tintLow: new THREE.Vector3(...grade.shadows), tintHigh: new THREE.Vector3(...grade.lights),
    });
    this.final.draw(r, null);
    this.before.copy(view);
    this.last = scene;
  }
}

/** Couche des objets que la piste peut refléter. Les lampes en font partie, sinon le reflet serait noir. */
export const MIRRORED = 1;

/** Reflet plan : la scène vue de l'autre côté de la piste, dessinée dans une petite texture. */
export class PlanarMirror {
  private readonly target = light({ depthBuffer: true, samples: 2 });
  private readonly camera = new THREE.PerspectiveCamera();
  readonly map = { value: this.target.texture as THREE.Texture | null };
  readonly matrix = { value: new THREE.Matrix4() };
  readonly strength = { value: 0 };
  readonly center = { value: new THREE.Vector3() };

  constructor() {
    this.camera.layers.set(MIRRORED);
  }

  /** `at` et `up` : un point de la piste sous la voiture, et la direction du haut à cet endroit. */
  film(r: THREE.WebGLRenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera, at: THREE.Vector3, up: THREE.Vector3): void {
    const size = r.getDrawingBufferSize(new THREE.Vector2()).multiplyScalar(0.4).ceil();
    if (this.target.width !== size.x || this.target.height !== size.y) this.target.setSize(size.x, size.y);
    eye.updateMatrixWorld();
    const flip = (v: THREE.Vector3) => v.reflect(up);
    const { camera } = this;
    camera.position.copy(flip(eye.position.clone().sub(at)).add(at));
    const ahead = flip(new THREE.Vector3(0, 0, -1).transformDirection(eye.matrixWorld));
    camera.up.copy(flip(new THREE.Vector3(0, 1, 0).transformDirection(eye.matrixWorld)));
    camera.lookAt(camera.position.clone().add(ahead));
    Object.assign(camera, { fov: eye.fov, aspect: eye.aspect, near: 4, far: 1200 });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.matrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    this.center.value.copy(at);

    const [shadows, strength] = [r.shadowMap.autoUpdate, this.strength.value];
    const alpha = r.getClearAlpha();
    r.shadowMap.autoUpdate = false;
    // La piste ne peut pas se refléter elle-même.
    this.strength.value = 0;
    this.map.value = null;
    r.setRenderTarget(this.target);
    r.setClearAlpha(0);
    r.render(scene, camera);
    r.setClearAlpha(alpha);
    r.setRenderTarget(null);
    r.shadowMap.autoUpdate = shadows;
    this.strength.value = strength;
    this.map.value = this.target.texture;
  }

  dispose(): void {
    this.target.dispose();
  }
}
