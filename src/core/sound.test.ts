import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderEngineLoop } from './engineLoop';
import { ENGINES } from './engines';
import { GameSound } from './sound';
import type { CarModel } from './types';

const MODELS = Object.keys(ENGINES) as CarModel[];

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
  loop = false;
  threshold = new FakeParam();
  ratio = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  playbackRate = new FakeParam();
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
  createConvolver(): FakeNode { return new FakeNode(); }
  createDynamicsCompressor(): FakeNode { return new FakeNode(); }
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
  // Sans hasard, le régime ne tremble pas : on peut le mesurer.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  ctx = new FakeContext();
  sound = new GameSound(ctx as unknown as AudioContext, 3);
  firstLoop = 0;
  model = 'rossa';
});

afterEach(() => vi.restoreAllMocks());

/** Régime entendu : la première boucle est enregistrée au ralenti. */
let firstLoop = 0;
let model: CarModel = 'rossa';
const rpm = () => ctx.sources[firstLoop]!.playbackRate.value * ENGINES[model].idleRpm;

/** Choisit une voiture et lance son moteur. */
function start(next: CarModel): void {
  model = next;
  sound.setCar(next);
  firstLoop = ctx.sources.length;
  sound.setEngine(0, 0);
}

/** Appelle setEngine à chaque image pendant une durée, en faisant varier la vitesse. */
function drive(seconds: number, from: number, to: number, throttle: number): number[] {
  const pitches: number[] = [];
  const frames = Math.round(seconds * 60);
  for (let i = 1; i <= frames; i++) {
    ctx.currentTime += 1 / 60;
    sound.setEngine(from + ((to - from) * i) / frames, throttle);
    pitches.push(rpm());
  }
  return pitches;
}

describe.each(MODELS)('moteur %s', (name) => {
  const { idleRpm, maxRpm, gears } = ENGINES[name];

  it('part du ralenti, et le régime et le volume montent avec les gaz', () => {
    const gains = ctx.gains.length;
    start(name);
    expect(rpm()).toBeCloseTo(idleRpm);
    const volume = ctx.gains[gains]!.gain.value;
    drive(0.5, 0.1, 0.1, 1);
    expect(rpm()).toBeGreaterThan(idleRpm * 2);
    expect(ctx.gains[gains]!.gain.value).toBeGreaterThan(volume);
  });

  it('monte tous ses rapports en 2,5 à 8 secondes, puis reste sur le dernier', () => {
    start(name);
    const all = drive(8, 1, 1, 1);
    const shifts = all.flatMap((v, i) => (i > 0 && v < all[i - 1]! * 0.95 ? [i / 60] : []));
    expect(shifts).toHaveLength(gears.length - 1);
    expect(shifts.at(-1)).toBeGreaterThan(2.5);
    expect(rpm()).toBeGreaterThan(maxRpm * 0.9);
    const total = ctx.sources.length;
    drive(5, 1, 1, 1);
    expect(ctx.sources.length).toBe(total);
  });

  it('pétarade une seule fois au lâcher de gaz, puis revient au ralenti', () => {
    start(name);
    drive(8, 0.95, 0.95, 1);
    const before = ctx.sources.length;
    drive(2, 0.95, 0.95, 0);
    const after = ctx.sources.length;
    expect(after - before).toBeGreaterThanOrEqual(ENGINES[name].pops);
    drive(2, 0.95, 0.95, 0);
    expect(ctx.sources.length).toBe(after);
    drive(5, 0, 0, 0);
    expect(rpm()).toBeCloseTo(idleRpm);
  });

  it('annonce chaque détonation au moment où on l’entend, puis plus rien', () => {
    const sizes: number[] = [];
    sound.onPop = (size) => sizes.push(size);
    start(name);
    drive(8, 0.95, 0.95, 1);
    sizes.length = 0;
    ctx.currentTime += 1 / 60;
    sound.setEngine(0.95, 0);
    expect(sizes).toHaveLength(0);
    drive(4, 0.95, 0.95, 0);
    expect(sizes).toHaveLength(ENGINES[name].pops);
    expect(sizes.every((size) => size >= 0 && size <= 1)).toBe(true);
    drive(2, 0.95, 0.95, 0);
    expect(sizes).toHaveLength(ENGINES[name].pops);
  });

  it('ne change pas de rapport en boucle à vitesse constante', () => {
    start(name);
    drive(8, gears[2]!, gears[2]!, 1);
    const before = ctx.sources.length;
    drive(8, gears[2]!, gears[2]! * 0.98, 1);
    expect(ctx.sources.length).toBe(before);
  });

  it.each([0, 0.5, 1])('boucle à %f du régime : bon volume, sans saturation, raccord sans saut', (step) => {
    const wave = renderEngineLoop(ENGINES[name], idleRpm + (maxRpm - idleRpm) * step, 44100);
    const rms = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
    expect(rms).toBeGreaterThan(0.12);
    expect(rms).toBeLessThan(0.22);
    const steps = wave.map((x, i) => Math.abs(x - wave[(i + 1) % wave.length]!));
    expect(steps.at(-1)).toBeLessThanOrEqual(Math.max(...steps.slice(0, -1)));
  });
});

describe('GameSound', () => {
  it('borne les valeurs hors limites et invalides', () => {
    for (const value of [5, -5, NaN, Infinity]) {
      sound.setEngine(value, value);
      expect(rpm()).toBeGreaterThanOrEqual(999);
      expect(rpm()).toBeLessThanOrEqual(7751);
    }
  });

  it('stop() arrête le moteur, sans effet s’il est déjà coupé, et setEngine() le relance', () => {
    sound.stop();
    sound.setEngine(0, 0);
    sound.stop();
    sound.stop();
    const nodes = [...ctx.oscillators, ...ctx.sources];
    expect(nodes.every((n) => n.stopAt !== null)).toBe(true);
    sound.setEngine(0, 0);
    expect(ctx.oscillators.length + ctx.sources.length).toBe(nodes.length * 2);
  });

  it('setCar() coupe le moteur précédent, et ne fait rien si la voiture est la même', () => {
    sound.setEngine(0, 0);
    sound.setCar('rossa');
    expect(ctx.sources[0]!.stopAt).toBeNull();
    sound.setCar('toro');
    expect(ctx.sources[0]!.stopAt).not.toBeNull();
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
