import * as THREE from 'three';
import type { CarSetup, CarState, Track } from '../core/types';
import { createCar } from './cars';
import { disposeScene, environment, renderStage } from './stage';
import { buildWorld } from './world';

const WHEEL_RADIUS = 4.25;
const SUN = new THREE.Vector3(-420, 760, -340);

interface CarView {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  front: THREE.Object3D[];
  heading: number;
  steer: number;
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
  private cameraHeading: number | null = null;

  constructor(track: Track, setups: CarSetup[]) {
    this.scene = buildWorld(track);
    this.sun = addLights(this.scene, 700);
    this.cars = setups.map((setup) => {
      const group = createCar(setup);
      const find = (name: string) => group.getObjectByName(`wheel-${name}`);
      const front = [find('fl'), find('fr')].filter((w) => w !== undefined);
      const wheels = [...front, find('rl'), find('rr')].filter((w) => w !== undefined);
      this.scene.add(group);
      return { group, wheels, front, heading: 0, steer: 0 };
    });
  }

  update(states: CarState[], dt: number): void {
    states.forEach((state, i) => {
      const view = this.cars[i];
      const speed = state.vx * Math.cos(state.heading) + state.vy * Math.sin(state.heading);
      view.group.position.set(state.x, 0, state.y);
      view.group.rotation.y = -state.heading;
      // Le braquage se déduit de la rotation de la voiture, y compris pour les adversaires.
      const rate = dt > 0 ? turn(view.heading, state.heading) / dt : 0;
      view.heading = state.heading;
      view.steer += (Math.max(-0.5, Math.min(0.5, rate * 0.25)) - view.steer) * Math.min(1, dt * 12);
      for (const w of view.wheels) w.rotation.z -= (speed * dt) / WHEEL_RADIUS;
      for (const w of view.front) w.rotation.y = -view.steer;
    });
    this.follow(states[0], dt);
    renderStage(this.scene, this.camera);
  }

  private follow(car: CarState, dt: number): void {
    if (this.cameraHeading === null) this.cameraHeading = car.heading;
    this.cameraHeading += turn(this.cameraHeading, car.heading) * (1 - Math.exp(-5 * dt));
    const speed = Math.hypot(car.vx, car.vy);
    const cos = Math.cos(this.cameraHeading);
    const sin = Math.sin(this.cameraHeading);
    const back = 118 + speed * 0.04;
    this.camera.position.set(car.x - cos * back, 46, car.y - sin * back);
    this.camera.lookAt(car.x + cos * 90, 14, car.y + sin * 90);
    this.camera.fov = 60 + speed * 0.028;
    this.camera.updateProjectionMatrix();
    // L'ombre suit la voiture, un peu en avant.
    this.sun.target.position.set(car.x + cos * 300, 0, car.y + sin * 300);
    this.sun.position.copy(this.sun.target.position).add(SUN);
  }

  dispose(): void {
    disposeScene(this.scene);
  }
}
