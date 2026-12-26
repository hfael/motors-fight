import * as THREE from 'three';
import { heightAt } from '../core/terrain';
import type { CarSetup, CarState, Point, Track } from '../core/types';
import { createCar } from './cars';
import { Flames } from './flames';
import { disposeScene, environment, openAir, renderStage } from './stage';
import { buildWorld } from './world';

const WHEEL_RADIUS = 4.25;
/** Épaisseur du bitume au-dessus du terrain, comme dans world.ts. */
const ROAD_LIFT = 1;
const SUN = new THREE.Vector3(-420, 760, -340);

interface CarView {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  front: THREE.Object3D[];
  heading: number;
  steer: number;
  flames: Flames;
}

export function addLights(scene: THREE.Scene, shadowRange: number): THREE.DirectionalLight {
  // Reflets sur la peinture et les vitres.
  scene.environment = environment();
  scene.environmentIntensity = 0.45;
  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x77704f, 1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -shadowRange, right: shadowRange, top: shadowRange, bottom: -shadowRange, near: 50, far: 2600 });
  sun.shadow.normalBias = 1.2;
  sun.position.copy(SUN);
  scene.add(sun, sun.target);
  return sun;
}

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Vue 3D d'une course : le circuit, les voitures et la caméra derrière la première voiture. */
export class RaceView {
  private readonly scene: THREE.Scene;
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 4, 16000);
  private readonly sun: THREE.DirectionalLight;
  private readonly cars: CarView[];
  private readonly sky: THREE.Object3D | undefined;
  private cameraHeading: number | null = null;
  private cameraHeight = 0;
  private aimHeight = 0;

  constructor(private readonly track: Track, setups: CarSetup[]) {
    this.scene = buildWorld(track);
    this.sky = this.scene.getObjectByName('sky');
    this.sun = addLights(this.scene, 700);
    this.cars = setups.map((setup) => {
      const group = createCar(setup);
      group.rotation.order = 'YZX';
      // Les carrosseries reflètent le ciel et la route, pas la lumière du garage.
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) Object.assign(o.material, { envMap: openAir(), envMapIntensity: 0.95 });
      });
      const find = (name: string) => group.getObjectByName(`wheel-${name}`);
      const front = [find('fl'), find('fr')].filter((w) => w !== undefined);
      const wheels = [...front, find('rl'), find('rr')].filter((w) => w !== undefined);
      const flames = new Flames(group.userData.exhausts as THREE.Vector3[]);
      group.add(flames.mesh);
      this.scene.add(group);
      return { group, wheels, front, heading: 0, steer: 0, flames };
    });
  }

  update(states: CarState[], dt: number): void {
    states.forEach((state, i) => {
      const view = this.cars[i];
      const speed = state.vx * Math.cos(state.heading) + state.vy * Math.sin(state.heading);
      this.settle(view.group, state);
      // Le braquage se déduit de la rotation de la voiture, y compris pour les adversaires.
      const rate = dt > 0 ? turn(view.heading, state.heading) / dt : 0;
      view.heading = state.heading;
      view.steer += (Math.max(-0.5, Math.min(0.5, rate * 0.25)) - view.steer) * Math.min(1, dt * 12);
      view.flames.update(dt);
      for (const w of view.wheels) w.rotation.z -= (speed * dt) / WHEEL_RADIUS;
      for (const w of view.front) w.rotation.y = -view.steer;
    });
    this.follow(states[0], dt);
    renderStage(this.scene, this.camera);
  }

  /** Retour d'échappement de la voiture i, de 0 (petit) à 1 (gros). */
  flame(i: number, size: number): void {
    this.cars[i].flames.fire(size);
  }

  /** Pose la voiture sur le sol, inclinée selon la pente et le dévers. */
  private settle(group: THREE.Group, { x, y, heading }: CarState): void {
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
    const cos = Math.cos(this.cameraHeading);
    const sin = Math.sin(this.cameraHeading);
    const back = 118 + speed * 0.04;
    const eye: Point = { x: car.x - cos * back, y: car.y - sin * back };
    const aim: Point = { x: car.x + cos * 90, y: car.y + sin * 90 };
    const base = heightAt(this.track, car);
    // La caméra suit le relief en douceur, sans jamais passer sous une bosse.
    const eyeHeight = Math.max(base + 46, heightAt(this.track, eye) + 34);
    const aimHeight = (base + heightAt(this.track, aim)) / 2 + 14;
    const ease = first ? 1 : 1 - Math.exp(-9 * dt);
    this.cameraHeight = Math.max(this.cameraHeight + (eyeHeight - this.cameraHeight) * ease, heightAt(this.track, eye) + 22);
    this.aimHeight += (aimHeight - this.aimHeight) * ease;
    this.camera.position.set(eye.x, this.cameraHeight, eye.y);
    this.camera.lookAt(aim.x, this.aimHeight, aim.y);
    this.sky?.position.set(eye.x, this.cameraHeight - 46, eye.y);
    this.camera.fov = 60 + speed * 0.028;
    this.camera.updateProjectionMatrix();
    // L'ombre suit la voiture, un peu en avant.
    this.sun.target.position.set(car.x + cos * 300, base, car.y + sin * 300);
    this.sun.position.copy(this.sun.target.position).add(SUN);
  }

  dispose(): void {
    disposeScene(this.scene);
  }
}
