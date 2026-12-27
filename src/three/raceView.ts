import * as THREE from 'three';
import { boxAt, pitZone } from '../core/pitStop';
import { pitsOf } from '../core/pits';
import { themeOf } from '../core/scenery';
import { heightAt } from '../core/terrain';
import type { CarSetup, CarState, Point, Track } from '../core/types';
import { createCar, PLANS } from './cars';
import { Cockpit, type Dash } from './cockpit';
import { MIRRORED, PlanarMirror, type Mover } from './effects';
import { Flames } from './flames';
import { LOOKS } from './looks';
import { DAY, type Mood } from './mood';
import { addCarLights } from './night';
import { Particles } from './particles';
import { createPitCrew, type PitCrew } from './pitCrew';
import { QUALITY } from './quality';
import { simplifyCar, simplifyWorld } from './simplify';
import { addScatter } from './scatter';
import { GiantScreens } from './screens';
import { compileStage, disposeScene, effectLevel, environment, filmStage, openAir, renderStage, showSnap, skyLight, snapStage, strained } from './stage';
import { texturedWorld, translucentPlants } from './surfaces';
import { photo } from './textures';
import { lightOf, useLight } from './tone';
import { Trails } from './trails';
import { buildWorld } from './world';

const WHEEL_RADIUS = 4.25;
/** Épaisseur du bitume au-dessus du terrain, comme dans world.ts. */
const ROAD_LIFT = 1;
/** Combinaisons, une couleur par équipe. */
const CREW_COLORS = [0xc8322b, 0x2f6fa8, 0xe0a92e, 0x3c7d55];

interface CarView {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  front: THREE.Object3D[];
  heading: number;
  steer: number;
  flames: Flames;
  crew: PitCrew | null;
  /** Emplacement où l'équipe se tient, compté depuis la ligne de départ. */
  crewBox: number;
  /** Temps écoulé depuis que la voiture est libérée. */
  freeFor: number;
  /** Place de la voiture sur cette image et la précédente, pour le flou de mouvement. */
  mover: Mover;
}

/** Arrêt aux stands d'une voiture : avancement du changement de pneus, et emplacement prévu s'il est connu. */
export interface PitView {
  progress: number;
  box: number | null;
}

/** L'équipe attend cette distance devant la voiture, et reste un moment après son départ. */
const CREW_AHEAD = 190;
const CREW_STAYS = 3;
/** Part de la lumière du ciel calculé dans l'éclairage général. */
const SKY_SHINE = 0.34;
/** Sur téléphone : au-delà, une voiture n'a plus d'ombre. */
const CAR_SHADOW = 350;

