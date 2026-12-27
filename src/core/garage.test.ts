import { describe, expect, it } from 'vitest';
import { completeSetup, DEFAULT_SETUP, MAX_UPGRADE_LEVEL } from './car';
import { buyCar, buyUpgrade, CAR_PRICES, COLORS, hasBought, raceReward, setAppearance, upgradePrice } from './garage';
import { newSave } from './save';
import type { CarSetup, SaveData, UpgradeKind } from './types';

const KINDS: UpgradeKind[] = ['engine', 'tires', 'brakes'];

function makeSave(money: number, level = 0): SaveData {
  return {
    version: 1, pilot: '',
    money,
    setup: {
      model: 'rossa',
      color: 0xe53935,
      wheels: 'classic',
      spoiler: 'none',
      livery: 'none',
      kit: 'none',
      upgrades: { engine: level, tires: level, brakes: level },
    },
    bestLaps: { test: 12345 },
    unlocked: [],
  };
}

describe('COLORS', () => {
  it('propose 16 couleurs distinctes', () => {
    expect(COLORS).toHaveLength(16);
    expect(new Set(COLORS.map((c) => c.value)).size).toBe(16);
    expect(new Set(COLORS.map((c) => c.label)).size).toBe(16);
  });

  it('contient la couleur de départ', () => {
    expect(COLORS.map((c) => c.value)).toContain(DEFAULT_SETUP.color);
  });
});

describe('upgradePrice', () => {
  it.each(KINDS)('%s : prix croissants, puis null au niveau maximal', (kind) => {
    let previous = 0;
    for (let level = 0; level < MAX_UPGRADE_LEVEL; level++) {
      const price = upgradePrice(kind, level);
      expect(price).not.toBeNull();
      expect(price!).toBeGreaterThan(previous);
      previous = price!;
    }
    expect(upgradePrice(kind, MAX_UPGRADE_LEVEL)).toBeNull();
  });

  it('rend null pour un niveau invalide', () => {
    for (const level of [-1, 0.5, NaN, MAX_UPGRADE_LEVEL + 1]) {
      expect(upgradePrice('engine', level)).toBeNull();
    }
  });
});

describe('buyUpgrade', () => {
  it.each(KINDS)('%s : débite le prix et ne monte que ce niveau', (kind) => {
    const save = makeSave(1000);
    const after = buyUpgrade(save, kind);
    expect(after).toEqual({
      ...save,
      money: 1000 - upgradePrice(kind, 0)!,
      setup: { ...save.setup, upgrades: { ...save.setup.upgrades, [kind]: 1 } },
    });
  });

  it("accepte la somme exacte et refuse s'il manque 1", () => {
    const price = upgradePrice('engine', 0)!;
    expect(buyUpgrade(makeSave(price), 'engine')?.money).toBe(0);
    expect(buyUpgrade(makeSave(price - 1), 'engine')).toBeNull();
  });

  it('refuse au niveau maximal', () => {
    expect(buyUpgrade(makeSave(1_000_000, MAX_UPGRADE_LEVEL), 'tires')).toBeNull();
  });

  it("ne modifie pas l'objet reçu", () => {
    const save = makeSave(1000);
    buyUpgrade(save, 'brakes');
    expect(save).toEqual(makeSave(1000));
  });
});

describe('setAppearance', () => {
  it("change l'apparence sans toucher à l'argent ni aux améliorations", () => {
    const save = makeSave(100, 1);
    const after = setAppearance(save, { color: 0x1e88e5, wheels: 'star', spoiler: 'large' });
    expect(after).toEqual({
      ...save,
      setup: { ...save.setup, color: 0x1e88e5, wheels: 'star', spoiler: 'large' },
    });
    expect(save).toEqual(makeSave(100, 1));
  });

  it('garde les champs absents et accepte la couleur 0', () => {
    const after = setAppearance(makeSave(0), { color: 0 });
    expect(after.setup).toEqual({ ...makeSave(0).setup, color: 0 });
  });
});

describe('raceReward', () => {
  it('baisse avec la place mais reste positif', () => {
    const rewards = [1, 2, 3, 4, 5].map(raceReward);
    expect(rewards).toEqual([...rewards].sort((a, b) => b - a));
    expect(new Set(rewards).size).toBe(5);
    expect(raceReward(12)).toBeGreaterThan(0);
  });

  it('rend 0 pour une place invalide', () => {
    for (const position of [0, -1, 1.5, NaN]) expect(raceReward(position)).toBe(0);
  });

  it('une première amélioration est à portée en deux courses, même en dernière place', () => {
    const cheapest = Math.min(...KINDS.map((kind) => upgradePrice(kind, 0)!));
    expect(2 * raceReward(99)).toBeGreaterThanOrEqual(cheapest);
    expect(raceReward(1)).toBeGreaterThanOrEqual(cheapest);
  });
});

describe('buyCar', () => {
  it('débite le prix, débloque la voiture et la choisit', () => {
    const next = buyCar(makeSave(1200), 'titan')!;
    expect(next.money).toBe(200);
    expect(next.setup.model).toBe('titan');
    expect(hasBought(next, 'titan')).toBe(true);
    expect(hasBought(next, 'ronin')).toBe(false);
  });

  it('refuse sans assez de crédits, deux fois la même, ou une voiture gratuite', () => {
    expect(buyCar(makeSave(499), 'ronin')).toBeNull();
    expect(buyCar(buyCar(makeSave(5000), 'ronin')!, 'ronin')).toBeNull();
    expect(buyCar(makeSave(5000), 'rossa')).toBeNull();
  });

  it('suit les prix demandés', () => {
    expect(CAR_PRICES).toEqual({ ronin: 500, titan: 1000, monoplace: 1500, nocturne: 2000 });
  });
});

describe('réglages facultatifs', () => {
  it('se posent, puis reviennent à leur aspect d’origine', () => {
    const save = newSave();
    const dressed = setAppearance(save, { neon: 0x00d5ff, number: 23, kit: 'wide', finish: 'pearl' });
    expect(dressed.setup).toMatchObject({ neon: 0x00d5ff, number: 23, kit: 'wide', finish: 'pearl', model: save.setup.model });
    expect(setAppearance(dressed, { neon: undefined }).setup).toMatchObject({ neon: undefined, number: 23 });
  });

  it('oublie ce qui est inconnu dans une sauvegarde ou chez un autre joueur', () => {
    const odd = { number: 1234, neon: -1, finish: 'boue', wheels: 'carré', spoiler: 'mesh', rim: 'gold' } as unknown as Partial<CarSetup>;
    expect(completeSetup(odd)).toMatchObject({ number: undefined, neon: undefined, finish: undefined, wheels: 'classic', spoiler: 'none', rim: 'gold' });
  });
});
