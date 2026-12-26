import { beforeEach, describe, expect, it } from 'vitest';
import { GameSound } from './sound';

/** Réglage audio factice : retient la dernière valeur visée. */
class FakeParam {
  value = 0;
  cancelScheduledValues(): void {}
  setValueAtTime(value: number): void { this.value = value; }
  linearRampToValueAtTime(value: number): void { this.value = value; }
  exponentialRampToValueAtTime(value: number): void { this.value = value; }
  setTargetAtTime(value: number): void { this.value = value; }
}

class FakeNode {
  type = '';
  buffer: unknown = null;
  frequency = new FakeParam();
  gain = new FakeParam();
  detune = new FakeParam();
  loop = false;
  setPeriodicWave(): void {}
  stopAt: number | null = null;
  connect<T>(target: T): T { return target; }
  start(): void {}
  stop(at: number): void { this.stopAt = at; }
}

/** Contexte audio factice : Node n'a pas Web Audio. */
class FakeContext {
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  oscillators: FakeNode[] = [];
  sources: FakeNode[] = [];
  gains: FakeNode[] = [];
  createGain(): FakeNode { return this.add(this.gains); }
  createOscillator(): FakeNode { return this.add(this.oscillators); }
  createBufferSource(): FakeNode { return this.add(this.sources); }
  createBiquadFilter(): FakeNode { return new FakeNode(); }
  createPeriodicWave(): object { return {}; }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
  private add(list: FakeNode[]): FakeNode {
    const node = new FakeNode();
    list.push(node);
    return node;
  }
}

let ctx: FakeContext;
let sound: GameSound;

beforeEach(() => {
  ctx = new FakeContext();
  sound = new GameSound(ctx as unknown as AudioContext);
});

/** Appelle setEngine à chaque image pendant une durée, en faisant varier la vitesse. */
function drive(seconds: number, from: number, to: number, throttle: number): number[] {
  const pitches: number[] = [];
  const frames = Math.round(seconds * 60);
  for (let i = 1; i <= frames; i++) {
    ctx.currentTime += 1 / 60;
    sound.setEngine(from + ((to - from) * i) / frames, throttle);
    pitches.push(ctx.oscillators[0]!.frequency.value);
  }
  return pitches;
}

/** Nombre de chutes nettes du régime, donc de rapports montés. */
const drops = (pitches: number[]) => pitches.filter((hz, i) => i > 0 && hz < pitches[i - 1]! * 0.85).length;

describe('moteur', () => {
  it('le ton suit la vitesse et le volume suit l’accélérateur', () => {
    sound.setEngine(0, 0);
    const hz = ctx.oscillators[0]!.frequency.value;
    const volume = ctx.gains[1]!.gain.value;
    sound.setEngine(0.2, 1);
    expect(ctx.oscillators[0]!.frequency.value).toBeGreaterThan(hz);
    expect(ctx.gains[1]!.gain.value).toBeGreaterThan(volume);
  });

  it('monte trois rapports en accélérant jusqu’à la vitesse maximale', () => {
    expect(drops(drive(2, 0, 1, 1))).toBe(3);
  });

  it('rétrograde en ralentissant et revient au ralenti', () => {
    drive(2, 0, 1, 1);
    const pitches = drive(2, 1, 0, 0);
    const rises = pitches.filter((hz, i) => i > 0 && hz > pitches[i - 1]! * 1.15).length;
    expect(rises).toBe(3);
    expect(pitches.at(-1)).toBeCloseTo((1000 / 60) * 2);
  });

  it('ne change pas de rapport en boucle à vitesse constante', () => {
    drive(1, 0, 0.52, 1);
    const before = ctx.sources.length;
    drive(5, 0.5, 0.5, 1);
    expect(ctx.sources.length - before).toBeLessThanOrEqual(3);
  });

  it('le turbo souffle quand on lâche les gaz, une seule fois', () => {
    drive(3, 0.9, 0.9, 1);
    const before = ctx.sources.length;
    drive(2, 0.9, 0.9, 0);
    expect(ctx.sources.length - before).toBe(1);
  });

  it('borne les valeurs hors limites et invalides', () => {
    for (const value of [5, -5, NaN, Infinity]) {
      sound.setEngine(value, value);
      const hz = ctx.oscillators[0]!.frequency.value;
      expect(hz).toBeGreaterThan(0);
      expect(hz).toBeLessThanOrEqual((7700 / 60) * 2);
    }
  });

  it('stop() arrête le moteur, sans effet s’il est déjà coupé, et setEngine() le relance', () => {
    sound.stop();
    sound.setEngine(0, 0);
    sound.stop();
    sound.stop();
    expect([...ctx.oscillators, ...ctx.sources].every((n) => n.stopAt !== null)).toBe(true);
    sound.setEngine(0, 0);
    expect(ctx.oscillators).toHaveLength(4);
  });
});

describe('sons courts', () => {
  it('le bip du départ est plus aigu', () => {
    sound.countdown(false);
    sound.countdown(true);
    expect(ctx.oscillators[1]!.frequency.value).toBeGreaterThan(ctx.oscillators[0]!.frequency.value);
  });

  it('ignore un choc nul et les chocs trop rapprochés', () => {
    sound.hit(0);
    expect(ctx.sources).toHaveLength(0);
    sound.hit(1);
    ctx.currentTime = 0.05;
    sound.hit(1);
    expect(ctx.sources).toHaveLength(1);
    ctx.currentTime = 0.2;
    sound.hit(1);
    expect(ctx.sources).toHaveLength(2);
  });

  it('la mélodie monte en cas de victoire et descend sinon', () => {
    sound.finish(true);
    const win = ctx.oscillators.map((o) => o.frequency.value);
    ctx.oscillators = [];
    sound.finish(false);
    const lose = ctx.oscillators.map((o) => o.frequency.value);
    expect(win).toEqual([...win].sort((a, b) => a - b));
    expect(lose).toEqual([...lose].sort((a, b) => b - a));
  });
});

it('setMuted() coupe puis rétablit le volume général', () => {
  const master = ctx.gains[0]!.gain;
  const volume = master.value;
  sound.setMuted(true);
  expect(master.value).toBe(0);
  sound.setMuted(false);
  expect(master.value).toBe(volume);
});