export function addLights(scene: THREE.Scene, shadowRange: number, { sun: { from, color, intensity }, fill, shine }: Mood = DAY): THREE.DirectionalLight {
  // Reflets sur la peinture et les vitres.
  scene.environment = environment();
  scene.environmentIntensity = shine;
  scene.add(new THREE.HemisphereLight(fill.sky, fill.ground, fill.intensity));
  const sun = new THREE.DirectionalLight(color, intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(QUALITY.shadowMap, QUALITY.shadowMap);
  Object.assign(sun.shadow.camera, { left: -shadowRange, right: shadowRange, top: shadowRange, bottom: -shadowRange, near: 50, far: 2600 });
  sun.shadow.normalBias = 1.2;
  sun.position.set(...from);
  scene.add(sun, sun.target);
  return sun;
}

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Vue 3D d'une course : le circuit, les voitures et la caméra derrière la première voiture. */
export class RaceView {
  private readonly scene: THREE.Scene;
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 4, 16000);
  private readonly mood: Mood;
  private readonly sun: THREE.DirectionalLight;
  private readonly cars: CarView[];
  private readonly sky: THREE.Object3D | undefined;
  private cameraHeading: number | null = null;
  private cameraHeight = 0;
  private aimHeight = 0;
  /** Pendant le changement de pneus, la caméra tourne sur le côté : 0 derrière la voiture, 1 sur le côté. */
  private orbit = 0;
  /** Habitacle de la première voiture, construit à la première utilisation. */
  private cockpit: Cockpit | null = null;
  /** Vue du pilote. La caméra ressort pendant le changement de pneus, pour montrer l'équipe. */
  inside = false;
  private dash: Dash = { kmh: 0, rpm: 0, gear: 1 };
  /** Ce que voit le rétroviseur, filmé une image sur quatre. */
  private readonly mirror = new THREE.PerspectiveCamera(26, 2.5 / 0.66, 4, 16000);
  private reflection: THREE.WebGLRenderTarget | null = null;
  /** Le même sur téléphone, copié de l'écran. */
  private readonly snap = QUALITY.simple ? new THREE.FramebufferTexture(288, 76) : null;
  private frame = 0;
  /** Décor à masquer au loin, sur téléphone : ses carreaux et le rayon d'un objet. */
  private readonly distant: { mesh: THREE.InstancedMesh; size: number }[] = [];
  private readonly screens: GiantScreens;
  /** Voitures de la première à la dernière, pour la réalisation des écrans géants. */
  order: number[];
  /** Regard du pilote vers la sortie du virage, en radians. */
  private glance = 0;

  /** Reflets de la piste, lumière du ciel et durée de l'image : pour les effets de l'ordinateur. */
  private readonly mirrored = QUALITY.simple ? null : new PlanarMirror();
  private readonly daylight: THREE.Texture | null = null;
  private readonly particles: Particles;
  private readonly trails: Trails;
  /** Herbe et cailloux semés autour de la caméra. */
  private readonly sown: THREE.Mesh[] = [];
  private spent = 0;

  constructor(private readonly track: Track, private readonly setups: CarSetup[], names: string[] = []) {
    this.scene = buildWorld(track, this.mirrored ?? undefined);
    this.sky = this.scene.getObjectByName('sky');
    if (QUALITY.reach < Infinity) this.listDistant();
    if (QUALITY.simple) simplifyWorld(this.scene);
    translucentPlants(this.scene);
    const look = LOOKS[themeOf(track)];
    this.mood = look.mood ?? DAY;
    this.sun = addLights(this.scene, QUALITY.shadowRange, this.mood);
    const [r, g, b] = look.soil.to.map((x, i) => x * (look.ground === 'grass' ? [0.3, 0.33, 0.16][i] : [0.6, 0.52, 0.42][i]));
    if (!QUALITY.simple) {
      texturedWorld(this.scene);
      this.sown = addScatter(this.scene, track, look);
      useLight(this.scene);
      // Le ciel en photo éclaire la scène dès qu'il est chargé, ce qui est le cas après l'écran d'accueil.
      if (this.sky && (look.mood || photo('sky').image)) this.daylight = skyLight(this.sky, lightOf(new THREE.Color(r, g, b)).multiplyScalar(0.5));
      if (this.daylight) {
        this.scene.environment = this.daylight;
        this.scene.environmentIntensity = SKY_SHINE;
        for (const o of this.scene.children) if (o instanceof THREE.HemisphereLight) o.intensity *= 1.15;
      }
    }
    this.particles = new Particles(QUALITY.puffs, QUALITY.simple);
    this.trails = new Trails(track, this.particles, new THREE.Color(0.5, 0.42, 0.31).lerp(new THREE.Color(r, g, b), 0.35), this.mood.wet);
    this.scene.add(this.particles.points);
    this.order = setups.map((_, i) => i);
    this.screens = new GiantScreens(this.scene, track, setups.map(({ color }, i) => ({ name: names[i] ?? '', color })));
    this.cars = setups.map((setup, i) => {
      // Les adversaires sont dessinés plus simplement : à douze, l'image reste fluide.
      const group = createCar(setup, i === 0 ? QUALITY.player : QUALITY.rivals);
      group.rotation.order = 'YZX';
      // Les carrosseries reflètent le ciel et la route, pas la lumière du garage.
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) Object.assign(o.material, { envMap: this.daylight ?? openAir(this.mood), envMapIntensity: this.daylight ? 0.42 : 0.95 });
      });
      if (QUALITY.simple) simplifyCar(group, i > 0);
      const find = (name: string) => group.getObjectByName(`wheel-${name}`);
      const front = [find('fl'), find('fr')].filter((w) => w !== undefined);
      const wheels = [...front, find('rl'), find('rr')].filter((w) => w !== undefined);
      const flames = new Flames(group.userData.exhausts as THREE.Vector3[]);
      group.add(flames.mesh);
      if (this.mood.night) addCarLights(group, i === 0);
      this.scene.add(group);
      if (!QUALITY.simple) useLight(group);
      return { group, wheels, front, heading: 0, steer: 0, flames, crew: null, crewBox: 0, freeFor: 0, mover: { matrix: group.matrixWorld, before: new THREE.Matrix4() } };
    });
    if (this.mirrored) this.chooseMirrored();
  }

  update(states: CarState[], dt: number, pits: PitView[] = []): void {
    this.spent = dt;
    states.forEach((state, i) => {
      const view = this.cars[i];
      view.mover.before.copy(view.group.matrixWorld);
      const speed = state.vx * Math.cos(state.heading) + state.vy * Math.sin(state.heading);
      this.settle(view.group, state);
      if (pits[i]) this.service(view, state, pits[i], dt);
      // Le braquage se déduit de la rotation de la voiture, y compris pour les adversaires.
      const rate = dt > 0 ? turn(view.heading, state.heading) / dt : 0;
      view.heading = state.heading;
      view.steer += (Math.max(-0.5, Math.min(0.5, rate * 0.25)) - view.steer) * Math.min(1, dt * 12);
      view.flames.update(dt);
      for (const w of view.wheels) w.rotation.z -= (speed * dt) / WHEEL_RADIUS;
      for (const w of view.front) w.rotation.y = -view.steer;
    });
    const served = pits[0] !== undefined && pits[0].progress > 0 && pits[0].progress < 0.9;
    this.orbit += (Number(served) - this.orbit) * (1 - Math.exp(-3.5 * dt));
    this.follow(states[0], dt);
    const driving = this.inside && !served;
    if (driving) this.drive(states[0], dt);
    if (this.cockpit) this.cockpit.group.visible = driving;
    const strut = this.cars[0].group.getObjectByName('halo-strut');
    if (strut) strut.visible = !driving;
    this.trails.update(states, this.camera.position, dt);
    this.particles.update(dt);
    this.screens.update(states, this.order, dt);
    // Quelques images par seconde suffisent, et jamais en même temps que le rétroviseur.
    if (this.distant.length > 0 && this.frame % 6 === 0) this.hideDistant();
    if (this.frame % QUALITY.filmEvery === 1) this.screens.film(this.camera, this.sky);
    this.frame++;
    this.draw();
    this.spent = 0;
  }

  /** Place à l'écran du toit de la voiture i, de 0 à 1 depuis le coin en haut à gauche, et distance. null si elle est derrière la caméra. */
  locate(i: number): { x: number; y: number; distance: number } | null {
    const { position } = this.cars[i].group;
    const distance = this.camera.position.distanceTo(position);
    const p = position.clone().setY(position.y + 24).project(this.camera);
    return p.z > 1 ? null : { x: (p.x + 1) / 2, y: (1 - p.y) / 2, distance };
  }

  /** La piste reflète ce qui dépasse du sol : voitures, tribunes, arbres et glissières, pas l'herbe ni le ciel, déjà dans la lumière. */
  private chooseMirrored(): void {
    this.scene.traverse((o) => {
      if (o instanceof THREE.Light) o.layers.enable(MIRRORED);
      if (!(o instanceof THREE.InstancedMesh)) return;
      o.geometry.computeBoundingBox();
      if (o.geometry.boundingBox!.max.y > 12 && o.castShadow) o.layers.enable(MIRRORED);
    });
    for (const { group } of this.cars) group.traverse((o) => o.layers.enable(MIRRORED));
  }

  private draw(): void {
    if (QUALITY.simple) return renderStage(this.scene, this.camera);
    const { group } = this.cars[0];
    const mirrored = this.mirrored!;
    mirrored.strength.value = effectLevel() > 2 ? 1 : 0;
    for (const mesh of this.sown) mesh.visible = effectLevel() > 0;
    const movers = this.cars.map(({ mover }) => mover);
    renderStage(this.scene, this.camera, { sun: this.sun, grade: this.mood.grade, movers, dt: this.spent }, (r) => {
      group.updateMatrixWorld();
      mirrored.film(r, this.scene, this.camera, group.position, new THREE.Vector3(0, 1, 0).transformDirection(group.matrixWorld));
    });
  }

  private listDistant(): void {
    this.scene.traverse((mesh) => {
      if (!(mesh instanceof THREE.InstancedMesh)) return;
      mesh.geometry.computeBoundingSphere();
      mesh.computeBoundingSphere();
      this.distant.push({ mesh, size: mesh.geometry.boundingSphere!.radius });
    });
  }

  /** Masque ce qui est trop loin pour se voir sur un petit écran, et les ombres des voitures éloignées. */
  private hideDistant(): void {
    const eye = this.camera.position;
    const reach = strained() ? QUALITY.shortReach : QUALITY.reach;
    for (const { mesh, size } of this.distant) {
      const { center, radius } = mesh.boundingSphere!;
      mesh.visible = center.distanceTo(eye) - radius < size * reach;
    }
    for (const { group } of this.cars) {
      const casts = group.position.distanceTo(eye) < CAR_SHADOW;
      if (group.userData.casts === casts) continue;
      group.userData.casts = casts;
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.userData.casts ??= o.castShadow;
        o.castShadow = casts && o.userData.casts;
      });
    }
  }

  /** Prépare les programmes graphiques avant la première image, pour que la course ne se fige pas au départ. */
  async prepare(states: CarState[]): Promise<void> {
    states.forEach((state, i) => this.settle(this.cars[i].group, state));
    this.follow(states[0], 0);
    await compileStage(this.scene, this.camera);
  }

  /** Vitesse, régime et rapport affichés dans l'habitacle. */
  setDash(dash: Dash): void {
    this.dash = dash;
  }

  /** Place la caméra derrière le volant. */
  private drive(car: CarState, dt: number): void {
    const { group, steer } = this.cars[0];
    if (!this.cockpit) {
      const { model } = this.setups[0];
      this.cockpit = new Cockpit(this.setups[0], model === 'monoplace' ? null : PLANS[model]);
      group.add(this.cockpit.group);
      this.reflection = new THREE.WebGLRenderTarget(384, 101, { samples: 2, type: QUALITY.simple ? THREE.UnsignedByteType : THREE.HalfFloatType });
      // Un miroir inverse la gauche et la droite.
      Object.assign(this.reflection.texture, { colorSpace: THREE.NoColorSpace, wrapS: THREE.RepeatWrapping });
      this.reflection.texture.repeat.x = -1;
      this.cockpit.reflection.map = this.reflection.texture;
      if (this.snap) {
        this.snap.wrapS = THREE.RepeatWrapping;
        this.snap.repeat.x = -1;
        showSnap(this.cockpit.reflection, this.snap);
      }
    }
    this.cockpit.update(steer, this.dash);
    const speed = Math.hypot(car.vx, car.vy);
    this.glance += (steer * 0.45 - this.glance) * (1 - Math.exp(-6 * dt));
    group.updateMatrixWorld();
    const { eye } = this.cockpit;
    this.camera.position.copy(eye).applyMatrix4(group.matrixWorld);
    // Le pilote regarde un peu vers le bas, assez pour voir ses mains et ses instruments.
    const ahead = new THREE.Vector3(eye.x + 100 * Math.cos(this.glance), eye.y - 12, eye.z + 100 * Math.sin(this.glance));
    this.camera.up.set(0, 1, 0).transformDirection(group.matrixWorld);
    this.camera.lookAt(ahead.applyMatrix4(group.matrixWorld));
    this.camera.up.set(0, 1, 0);
    if (this.reflection && this.frame % QUALITY.mirrorEvery === 3) {
      this.mirror.position.copy(new THREE.Vector3(-26, 15, 0).applyMatrix4(group.matrixWorld));
      this.mirror.lookAt(new THREE.Vector3(-126, 7, 0).applyMatrix4(group.matrixWorld));
      group.visible = false;
      this.sky?.position.set(this.mirror.position.x, this.mirror.position.y - 46, this.mirror.position.z);
      if (this.snap) snapStage(this.scene, this.mirror, this.snap);
      else filmStage(this.scene, this.mirror, this.reflection);
      group.visible = true;
    }
    this.sky?.position.set(this.camera.position.x, this.camera.position.y - 46, this.camera.position.z);
    this.camera.fov = 66 + speed * 0.012;
    this.camera.near = 1.2;
    this.camera.updateProjectionMatrix();
  }

  /** Redessine sans rien faire avancer, pendant une pause. */
  redraw(): void {
    this.draw();
  }

  /** L'équipe sort quand la voiture entre dans les stands, change les pneus, puis rentre au garage. */
  private service(view: CarView, state: CarState, { progress, box }: PitView, dt: number): void {
    const { zone, from } = pitZone(this.track, state);
    const waiting = progress === 0 && (zone === 'limited' || zone === 'box');
    view.freeFor = progress === 1 ? view.freeFor + dt : 0;
    if (view.crew && (progress === 1 ? view.freeFor > CREW_STAYS : progress === 0 && !waiting)) {
      view.crew.remove();
      view.crew = null;
    }
    if (!view.crew && (waiting || (progress > 0 && progress < 1))) {
      view.crew = createPitCrew(view.group, CREW_COLORS[this.cars.indexOf(view) % CREW_COLORS.length]);
      this.scene.add(view.crew.group);
      view.crewBox = Infinity;
    }
    if (!view.crew) return;
    // Le pilote s'arrête où il veut : si l'emplacement est dépassé, l'équipe va au suivant.
    const late = from > view.crewBox + 60;
    const spot = progress > 0 ? from : (box ?? (late || view.crewBox === Infinity ? from + CREW_AHEAD : view.crewBox));
    const target = progress === 1 ? null : boxAt(this.track, spot);
    if (target && target.from !== view.crewBox) {
      const place = new THREE.Object3D();
      place.rotation.order = 'YZX';
      this.settle(place, { ...target, vx: 0, vy: 0 });
      view.crew.place(place);
      view.crewBox = target.from;
    }
    view.crew.pose(progress);
  }

  /** Retour d'échappement de la voiture i, de 0 (petit) à 1 (gros). */
  flame(i: number, size: number): void {
    this.trails.backfire(this.cars[i].group, size);
    this.cars[i].flames.fire(size);
  }

  /** Pose la voiture sur le sol, inclinée selon la pente et le dévers. */
  private settle(group: THREE.Object3D, { x, y, heading }: CarState): void {
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const ground = (forward: number, right: number) => heightAt(this.track, { x: x + cos * forward - sin * right, y: y + sin * forward + cos * right });
    const [front, back, right, left] = [ground(17, 0), ground(-17, 0), ground(0, 11), ground(0, -11)];
    group.position.set(x, (front + back) / 2 + ROAD_LIFT, y);
    group.rotation.set(-Math.atan2(right - left, 22), -heading, Math.atan2(front - back, 34));
  }

  private follow(car: CarState, dt: number): void {
    const first = this.cameraHeading === null;
    this.cameraHeading ??= car.heading;
    this.cameraHeading += turn(this.cameraHeading, car.heading) * (1 - Math.exp(-5 * dt));
    const speed = Math.hypot(car.vx, car.vy);
    // Du côté du muret, pour voir les mécaniciens devant les garages.
    const heading = this.cameraHeading + pitsOf(this.track).side * 0.95 * this.orbit;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const back = 118 + speed * 0.04 - 16 * this.orbit;
    const lead = 90 * (1 - this.orbit);
    const eye: Point = { x: car.x - cos * back, y: car.y - sin * back };
    const aim: Point = { x: car.x + cos * lead, y: car.y + sin * lead };
    const base = heightAt(this.track, car);
    // La caméra suit le relief en douceur, sans jamais passer sous une bosse.
    const eyeHeight = Math.max(base + 46, heightAt(this.track, eye) + 34);
    const aimHeight = (base + heightAt(this.track, aim)) / 2 + 14 - 8 * this.orbit;
    const ease = first ? 1 : 1 - Math.exp(-9 * dt);
    this.cameraHeight = Math.max(this.cameraHeight + (eyeHeight - this.cameraHeight) * ease, heightAt(this.track, eye) + 22);
    this.aimHeight += (aimHeight - this.aimHeight) * ease;
    this.camera.position.set(eye.x, this.cameraHeight, eye.y);
    this.camera.lookAt(aim.x, this.aimHeight, aim.y);
    this.sky?.position.set(eye.x, this.cameraHeight - 46, eye.y);
    this.camera.fov = 60 + speed * 0.028;
    this.camera.near = 4;
    this.camera.updateProjectionMatrix();
    // L'ombre suit la voiture, un peu en avant.
    this.sun.target.position.set(car.x + cos * 300, base, car.y + sin * 300);
    this.sun.position.copy(this.sun.target.position).add(new THREE.Vector3(...this.mood.sun.from));
  }

  dispose(): void {
    this.cockpit?.dispose();
    this.reflection?.dispose();
    this.snap?.dispose();
    this.mirrored?.dispose();
    for (const mesh of this.sown) mesh.userData.release();
    this.daylight?.dispose();
    this.screens.dispose();
    disposeScene(this.scene);
  }
}
