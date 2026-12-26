import { describe, expect, it } from 'vitest';
import { Commentator, type Line, type Seen } from './commentary';

const car = (name: string, total: number, more: Partial<Seen> = {}): Seen => ({ name, total, finished: false, tires: 0, ...more });
const grid = (me: number, nova: number, turbo: number): Seen[] => [car('Vous', me), car('Nova', nova), car('Turbo', turbo)];

/** Fait vivre la course de `from` à `to` et renvoie tout ce qui est dit. */
function listen(voice: Commentator, from: number, to: number, cars: Seen[], order: number[]): Line[] {
  const said: Line[] = [];
  for (let now = from; now <= to; now += 100) {
    const line = voice.update(now, cars, order);
    if (line) said.push(line);
  }
  return said;
}
const started = (): Commentator => {
  const voice = new Commentator('Littoral', 5, () => 0);
  listen(voice, -3000, 7000, grid(0.01, 0.03, 0.02), [1, 2, 0]);
  return voice;
};

describe('Commentator', () => {
  it('présente la course puis annonce le départ', () => {
    const said = listen(new Commentator('Littoral', 5, () => 0), -3000, 1000, grid(-0.01, 0, 0), [1, 2, 0]);
    expect(said[0].text).toContain('3 voitures');
    expect(said[1]).toEqual({ text: "C'est parti !", urgent: true });
  });

  it('annonce un dépassement du joueur une fois confirmé, et une seule fois', () => {
    const voice = started();
    const cars = grid(0.12, 0.13, 0.11);
    const said = listen(voice, 7100, 11000, cars, [1, 0, 2]);
    expect(said.filter((l) => l.text.includes('Turbo'))).toHaveLength(1);
    expect(said[0].text).toMatch(/deuxième place/i);
  });

  it("se tait quand deux voitures côte à côte s'échangent sans cesse", () => {
    const voice = started();
    const cars = grid(0.1, 0.13, 0.1);
    for (let i = 0; i < 12; i++) expect(listen(voice, 7100 + i * 200, 7200 + i * 200, cars, i % 2 ? [1, 0, 2] : [1, 2, 0])).toEqual([]);
  });

  it('annonce le dernier tour', () => {
    const voice = started();
    listen(voice, 7100, 20000, grid(3.9, 3.99, 3.8), [1, 0, 2]);
    const said = listen(voice, 20100, 21000, grid(3.92, 4, 3.82), [1, 0, 2]);
    expect(said[0].text).toContain('Dernier tour');
  });

  it("commente l'arrêt aux stands du joueur", () => {
    const voice = started();
    const cars = grid(0.5, 0.7, 0.6);
    listen(voice, 7100, 7100, cars, [1, 2, 0]);
    const said = listen(voice, 7200, 12000, [{ ...cars[0], tires: 0.2 }, cars[1], cars[2]], [1, 2, 0]);
    expect(said.some((l) => l.text.includes('stands'))).toBe(true);
  });

  it("ne parle plus après l'arrivée", () => {
    const voice = started();
    expect(voice.finish(1, false).text).toContain('Victoire');
    expect(listen(voice, 7100, 60000, grid(5, 4, 3), [0, 1, 2])).toEqual([]);
  });

  it('laisse le temps de finir une phrase avant la suivante', () => {
    const voice = started();
    let last = -Infinity;
    let length = 0;
    for (let now = 7100; now < 120000; now += 100) {
      const line = voice.update(now, grid(0.5, 0.7, 0.6), [1, 2, 0]);
      if (!line) continue;
      expect(now - last).toBeGreaterThan(length * 60);
      [last, length] = [now, line.text.length];
    }
    expect(last).toBeGreaterThan(0);
  });

  it('sait nommer la douzième place', () => {
    expect(new Commentator('Littoral', 5, () => 0).finish(12, true).text).toMatch(/douzième place.*pénalité/);
  });
});
