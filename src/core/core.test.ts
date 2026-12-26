import { describe, expect, it } from 'vitest';
import { computeStats, DEFAULT_SETUP } from './car';
import { loadSave, newSave, writeSave } from './save';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  } as Storage;
}

describe('computeStats', () => {
  it('améliore chaque performance avec sa pièce', () => {
    const base = computeStats(DEFAULT_SETUP);
    const best = computeStats({ ...DEFAULT_SETUP, upgrades: { engine: 3, tires: 3, brakes: 3 } });
    expect(best.maxSpeed).toBeGreaterThan(base.maxSpeed);
    expect(best.braking).toBeGreaterThan(base.braking);
    expect(best.grip).toBeGreaterThan(base.grip);
    expect(best.grip).toBeLessThanOrEqual(1);
  });
});

describe('sauvegarde', () => {
  it('relit ce qui a été écrit', () => {
    const storage = memoryStorage();
    writeSave({ ...newSave(), money: 500 }, storage);
    expect(loadSave(storage).money).toBe(500);
  });

  it('ne plante pas si le navigateur bloque l’enregistrement', () => {
    const blocked = {
      getItem: () => { throw new Error('bloqué'); },
      setItem: () => { throw new Error('bloqué'); },
    } as unknown as Storage;
    expect(loadSave(blocked)).toEqual(newSave());
    expect(writeSave(newSave(), blocked)).toBe(false);
    // Sans argument, localStorage n'existe pas dans Node : même situation.
    expect(loadSave()).toEqual(newSave());
  });

  it('complète une ancienne sauvegarde sans modèle de voiture', () => {
    const storage = memoryStorage();
    const { model: _model, ...oldSetup } = newSave().setup;
    storage.setItem('motors-fight.save', JSON.stringify({ ...newSave(), money: 80, setup: { ...oldSetup, color: 1 } }));
    expect(loadSave(storage)).toMatchObject({ money: 80, setup: { model: 'rossa', color: 1 } });
  });

  it('oublie les records des anciens tracés, sans toucher au reste', () => {
    const storage = memoryStorage();
    const { layout: _layout, ...old } = { ...newSave(), money: 90, unlocked: ['x'], bestLaps: { littoral: 20000 } };
    storage.setItem('motors-fight.save', JSON.stringify(old));
    expect(loadSave(storage)).toMatchObject({ money: 90, unlocked: ['x'], bestLaps: {} });
    writeSave({ ...newSave(), bestLaps: { littoral: 50000 } }, storage);
    expect(loadSave(storage).bestLaps).toEqual({ littoral: 50000 });
  });

  it('repart de zéro si les données sont abîmées', () => {
    const storage = memoryStorage();
    storage.setItem('motors-fight.save', '{oups');
    expect(loadSave(storage)).toEqual(newSave());
  });
});
