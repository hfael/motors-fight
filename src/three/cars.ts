import * as THREE from 'three';
import type { CarModel, CarSetup } from '../core/types';
import { merge, part } from './props';

// Voiture provisoire, en attendant les quatre modèles.
export const CAR_MODELS: { value: CarModel; label: string }[] = [
  { value: 'gt', label: 'GT' },
  { value: 'muscle', label: 'Muscle' },
  { value: 'rally', label: 'Rallye' },
  { value: 'compact', label: 'Compacte' },
];

export function createCar(setup: CarSetup): THREE.Group {
  const car = new THREE.Group();
  const body = new THREE.Mesh(
    merge([
      part(new THREE.BoxGeometry(56, 8, 26), setup.color, 0, 8),
      part(new THREE.BoxGeometry(26, 8, 22), 0x1d2733, -4, 15),
      part(new THREE.BoxGeometry(18, 2, 20), setup.color, -5, 19.5),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3 }),
  );
  body.castShadow = true;
  car.add(body);
  for (const [name, x, z] of [['fl', 17, -13], ['fr', 17, 13], ['rl', -17, -13], ['rr', -17, 13]] as const) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 5, 16).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x17181a }));
    wheel.name = `wheel-${name}`;
    wheel.position.set(x, 6, z);
    car.add(wheel);
  }
  return car;
}
