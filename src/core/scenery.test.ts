import { describe, expect, it } from 'vitest';
import { placeCurbs, placeProps, RADIUS } from './scenery';
import { nearestOnTrack, TRACKS } from './track';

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
});
