import * as THREE from 'three';
import { heightAt } from '../core/terrain';
import { nearestOnTrack } from '../core/track';
import type { CarState, Track } from '../core/types';
import type { Particles } from './particles';

/** Au-delà de cette distance, une bouffée ne ferait que quelques pixels. */
const SEEN = 900;
/** Glissade de travers où les pneus fument, et choc qui fait des étincelles. */
const SMOKING = 62;
const SPARKING = 90;

const spread = (size: number) => (Math.random() - 0.5) * size;

/** Ce que les voitures soulèvent : gomme brûlée en glisse, poussière hors piste, embruns sur sol mouillé, étincelles aux chocs. */
export class Trails {
  private readonly before: { vx: number; vy: number; off: boolean; owed: number }[] = [];
  private frame = 0;

  constructor(private readonly track: Track, private readonly particles: Particles, private readonly dust: THREE.Color, private readonly wet: number) {}

  update(states: CarState[], eye: THREE.Vector3, dt: number): void {
    this.frame++;
    if (dt === 0) return;
    states.forEach((car, i) => {
      const known = this.before[i];
      const was = (this.before[i] ??= { vx: car.vx, vy: car.vy, off: false, owed: 0 });
      const jolt = known ? Math.hypot(car.vx - was.vx, car.vy - was.vy) : 0;
      [was.vx, was.vy] = [car.vx, car.vy];
      if (Math.hypot(car.x - eye.x, car.y - eye.z) > SEEN) return;
      // Chercher la piste coûte un peu : une voiture à la fois.
      if ((this.frame + i) % 4 === 0) was.off = nearestOnTrack(this.track, car).distance > this.track.roadWidth / 2 + 12;

      const [cos, sin] = [Math.cos(car.heading), Math.sin(car.heading)];
      const speed = Math.hypot(car.vx, car.vy);
      const slide = Math.abs(-car.vx * sin + car.vy * cos);
      const ground = heightAt(this.track, car) + 2;
      const at = (ahead: number, right: number, up = 0) => new THREE.Vector3(car.x + cos * ahead - sin * right, ground + up, car.y + sin * ahead + cos * right);

      // Au-delà, la voiture a été replacée : ce n'est pas un choc.
      if (jolt > SPARKING && jolt < 900) for (let k = 0; k < Math.min(26, jolt / 8); k++) this.spark(at(spread(44), spread(24), 5), car, 110);

      const dusty = was.off && speed > 40;
      const smoky = !was.off && slide > SMOKING;
      const spraying = !was.off && this.wet > 0.2 && speed > 160;
      const rate = dusty ? 34 : smoky ? 30 : spraying ? 16 * this.wet : 0;
      was.owed = rate === 0 ? 0 : Math.min(4, was.owed + rate * dt);
      for (; was.owed >= 1; was.owed--) {
        const place = at(-18 + spread(6), Math.random() < 0.5 ? -9 : 9);
        const drift = new THREE.Vector3(car.vx * 0.22 + spread(26), 12 + Math.random() * 16, car.vy * 0.22 + spread(26));
        if (dusty) this.particles.add({ at: place, speed: drift, color: this.dust.clone().multiplyScalar(0.85 + Math.random() * 0.3), size: [9, 52], life: 1.1 + Math.random() * 0.6, opacity: 0.4, weight: -4 });
        else if (smoky) this.particles.add({ at: place, speed: drift, color: new THREE.Color().setScalar(0.62 + Math.random() * 0.12), size: [6, 44], life: 0.9 + Math.random() * 0.5, opacity: Math.min(0.42, (slide - SMOKING) / 160 + 0.12), weight: -8 });
        else this.particles.add({ at: place, speed: drift, color: new THREE.Color(0.42, 0.46, 0.54), size: [6, 40], life: 0.55, opacity: 0.2, weight: 20 });
      }
    });
  }

  private spark(at: THREE.Vector3, { vx, vy }: { vx: number; vy: number }, force: number): void {
    this.particles.add({
      at, speed: new THREE.Vector3(vx * 0.7 + spread(force * 2), 20 + Math.random() * force, vy * 0.7 + spread(force * 2)),
      color: new THREE.Color(9, 4.2, 1.1), size: [2.4, 0.8], life: 0.25 + Math.random() * 0.35, opacity: 1, weight: 230,
    });
  }

  /** Quelques grains incandescents sortent avec les plus grosses flammes. */
  backfire(car: THREE.Object3D, size: number): void {
    if (size < 0.55) return;
    const [x, z] = [Math.cos(car.rotation.y), -Math.sin(car.rotation.y)];
    for (let k = 0; k < 4; k++) this.spark(car.position.clone().add(new THREE.Vector3(-28 * x + spread(6), 5, -28 * z + spread(6))), { vx: -90 * x, vy: -90 * z }, 24);
  }
}
