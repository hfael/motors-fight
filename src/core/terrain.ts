import { boundsOf, naturalHeight, smoothstep, type Area } from './relief';
import { outsideZone, placeVenue, shoreOf, zonePoints, type Zone } from './scenery';
import type { CarState, Point, Track } from './types';

/** Côté d'une case de la grille des hauteurs, et marge autour du circuit. */
export const CELL = 80;
const MARGIN = 2600;
/** Distance sur laquelle un terrain aplani rejoint le relief. */
const EASE = 230;

export interface Terrain {
  area: Area;
  columns: number;
  rows: number;
  /** Hauteur de chaque nœud, ligne par ligne. */
  heights: Float32Array;
  /** Hauteur du sol au bord de la grille, et au-delà. */
  edge: number;
  /** Hauteur de chaque terrain aplani. */
  zones: Map<Zone, number>;
}

const terrains = new WeakMap<Track, Terrain>();

export function terrainOf(track: Track): Terrain {
  const known = terrains.get(track);
  if (known) return known;
  const shore = shoreOf(track);
  const area = boundsOf(track, MARGIN);
  const columns = Math.ceil((area.right - area.left) / CELL) + 1;
  const rows = Math.ceil((area.bottom - area.top) / CELL) + 1;
  const { stands, paddock, parking } = placeVenue(track);
  const zones = new Map<Zone, number>();
  for (const zone of [...stands, ...paddock, ...parking]) {
    const points = zonePoints(zone);
    // Deux terrains côte à côte, comme une tribune et son parking, ont la même hauteur.
    const beside = [...zones.keys()].find((other) => points.some((p) => outsideZone(other, p) < CELL * 2));
    const height = beside && zones.get(beside);
    zones.set(zone, height ?? points.reduce((sum, p) => sum + naturalHeight(track, p), 0) / points.length);
  }
  const edge = shore ? 8 : track.relief.reduce((sum, [, h]) => sum + h, 0) / track.relief.length;

  const heights = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const p = { x: area.left + column * CELL, y: area.top + row * CELL };
      let h = naturalHeight(track, p);
      // Près d'un terrain aplani, on glisse vers sa hauteur. Entre deux terrains, le plus proche compte le plus.
      let pull = 0;
      let sum = 0;
      let total = 0;
      for (const [zone, flat] of zones) {
        // Une case de marge : le terrain reste plat jusqu'à son bord.
        const away = Math.max(0, outsideZone(zone, p));
        const weight = 1 - smoothstep(away, CELL * 1.4, CELL * 1.4 + EASE);
        pull = Math.max(pull, weight);
        const share = weight / (away + 8) ** 4;
        sum += share * flat;
        total += share;
      }
      if (total > 0) h += (sum / total - h) * pull;
      const border = Math.min(p.x - area.left, area.right - p.x, p.y - area.top, area.bottom - p.y);
      h += (edge - h) * (1 - smoothstep(border, 0, 1100));
      // Le sol descend vers la plage, puis passe sous le sable et la mer.
      if (shore) h += (-14 - h) * smoothstep(p.y, shore.beach - 260, shore.beach + 40);
      heights[row * columns + column] = h;
    }
  }
  const terrain = { area, columns, rows, heights, edge, zones };
  terrains.set(track, terrain);
  return terrain;
}

/** Courbe lisse passant par b et c, à la position t entre les deux. */
const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/** Hauteur du sol en un point quelconque, route et paddock compris. */
export function heightAt(track: Track, p: Point): number {
  const { area, columns, rows, heights, edge } = terrainOf(track);
  const u = (p.x - area.left) / CELL;
  const v = (p.y - area.top) / CELL;
  if (!(u >= 1 && v >= 1 && u < columns - 2 && v < rows - 2)) return edge;
  const [column, row] = [Math.floor(u), Math.floor(v)];
  const line = (k: number) => {
    const i = (row + k) * columns + column;
    return cubic(heights[i - 1], heights[i], heights[i + 1], heights[i + 2], u - column);
  };
  return cubic(line(-1), line(0), line(1), line(2), v - row);
}

/** Pente sous une voiture, dans son sens de marche : 0,1 pour une montée de 10 %. */
export function slopeAt(track: Track, car: CarState): number {
  const [dx, dy] = [Math.cos(car.heading) * 17, Math.sin(car.heading) * 17];
  return (heightAt(track, { x: car.x + dx, y: car.y + dy }) - heightAt(track, { x: car.x - dx, y: car.y - dy })) / 34;
}
