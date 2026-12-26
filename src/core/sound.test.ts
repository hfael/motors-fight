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

describe('moteur', () => {
  it('le ton suit la vitesse et le volume suit l’accélérateur', () => {
    sound.setEngine(0, 0);
    const hz = ctx.oscillators[0]!.frequency.value;
    const volume = ctx.gains[1]!.gain.value;
    sound.setEngine(1, 1);
    expect(ctx.oscillators[0]!.frequency.value).toBeGreaterThan(hz);
    expect(ctx.gains[1]!.gain.value).toBeGreaterThan(volume);
  });

  it('garde les mêmes oscillateurs d’une image à l’autre', () => {
    for (let i = 0; i < 10; i++) sound.setEngine(i / 10, 1);
    expect(ctx.oscillators).toHaveLength(2);
  });

  it('borne les valeurs hors limites et invalides', () => {
    sound.setEngine(1, 1);
    const max = ctx.oscillators[0]!.frequency.value;
    sound.setEngine(5, 5);
    expect(ctx.oscillators[0]!.frequency.value).toBe(max);
    sound.setEngine(NaN, NaN);
    expect(Number.isFinite(ctx.oscillators[0]!.frequency.value)).toBe(true);
  });

  it('stop() arrête le moteur, sans effet s’il est déjà coupé, et setEngine() le relance', () => {
    sound.stop();
    sound.setEngine(1, 1);
    sound.stop();
    sound.stop();
    expect(ctx.oscillators.every((o) => o.stopAt !== null)).toBe(true);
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
