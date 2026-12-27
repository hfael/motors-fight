import * as THREE from 'three';
import { edgeAt } from '../core/pits';
import { placeVenue, type Zone } from '../core/scenery';
import { heightAt, terrainOf } from '../core/terrain';
import { beside, nearestOnTrack, shapeAt, trackLength } from '../core/track';
import type { CarState, Point, Track } from '../core/types';
import { merge, part } from './parts';
import { QUALITY } from './quality';
import { filmStage, showSnap, snapStage } from './stage';
import { banner } from './textures';

/** Taille d'un écran géant, au format 16/9 : environ 17 mètres de large. */
const WIDTH = 210;
const HEIGHT = 118;
/** Résolution de l'image filmée. */
const PIXELS: [number, number] = [512, 288];
/** La même sur téléphone. */
const SNAP: [number, number] = [384, 216];
/** Au-delà, l'écran est trop petit pour qu'on voie l'image bouger : elle reste figée. */
const VISIBLE = 3600;
/** Hauteur du pied des écrans : sur le toit des tribunes, et au-dessus de l'enseigne des stands. */
const STAND_ROOF = 138;
const PIT_ROOF = 98;
/** Durée d'un plan, en secondes. */
const SHOT = [5, 8] as const;

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Cadre, pieds et dos de l'écran. L'origine est au niveau du toit, l'image regarde vers +z. */
function frameModel(): THREE.BufferGeometry {
  const middle = 12 + HEIGHT / 2;
  return merge([
    part(box(WIDTH + 8, HEIGHT + 8, 7), 0x15181c, 0, middle, -4.2),
    part(box(WIDTH + 8, 3, 12), 0x2b3036, 0, 12 + HEIGHT + 5, -1),
    ...[-1, 1].flatMap((side) => [
      part(box(5, 36, 5), 0x4e5860, side * WIDTH * 0.36, -4, -5),
      part(box(4, HEIGHT, 4), 0x4e5860, side * WIDTH * 0.3, HEIGHT * 0.42, -22, [1, 1, 1], [0.42, 0, 0]),
    ]),
  ]);
}

/** Bandeau de télévision, posé par-dessus l'image. */
class Caption {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private shown = '';

  constructor() {
    [this.canvas.width, this.canvas.height] = PIXELS;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, toneMapped: false }));
    quad.position.z = -1;
    this.scene.add(quad);
  }

  write(place: number, name: string, color: number): void {
    const state = `${place}/${name}/${color}`;
    if (state === this.shown) return;
    this.shown = state;
    const c = this.canvas.getContext('2d')!;
    const [w, h] = PIXELS;
    c.clearRect(0, 0, w, h);
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    c.fillStyle = '#d8232a';
    c.fillRect(18, 16, 128, 30);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(33, 31, 6, 0, Math.PI * 2);
    c.fill();
    c.font = 'bold 18px Arial, sans-serif';
    c.fillText('EN DIRECT', 45, 32);
    c.fillStyle = 'rgba(12, 15, 20, 0.86)';
    c.fillRect(18, h - 64, 300, 46);
    c.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    c.fillRect(18, h - 64, 62, 46);
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#0c0f14';
    c.lineWidth = 5;
    c.textAlign = 'center';
    c.font = 'bold 32px Arial, sans-serif';
    c.strokeText(String(place), 49, h - 40);
    c.fillText(String(place), 49, h - 40);
    c.textAlign = 'left';
    c.font = 'bold 27px Arial, sans-serif';
    c.fillText(name, 94, h - 40, 214);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    const quad = this.scene.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.Material>;
    quad.geometry.dispose();
    quad.material.dispose();
  }
}

/** Ce que la réalisation sait de chaque voiture. */
export interface OnAir {
  name: string;
  color: number;
}

type Shot = 'roadside' | 'helicopter' | 'ahead';

