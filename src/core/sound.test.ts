import { beforeEach, describe, expect, it } from 'vitest';
import { renderEngineLoop } from './engineLoop';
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
  loop = false;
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

/** Régime entendu : la première boucle est enregistrée à 1000 tours. */
const rpm = () => ctx.sources[0]!.playbackRate.value * 1000;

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

/** Nombre de chutes nettes du régime, donc de rapports montés. */
const drops = (pitches: number[]) => pitches.filter((hz, i) => i > 0 && hz < pitches[i - 1]! * 0.85).length;

describe('moteur', () => {
  it('le régime suit la vitesse et le volume suit l’accélérateur', () => {
    sound.setEngine(0, 0);
    expect(rpm()).toBe(1000);
    const volume = ctx.gains[1]!.gain.value;
    drive(0.5, 0.2, 0.2, 1);
    expect(rpm()).toBeGreaterThan(3000);
    expect(ctx.gains[1]!.gain.value).toBeGreaterThan(volume);
  });

  it('monte les 5 rapports en 4 à 7 secondes, même si la voiture accélère plus vite', () => {
    expect(drops(drive(3, 1, 1, 1))).toBeLessThan(4);
    expect(drops(drive(4, 1, 1, 1))).toBeGreaterThan(0);
    const total = ctx.sources.length;
    drive(5, 1, 1, 1);
    expect(ctx.sources.length).toBe(total);
    expect(rpm()).toBeGreaterThan(7000);
  });

  it('rétrograde en ralentissant et revient au ralenti', () => {
    drive(8, 1, 1, 1);
    const pitches = drive(4, 0, 0, 0);
    expect(pitches.filter((v, i) => i > 0 && v > pitches[i - 1]! * 1.1).length).toBeGreaterThanOrEqual(2);
    expect(pitches.at(-1)).toBeCloseTo(1000);
  });

  it('ne change pas de rapport en boucle à vitesse constante', () => {
    drive(8, 0.4, 0.4, 1);
    const before = ctx.sources.length;
    drive(8, 0.39, 0.4, 1);
    expect(ctx.sources.length - before).toBeLessThanOrEqual(3);
  });

  it('souffle et pétarade une seule fois quand on lâche les gaz', () => {
    drive(8, 0.9, 0.9, 1);
    const before = ctx.sources.length;
    drive(2, 0.9, 0.9, 0);
    expect(ctx.sources.length - before).toBe(6);
  });

  it('borne les valeurs hors limites et invalides', () => {
    for (const value of [5, -5, NaN, Infinity]) {
      sound.setEngine(value, value);
      expect(rpm()).toBeGreaterThanOrEqual(1000);
      expect(rpm()).toBeLessThanOrEqual(7700);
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
});

describe('renderEngineLoop', () => {
  it.each([1000, 4000, 7700])('à %i tours : même volume, sans saturation, et raccord sans saut', (speed) => {
    const wave = renderEngineLoop(speed, 44100);
    const rms = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
    expect(rms).toBeGreaterThan(0.14);
    expect(rms).toBeLessThan(0.22);
    const steps = wave.map((x, i) => Math.abs(x - wave[(i + 1) % wave.length]!));
    expect(steps.at(-1)).toBeLessThanOrEqual(Math.max(...steps.slice(0, -1)));
    expect(Math.max(...wave.map(Math.abs))).toBeLessThan(0.63);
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
