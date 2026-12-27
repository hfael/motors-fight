import { describe, expect, it } from 'vitest';
import { cleanName, freeName, NAME_LENGTH } from './pilotName';

describe('pseudo', () => {
  it('retire les espaces en trop et les caractères invisibles, puis coupe', () => {
    expect(cleanName('  Éclair \n\t Bleu ')).toBe('Éclair Bleu');
    expect(cleanName('Ma\u202Ex')).toBe('Ma x');
    expect([...cleanName('🏁'.repeat(40))]).toHaveLength(NAME_LENGTH);
    expect(cleanName(' \u200B ')).toBe('');
    expect(cleanName(42)).toBe('');
  });

  it('numérote deux pilotes du même nom', () => {
    expect(freeName('Max', ['Fael'])).toBe('Max');
    expect(freeName('Max', ['max', 'Max 2'])).toBe('Max 3');
    expect([...freeName('A'.repeat(NAME_LENGTH), ['a'.repeat(NAME_LENGTH)])].length).toBeLessThanOrEqual(NAME_LENGTH);
  });
});
