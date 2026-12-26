import { describe, expect, it } from 'vitest';
import { inZone, placeCurbs, placeFans, placeFields, placeProps, placeVenue, RADIUS, zonePoints } from './scenery';
import { nearestOnTrack, RUNOFF, TRACKS } from './track';

describe.each(TRACKS)('décor de $name', (track) => {
  const props = placeProps(track);

  it('laisse la route libre', () => {
    for (const p of props) {
      expect(nearestOnTrack(track, p).distance).toBeGreaterThan(track.roadWidth / 2 + RADIUS[p.kind] * p.scale * 0.5);
    }
  });

  it('est fourni et identique à chaque course', () => {
    expect(props.length).toBeGreaterThan(150);
    expect(placeProps(track)).toEqual(props);
  });

  it('pose des vibreurs dans les virages seulement', () => {
    const curbs = placeCurbs(track);
    expect(curbs.length).toBeGreaterThan(40);
    expect(curbs.length).toBeLessThan(1100);
  });

  it('garde la piste et ses dégagements libres autour des tribunes, du paddock et du parking', () => {
    const { stands, paddock, parking } = placeVenue(track);
    expect(stands.length).toBeGreaterThanOrEqual(4);
    expect(paddock).toHaveLength(1);
    expect(parking).toHaveLength(1);
    const zones = [...stands, ...paddock, ...parking];
    for (const zone of zones) {
      for (const p of zonePoints(zone)) {
        expect(nearestOnTrack(track, p).distance).toBeGreaterThan(track.roadWidth / 2 + RUNOFF);
        expect(zones.some((other) => other !== zone && inZone(other, p))).toBe(false);
      }
      expect(props.some((p) => p.kind !== 'tires' && inZone(zone, p, RADIUS[p.kind] * p.scale))).toBe(false);
    }
  });

  it('garde les spectateurs derrière les glissières', () => {
    const fans = placeFans(track);
    expect(fans.length).toBeGreaterThan(30);
    for (const fan of fans) expect(nearestOnTrack(track, fan).distance).toBeGreaterThan(track.roadWidth / 2 + RUNOFF + 5);
  });
});

describe.each(TRACKS)('champs et villages de $name', (track) => {
  const fields = placeFields(track);

  it('restent hors de la piste, des dégagements et des tribunes', () => {
    const zones = Object.values(placeVenue(track)).flat();
    for (const field of fields) {
      for (const p of zonePoints(field)) {
        expect(nearestOnTrack(track, p).distance).toBeGreaterThan(track.roadWidth / 2 + RUNOFF);
        expect([...zones, ...fields].some((other) => other !== field && inZone(other, p))).toBe(false);
      }
    }
  });

  it('ne sont pas envahis par les arbres et les maisons', () => {
    for (const p of placeProps(track)) if (p.kind !== 'tires') expect(fields.some((field) => inZone(field, p, RADIUS[p.kind] * p.scale))).toBe(false);
  });
});
