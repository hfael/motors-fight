import * as THREE from 'three';
import type { CarSetup } from '../core/types';
import { createCar } from './cars';
import { addLights } from './raceView';
import { disposeScene, renderStage } from './stage';

/** Voiture qui tourne sur un plateau, dans la partie gauche de l'Ã©cran. */
export class GarageView {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 1, 2000);
  private readonly turntable = new THREE.Group();
  private car: THREE.Group | null = null;

  constructor() {
    this.scene.background = new THREE.Color(0x101924);
    this.scene.fog = new THREE.Fog(0x101924, 260, 620);
    addLights(this.scene, 80);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(700, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x222f3a, roughness: 0.48 }));
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(44, 46, 3, 64), new THREE.MeshStandardMaterial({ color: 0x354351, roughness: 0.34, metalness: 0.72 }));
    plate.position.y = 1.5;
    floor.receiveShadow = plate.receiveShadow = true;
    this.turntable.position.y = 3;
    this.turntable.rotation.y = -0.6;
    const rim = new THREE.Mesh(
      new THREE.RingGeometry(42.9, 43.5, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x75d9f4 }),
    );
    rim.position.y = 3.03;
    this.scene.add(floor, plate, rim, this.turntable);

    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(860, 110),
      new THREE.MeshStandardMaterial({ color: 0x121c28, roughness: 0.74 }),
    );
    wall.position.set(0, 55, -129);
    this.scene.add(wall);

    const stripMaterial = new THREE.MeshBasicMaterial({ color: 0x8ddbef });
    const stripGeometry = new THREE.BoxGeometry(1.4, 38, 0.35);
    for (const x of [-146, -124, -102, -80, 80, 102, 124, 146]) {
      const strip = new THREE.Mesh(stripGeometry, stripMaterial);
      strip.position.set(x, 30, -128);
      strip.rotation.z = -0.22;
      this.scene.add(strip);
    }
    const rimLight = new THREE.DirectionalLight(0x82cfff, 2.4);
    rimLight.position.set(-78, 35, -66);
    this.scene.add(rimLight);
    this.camera.position.set(0, 58, 190);
    this.camera.lookAt(0, 8, 0);
  }

  setCar(setup: CarSetup): void {
    if (this.car) {
      this.turntable.remove(this.car);
      disposeScene(new THREE.Scene().add(this.car));
    }
    this.car = createCar(setup);
    this.turntable.add(this.car);
  }

  update(dt: number): void {
    this.turntable.rotation.y += dt * 0.35;
    const { innerWidth: w, innerHeight: h } = window;
    this.camera.aspect = w / h;
    // DÃ©cale l'image pour laisser la place aux rÃ©glages, Ã  droite.
    this.camera.setViewOffset(w, h, w * 0.25, 0, w, h);
    renderStage(this.scene, this.camera);
  }

  dispose(): void {
    disposeScene(this.scene);
  }
}