/** Écrans géants autour du circuit. Tous montrent la même image, filmée en direct par des caméras de télévision. */
export class GiantScreens {
  private readonly target = new THREE.WebGLRenderTarget(...PIXELS, { type: QUALITY.simple ? THREE.UnsignedByteType : THREE.HalfFloatType, samples: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  /** Sur téléphone, l'image est copiée de l'écran au lieu d'être filmée à part. */
  private readonly snap = QUALITY.simple ? new THREE.FramebufferTexture(...SNAP) : null;
  private readonly glass: THREE.InstancedMesh;
  private readonly places: { position: THREE.Vector3; facing: THREE.Vector3 }[] = [];
  private readonly camera = new THREE.PerspectiveCamera(30, 16 / 9, 4, 16000);
  private readonly caption = new Caption();
  private readonly length: number;
  private shot: Shot = 'helicopter';
  private subject = 0;
  /** Temps restant avant de changer de plan. */
  private left = 0;
  /** Emplacement de la caméra au bord de la piste. */
  private readonly stand = new THREE.Vector3();
  private side = 1;

  constructor(private readonly scene: THREE.Scene, private readonly track: Track, private readonly cast: OnAir[]) {
    this.length = trackLength(track);
    this.target.texture.anisotropy = 8;
    const spots = this.place();
    const frames = new THREE.InstancedMesh(frameModel(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true }), spots.length);
    this.glass = new THREE.InstancedMesh(new THREE.PlaneGeometry(WIDTH, HEIGHT).translate(0, 12 + HEIGHT / 2, 0), this.picture(), spots.length);
    spots.forEach((matrix, i) => {
      frames.setMatrixAt(i, matrix);
      this.glass.setMatrixAt(i, matrix);
      this.places.push({
        position: new THREE.Vector3(0, 12 + HEIGHT / 2, 0).applyMatrix4(matrix),
        facing: new THREE.Vector3(0, 0, 1).transformDirection(matrix),
      });
    });
    frames.castShadow = true;
    // Au dos, le nom du jeu : on le voit en s'éloignant.
    const back = new THREE.InstancedMesh(new THREE.PlaneGeometry(WIDTH, WIDTH / 8).rotateY(Math.PI).translate(0, 12 + HEIGHT / 2, -8.2), new THREE.MeshStandardMaterial({ map: banner('MOTORS FIGHT'), roughness: 0.6 }), spots.length);
    spots.forEach((matrix, i) => back.setMatrixAt(i, matrix));
    scene.add(frames, this.glass, back);
  }

  private picture(): THREE.Material {
    if (this.snap) return showSnap(new THREE.MeshBasicMaterial(), this.snap);
    return new THREE.MeshBasicMaterial({ map: this.target.texture });
  }

  /** Un écran sur le toit de chaque tribune et un sur les stands, tournés vers les voitures qui arrivent. */
  private place(): THREE.Matrix4[] {
    const { stands, paddock } = placeVenue(this.track);
    const { zones } = terrainOf(this.track);
    const on = (zone: Zone, roof: number, x: number, z: number): THREE.Matrix4 => {
      const { heading } = shapeAt(this.track, nearestOnTrack(this.track, zone).progress * this.length);
      // 1 si le grand côté du terrain va dans le sens de la course, -1 sinon.
      const way = Math.cos(heading - zone.angle) < 0 ? -1 : 1;
      return new THREE.Matrix4().makeRotationY(-zone.angle).setPosition(zone.x, zones.get(zone) ?? 0, zone.y)
        .multiply(new THREE.Matrix4().makeRotationY(-way * 0.8).setPosition(way * x, roof, z));
    };
    return [
      ...stands.map((zone) => on(zone, STAND_ROOF, zone.length / 2 - 70, 20)),
      ...paddock.map((zone) => on(zone, PIT_ROOF, Math.min(260, zone.length / 2 - 120), zone.depth / 2 - 45)),
    ];
  }

  /** Vrai si le joueur voit au moins un écran. */
  private seen(camera: THREE.PerspectiveCamera): boolean {
    camera.updateMatrixWorld();
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return this.places.some(({ position, facing }) => {
      const way = camera.position.clone().sub(position);
      return way.length() < VISIBLE && way.dot(facing) > 0 && view.intersectsSphere(new THREE.Sphere(position, WIDTH * 0.57));
    });
  }

  /** Fait avancer la réalisation. `order` : indices des voitures, de la première à la dernière. */
  update(states: CarState[], order: number[], dt: number): void {
    this.left -= dt;
    if (this.left <= 0 || !states[this.subject]) this.cut(states, order);
    const car = states[this.subject];
    const at = new THREE.Vector3(car.x, heightAt(this.track, car) + 9, car.y);
    const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
    /** Point fixe par rapport à la voiture : devant, à droite, au-dessus. */
    const near = (ahead: number, right: number, up: number) => new THREE.Vector3(at.x + cos * ahead - sin * right, at.y + up, at.z + sin * ahead + cos * right);
    if (this.shot === 'roadside') {
      this.camera.position.copy(this.stand);
      const distance = this.stand.distanceTo(at);
      // Le cadreur zoome pour garder la voiture à la même taille.
      this.camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(38 / distance)), 5, 55);
      if (distance > 900) this.left = 0;
    } else {
      this.camera.position.copy(this.shot === 'helicopter' ? near(-230, this.side * 130, 150) : near(105, this.side * 26, 14));
      this.camera.fov = this.shot === 'helicopter' ? 30 : 42;
      const floor = heightAt(this.track, { x: this.camera.position.x, y: this.camera.position.z }) + 12;
      this.camera.position.y = Math.max(this.camera.position.y, floor);
    }
    this.camera.lookAt(at);
    this.camera.updateProjectionMatrix();
    const { name, color } = this.cast[this.subject];
    this.caption.write(order.indexOf(this.subject) + 1, name, color);
  }

  /** Change de voiture et de point de vue : la tête, une bagarre ou le joueur. */
  private cut(states: CarState[], order: number[]): void {
    const chance = Math.random();
    if (chance < 0.35) this.subject = order[0];
    else if (chance < 0.65) this.subject = 0;
    else {
      const gap = (i: number) => Math.hypot(states[order[i]].x - states[order[i + 1]].x, states[order[i]].y - states[order[i + 1]].y);
      const duels = Array.from({ length: order.length - 1 }, (_, i) => i).sort((a, b) => gap(a) - gap(b));
      this.subject = order[duels[0] ?? 0];
    }
    const others = (['roadside', 'roadside', 'helicopter', 'ahead'] as const).filter((shot) => shot !== this.shot || shot === 'roadside');
    this.shot = others[Math.floor(Math.random() * others.length)];
    this.left = SHOT[0] + Math.random() * (SHOT[1] - SHOT[0]);
    this.side = Math.random() < 0.5 ? -1 : 1;
    if (this.shot === 'roadside') this.stand.copy(this.roadside(states[this.subject]));
  }

  /** Caméra posée derrière les glissières, un peu plus loin que la voiture. */
  private roadside(car: CarState): THREE.Vector3 {
    const speed = Math.hypot(car.vx, car.vy);
    const s = shapeAt(this.track, nearestOnTrack(this.track, car).progress * this.length + 260 + speed * 1.1);
    if (Math.abs(s.bend) > 0.05) this.side = -Math.sign(s.bend);
    const p: Point = beside(s, this.side * (edgeAt(this.track, nearestOnTrack(this.track, s).progress * this.length, this.side) + 5));
    return new THREE.Vector3(p.x, heightAt(this.track, p) + 30, p.y);
  }

  /** Filme une image, seulement si un écran se voit. À appeler quelques fois par seconde. */
  film(viewer: THREE.PerspectiveCamera, sky?: THREE.Object3D): void {
    if (!this.seen(viewer)) return;
    const before = sky?.position.clone();
    sky?.position.set(this.camera.position.x, this.camera.position.y - 46, this.camera.position.z);
    // Une image ne peut pas se filmer elle-même : les écrans vus à l'image sont éteints.
    this.glass.visible = false;
    if (this.snap) snapStage(this.scene, this.camera, this.snap, this.caption);
    else filmStage(this.scene, this.camera, this.target, this.caption);
    this.glass.visible = true;
    if (sky && before) sky.position.copy(before);
  }

  dispose(): void {
    this.target.dispose();
    this.snap?.dispose();
    this.caption.dispose();
  }
}
