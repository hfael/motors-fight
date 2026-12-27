/** Longueur la plus grande d'un pseudo, pour tenir dans le classement et sur les écrans du circuit. */
export const NAME_LENGTH = 14;

/** Pseudo sans caractères invisibles ni espaces en trop, coupé à la bonne longueur. Vide si rien ne reste. */
export function cleanName(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.slice(0, 200).normalize('NFC').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim();
  return [...text].slice(0, NAME_LENGTH).join('').trim();
}

/** Le pseudo, ou le même suivi d'un numéro si un autre pilote le porte déjà. */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((other) => other.toLowerCase()));
  let free = name;
  for (let n = 2; used.has(free.toLowerCase()); n++) free = `${[...name].slice(0, NAME_LENGTH - 3).join('').trim()} ${n}`;
  return free;
}
