import * as THREE from 'three';
import { beside, shapeAt } from '../core/track';
import { heightAt } from '../core/terrain';
import type { Point, Track } from '../core/types';

export function ground(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

/** Une coupe en travers de la piste. */
export interface Station extends Point {
  heading: number;
  along: number;
}

/** Coupes régulières entre deux distances du départ. */
export function stationsBetween(track: Track, from: number, to: number, step = 24): Station[] {
  const count = Math.ceil((to - from) / step);
  return Array.from({ length: count + 1 }, (_, i) => {
    const along = from + ((to - from) * i) / count;
    return { ...shapeAt(track, along), along };
  });
}

/** Bande posée sur le relief le long de la piste. Chaque colonne donne un écart à la ligne centrale, et u sa place dans l'image. */
export function strip<S extends Station>(track: Track, stations: S[], columns: ((s: S) => { offset: number; u: number; drop?: number })[], lift: number, repeat: number): THREE.BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const turns = stations[stations.length - 1].along - stations[0].along;
  const scale = Math.max(1, Math.round(turns / repeat)) / turns;
  for (const [i, s] of stations.entries()) {
    for (const column of columns) {
      const { offset, u, drop = 0 } = column(s);
      const p = beside(s, offset);
      position.push(p.x, heightAt(track, p) + lift - drop, p.y);
      uv.push(u, (s.along - stations[0].along) * scale);
    }
    if (i === 0) continue;
    for (let k = 1; k < columns.length; k++) {
      const b = i * columns.length + k;
      const a = b - columns.length;
      // Faces tournées vers le haut : les colonnes vont de gauche à droite.
      index.push(a - 1, a, b - 1, a, b, b - 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
