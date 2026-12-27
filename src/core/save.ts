import { completeSetup, DEFAULT_SETUP } from './car';
import { cleanName } from './pilotName';
import type { SaveData } from './types';

const KEY = 'motors-fight.save';
/** À augmenter quand les tracés changent : les anciens records ne sont plus comparables. */
const LAYOUT = 3;

export function newSave(): SaveData {
  return { version: 1, pilot: '', money: 0, setup: structuredClone(DEFAULT_SETUP), bestLaps: {}, layout: LAYOUT, unlocked: [] };
}

export function loadSave(storage?: Storage): SaveData {
  try {
    // localStorage peut lever une erreur dès sa lecture si le navigateur le bloque.
    const data = JSON.parse((storage ?? localStorage).getItem(KEY) ?? 'null');
    if (data?.version !== 1) return newSave();
    // Les anciennes sauvegardes n'ont pas tous les champs.
    const bestLaps = data.layout === LAYOUT ? data.bestLaps : {};
    return { ...newSave(), ...data, bestLaps, layout: LAYOUT, pilot: cleanName(data.pilot), setup: completeSetup(data.setup ?? {}) } as SaveData;
  } catch {
    return newSave();
  }
}

/** Rend false si le navigateur refuse d'enregistrer. Le jeu continue sans sauvegarde. */
export function writeSave(data: SaveData, storage?: Storage): boolean {
  try {
    (storage ?? localStorage).setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}
