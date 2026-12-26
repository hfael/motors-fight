import { describe, expect, it } from 'vitest';
import { keepInside } from './barriers';
import { inZone, LANE, placeVenue, zonePoints } from './scenery';
import { heightAt, terrainOf } from './terrain';
import { nearestOnTrack, pointAlong, RUNOFF, trackLength, TRACKS } from './track';

describe.each(TRACKS)('relief de $name', (track) => {
  const length = trackLength(track);

  it('monte et descend sans dépasser 12,5 % ni faire de marche', () => {
    let steepest = 0;
    let bump = 0;
    const at = (d: number) => heightAt(track, pointAlong(track, d));
    for (let d = 0; d < length; d += 20) {
      steepest = Math.max(steepest, Math.abs(at(d + 40) - at(d)) / 40);
      bump = Math.max(bump, Math.abs(at(d) - 2 * at(d + 20) + at(d + 40)));
    }
    expect(steepest).toBeLessThan(0.125);
    expect(steepest).toBeGreaterThan(0.03);
    expect(bump).toBeLessThan(1.2);
  });

  it('pose les tribunes et le paddock sur un sol plat', () => {
    const { stands, paddock, parking } = placeVenue(track);
    const { zones } = terrainOf(track);
    for (const zone of [...stands, ...paddock, ...parking]) {
      for (const p of zonePoints(zone)) expect(Math.abs(heightAt(track, p) - zones.get(zone)!)).toBeLessThan(3);
    }
  });

  it('laisse traverser le paddock en voiture, de la piste à la piste', () => {
    const { paddock: [zone] } = placeVenue(track);
    const [cos, sin] = [Math.cos(zone.angle), Math.sin(zone.angle)];
    const world = (x: number, z: number) => ({ x: zone.x + x * cos - z * sin, y: zone.y + x * sin + z * cos });
    const middle = (LANE.from + LANE.to) / 2;
    const out = zone.depth / 2 + 90;
    const path = [[LANE.doors[0], out], [LANE.doors[0], middle], [LANE.doors[1], middle], [LANE.doors[1], out]];
    for (let i = 1; i < path.length; i++) {
      const [[x0, z0], [x1, z1]] = [path[i - 1], path[i]];
      const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 8);
      for (let k = 0; k <= steps; k++) {
        const car = { ...world(x0 + ((x1 - x0) * k) / steps, z0 + ((z1 - z0) * k) / steps), heading: 0, vx: 0, vy: 0 };
        expect(keepInside(track, car)).toEqual({ car, impact: 0 });
      }
    }
    // La voie part bien de la piste, et le reste du paddock est fermé.
    expect(nearestOnTrack(track, world(...(path[0] as [number, number]))).distance).toBeLessThan(track.roadWidth / 2 + RUNOFF);
    const stray = { ...world(0, 0), heading: 0, vx: 0, vy: 0 };
    expect(inZone(zone, stray)).toBe(true);
    expect(keepInside(track, stray).car).not.toEqual(stray);
  });
});
