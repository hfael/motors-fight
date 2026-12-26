import * as THREE from 'three';
import { edgeAt } from '../core/pits';
import { shapeAt, trackLength } from '../core/track';
import type { Track } from '../core/types';
import { merge, part } from './parts';
import { stationsBetween, strip } from './strips';
import { paint } from './textures';
import { clear, put, trackside, type Stand } from './trackside';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Écart entre deux lampadaires, le long de la piste. */
const SPACING = 330;
const LAMP = 118;

/** Halo rond, plus clair au centre. */
const halo = () => paint(64, 64, (c, w) => {
  const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,.42)');
  g.addColorStop(0.5, 'rgba(255,255,255,.1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, w);
});

/** Points lumineux avec leur halo. */
export function glows(spots: { at: THREE.Vector3; color: number }[], size: number): THREE.Points {
  const g = new THREE.BufferGeometry().setFromPoints(spots.map(({ at }) => at));
  g.setAttribute('color', new THREE.Float32BufferAttribute(spots.flatMap(({ color }) => new THREE.Color(color).toArray()), 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ map: halo(), size, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
}

/** Lampadaires des deux côtés, et leur lumière en flaques sur la route. */
export function addLamps(scene: THREE.Scene, track: Track): void {
  const total = trackLength(track);
  const count = Math.round(total / SPACING);
  const lamps: Stand[] = [];
  const lights: { at: THREE.Vector3; color: number }[] = [];
  for (let i = 0; i < count; i++) {
    const along = ((i + 0.5) / count) * total;
    for (const side of [-1, 1]) {
      const offset = edgeAt(track, along, side) + 12;
      if (!clear(track, along, side, offset)) continue;
      const lamp = trackside(track, along, side, offset);
      lamps.push(lamp);
      const s = shapeAt(track, along);
      const reach = offset - 44;
      lights.push({ at: new THREE.Vector3(s.x - Math.sin(s.heading) * side * reach, lamp.height + LAMP + 4, s.y + Math.cos(s.heading) * side * reach), color: 0xcfe0ff });
    }
  }
  put(scene, merge([
    part(new THREE.CylinderGeometry(1.4, 2.6, LAMP, 7), 0x39424c, 0, LAMP / 2, 0), part(box(3, 3, 48), 0x39424c, 0, LAMP + 3, 22, [1, 1, 1], [-0.1, 0, 0]), part(box(9, 3, 20), 0x2a3038, 0, LAMP + 7, 44),
  ]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), lamps, false);
  put(scene, box(8, 1.2, 18).translate(0, LAMP + 5, 44), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5.4, 6) }), lamps, false);
  scene.add(glows(lights, 95));

  // Une période de l'image par lampadaire, sur la route et les dégagements.
  const width = track.roadWidth / 2 + 60;
  const pools = strip(track, stationsBetween(track, 0, total), [-1, -0.5, 0, 0.5, 1].map((k) => () => ({ offset: k * width, u: (k + 1) / 2 })), 2.6, total / count);
  const map = paint(128, 128, (c, w, h) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    for (const x of [0.2, 0.8]) {
      const g = c.createRadialGradient(w * x, h / 2, 0, w * x, h / 2, h * 0.5);
      g.addColorStop(0, 'rgba(150,170,205,.62)');
      g.addColorStop(0.45, 'rgba(110,130,170,.25)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    }
  });
  scene.add(new THREE.Mesh(pools, new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
}

/** Feux d'une voiture la nuit. La première éclaire vraiment la route devant elle. */
export function addCarLights(car: THREE.Group, first: boolean): void {
  const at = (x: number, z: number) => new THREE.Vector3(x, 9.5, z);
  // Le pilote verrait le halo de ses propres phares à travers le capot : le faisceau suffit.
  const front = first ? [] : [-8, 8].map((z) => ({ at: at(28, z), color: 0xfff2d8 }));
  car.add(glows([...front, ...[-8, 8].map((z) => ({ at: at(-27, z), color: 0xff1a10 }))], 26));
  if (!first) return;
  const beam = new THREE.SpotLight(0xfff0d4, 2.6, 1100, 0.36, 0.8, 0);
  beam.position.set(24, 16, 0);
  beam.target.position.set(330, -6, 0);
  car.add(beam, beam.target);
}
