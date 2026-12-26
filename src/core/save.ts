import { DEFAULT_SETUP } from './car';
import type { SaveData } from './types';

const KEY = 'motors-fight.save';

export function newSave(): SaveData {
  return { version: 1, money: 0, setup: structuredClone(DEFAULT_SETUP), bestLaps: {} };
}

export function loadSave(storage?: Storage): SaveData {
  try {
    // localStorage peut lever une erreur dès sa lecture si le navigateur le bloque.
    const data = JSON.parse((storage ?? localStorage).getItem(KEY) ?? 'null');
    return data?.version === 1 ? (data as SaveData) : newSave();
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
