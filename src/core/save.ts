import { DEFAULT_SETUP } from './car';
import type { SaveData } from './types';

const KEY = 'motors-fight.save';

export function newSave(): SaveData {
  return { version: 1, money: 0, setup: structuredClone(DEFAULT_SETUP), bestLaps: {} };
}

export function loadSave(storage: Storage = localStorage): SaveData {
  try {
    const data = JSON.parse(storage.getItem(KEY) ?? 'null');
    return data?.version === 1 ? (data as SaveData) : newSave();
  } catch {
    return newSave();
  }
}

export function writeSave(data: SaveData, storage: Storage = localStorage): void {
  storage.setItem(KEY, JSON.stringify(data));
}
