import type { Point } from '../core/types';

/** Côté des carreaux de décor. Un carreau hors de vue n'est pas dessiné, ni son ombre. */
const TILE = 1600;

/** Répartit des objets par carreaux. */
export function tiles<T>(items: T[], at: (item: T) => Point): T[][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const p = at(item);
    const key = `${Math.floor(p.x / TILE)},${Math.floor(p.y / TILE)}`;
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return [...map.values()];
}
