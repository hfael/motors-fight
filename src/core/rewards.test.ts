import { describe, expect, it } from 'vitest';
import { COLORS } from './garage';
import { applyReward, isUnlocked, REWARDS, TRACK_REWARDS, unlockRewards } from './rewards';
import type { SaveData } from './types';

const save: SaveData = {
  version: 1, pilot: '',
  money: 100,
  setup: {
    model: 'rossa', color: COLORS[0]!.value, wheels: 'classic', spoiler: 'none', livery: 'none', kit: 'none',
    upgrades: { engine: 0, tires: 0, brakes: 0 },
  },
  bestLaps: {},
  unlocked: [],
};
const { podium, win } = TRACK_REWARDS.littoral!;

describe('récompenses', () => {
  it('sont toutes différentes, et aucun coloris n’est déjà gratuit', () => {
    expect(new Set(REWARDS.map((r) => r.id)).size).toBe(REWARDS.length);
    expect(new Set(REWARDS.map((r) => `${r.kind}:${r.value}`)).size).toBe(REWARDS.length);
    for (const r of REWARDS) expect(COLORS.some((c) => r.kind === 'color' && c.value === r.value)).toBe(false);
  });

  it('une victoire donne tout, un podium la première, la 4e place rien', () => {
    expect(unlockRewards(save, 'littoral', 1).gained).toEqual([podium, win]);
    expect(unlockRewards(save, 'littoral', 3).gained).toEqual([podium]);
    expect(unlockRewards(save, 'littoral', 4).gained).toEqual([]);
  });

  it('ne donne pas deux fois la même et ne modifie pas la sauvegarde reçue', () => {
    const first = unlockRewards(save, 'littoral', 2).save;
    expect(unlockRewards(first, 'littoral', 1).gained).toEqual([win]);
    expect(save.unlocked).toEqual([]);
  });

  it('ignore un circuit inconnu et une place invalide', () => {
    for (const id of ['inconnu', 'constructor']) expect(unlockRewards(save, id, 1).gained).toEqual([]);
    for (const position of [0, -1, 1.5, NaN]) expect(unlockRewards(save, 'littoral', position).gained).toEqual([]);
  });

  it('isUnlocked : libre, à gagner, puis gagné', () => {
    expect(isUnlocked(save, 'color', COLORS[3]!.value)).toBe(true);
    expect(isUnlocked(save, 'livery', 'none')).toBe(true);
    expect(isUnlocked(save, 'livery', 'stripes')).toBe(false);
    expect(isUnlocked(unlockRewards(save, 'littoral', 3).save, 'livery', 'stripes')).toBe(true);
  });

  it('applyReward ne pose que ce qui est débloqué', () => {
    expect(applyReward(save, podium)).toBeNull();
    const after = applyReward(unlockRewards(save, 'littoral', 1).save, podium);
    expect(after?.setup).toEqual({ ...save.setup, livery: 'stripes' });
  });
});
