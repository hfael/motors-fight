import { describe, expect, it } from 'vitest';
import { placeVenue, zonePoints } from './scenery';
import { heightAt, terrainOf } from './terrain';
import { pointAlong, trackLength, TRACKS } from './track';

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
});
