import { ENGINES } from './engines';
import { renderEngineLoop } from './engineLoop';
import { clamp01, Gearbox } from './gearbox';
import { renderCheer, renderMurmur } from './crowd';
import { outsideZone, type Zone } from './scenery';
import type { CarModel, CarState } from './types';

/** Son des voitures lointaines et du public : pas besoin de plus d'aigus, et deux fois moins de calcul. */
const RATE = 24000;
/** Régimes des deux boucles d'une voiture adverse, du ralenti (0) au maximum (1). */
const LOOP_STEPS = [0.25, 0.8] as const;
/** Au-delà de cette distance, on n'entend plus une voiture. */
const REACH = 1500;
/** Distance où une voiture a perdu la moitié de son volume. */
const HALF = 130;
/** Vitesse du son, en pixels par seconde : une voiture de 40 pixels mesure 4,5 mètres. */
const SOUND_SPEED = 3000;
const RIVAL_VOLUME = 0.75;
const MURMUR_VOLUME = 0.95;
const CHEER_VOLUME = 1.6;
/** Distance où le public a perdu la moitié de son volume, et portée au-delà de laquelle il se tait. */
const CROWD_HALF = 260;
const CROWD_REACH = 2200;
/** Le public réagit quand le joueur passe devant lui, mais pas sans arrêt. */
const PASSING = 420;
const MIN_CHEER_GAP = 5;
const SMOOTHING = 0.06;

/** Volume selon la distance, de 1 tout près à 0 hors de portée. */
export const fade = (distance: number, half: number, reach: number): number =>
  (half / (half + distance)) * clamp01((reach - distance) / (reach * 0.35));

/** Côté d'où vient un son, de -1 (gauche) à 1 (droite), pour qui regarde dans la direction `heading`. */
export function sideOf(ear: CarState, at: { x: number; y: number }): number {
  const [dx, dy] = [at.x - ear.x, at.y - ear.y];
  // Très près, le son vient de partout.
  return (dy * Math.cos(ear.heading) - dx * Math.sin(ear.heading)) / Math.max(60, Math.hypot(dx, dy));
}

/** Effet Doppler : plus aigu quand la voiture s'approche, plus grave quand elle s'éloigne. */
export function doppler(ear: CarState, car: CarState): number {
  const [dx, dy] = [ear.x - car.x, ear.y - car.y];
  const distance = Math.max(60, Math.hypot(dx, dy));
  const along = (v: CarState) => (v.vx * dx + v.vy * dy) / distance;
  return Math.min(1.4, Math.max(0.7, (SOUND_SPEED - along(ear)) / (SOUND_SPEED - along(car))));
}

/** Les voitures les plus proches, `count` au plus. Une voiture déjà entendue garde sa place à distance presque égale. */
export function chooseHeard(distances: readonly number[], heard: ReadonlySet<number>, count: number): number[] {
  const rank = (i: number) => distances[i]! * (heard.has(i) ? 0.8 : 1);
  return distances.flatMap((d, i) => (d < REACH ? [i] : [])).sort((a, b) => rank(a) - rank(b)).slice(0, count);
}

interface Voice {
  box: Gearbox;
  sources: { node: AudioBufferSourceNode; gain: GainNode; rpm: number }[];
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
  lastSpeed: number;
  gas: number;
}

interface Crowd {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  /** Les acclamations passent par ici : même distance et même côté que le murmure. */
  cheers: GainNode;
  pan: StereoPannerNode;
}

export interface Rival {
  state: CarState;
  maxSpeed: number;
}

/** Ce qu'on entend autour du joueur : les autres voitures et le public des tribunes. */
export class Surroundings {
  private readonly loops = new Map<CarModel, { rpm: number; buffer: AudioBuffer }[]>();
  /** Voix du public, fabriquées à la première course. */
  private people: { murmur: AudioBuffer; cheers: AudioBuffer[] } | null = null;
  private models: CarModel[] = [];
  private stands: readonly Zone[] = [];
  private readonly voices = new Map<number, Voice>();
  private crowd: Crowd | null = null;
  private updatedAt = 0;
  private lastCheer = -Infinity;
  private wasPassing = false;

  /** `count` : voitures entendues à la fois. */
  constructor(private readonly ctx: AudioContext, private readonly out: AudioNode, private readonly count: number) {}

  private gather(): { murmur: AudioBuffer; cheers: AudioBuffer[] } {
    // Les deux oreilles n'entendent pas le même moment de la boucle : le public paraît large.
    const wave = renderMurmur(RATE);
    const murmur = this.ctx.createBuffer(2, wave.length, RATE);
    const half = Math.floor(wave.length / 2);
    murmur.getChannelData(0).set(wave);
    murmur.getChannelData(1).set(wave.subarray(half));
    murmur.getChannelData(1).set(wave.subarray(0, half), wave.length - half);
    return { murmur, cheers: [0, 1].map(() => this.store(renderCheer(RATE))) };
  }

  /** Prépare une course : les voitures adverses, dans l'ordre de `update`, et les tribunes. */
  setRace(models: CarModel[], stands: readonly Zone[]): void {
    this.stop();
    this.models = models;
    this.stands = stands;
    this.people ??= this.gather();
    this.wasPassing = false;
    for (const model of new Set(models)) this.loopsFor(model);
  }

  /** À appeler à chaque image. `waiting` : sur la grille, les pilotes donnent des coups de gaz. */
  update(ear: CarState, rivals: readonly Rival[], waiting: boolean): void {
    const now = this.ctx.currentTime;
    const dt = Math.min(0.1, now - this.updatedAt);
    this.updatedAt = now;
    const distances = rivals.map(({ state }) => Math.hypot(state.x - ear.x, state.y - ear.y));
    const chosen = new Set(chooseHeard(distances, new Set(this.voices.keys()), this.count));
    for (const [i, voice] of this.voices) if (!chosen.has(i)) this.silence(i, voice);
    for (const i of chosen) this.follow(i, rivals[i]!, ear, distances[i]!, waiting, now, dt);
    this.listenToCrowd(ear, now);
  }

  /** Les tribunes crient, force de 0 à 1. */
  cheer(strength: number): void {
    const now = this.ctx.currentTime;
    if (!this.crowd || !this.people || now - this.lastCheer < 1.5) return;
    this.lastCheer = now;
    const source = this.ctx.createBufferSource();
    source.buffer = this.people.cheers[Math.floor(Math.random() * this.people.cheers.length)]!;
    source.playbackRate.value = 0.94 + 0.12 * Math.random();
    const gain = this.ctx.createGain();
    gain.gain.value = CHEER_VOLUME * clamp01(strength);
    source.connect(gain).connect(this.crowd.cheers);
    source.start();
  }

  /** Une voiture adverse qui pétarade, si on l'entend. */
  pop(i: number, buffer: AudioBuffer, volume: number): void {
    const voice = this.voices.get(i);
    if (!voice) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = volume * 2;
    source.connect(gain).connect(voice.gain);
    source.start();
  }

  /** Tout se tait en douceur. update() fait tout repartir. */
  stop(): void {
    for (const [i, voice] of this.voices) this.silence(i, voice);
    if (!this.crowd) return;
    const { source, gain, cheers } = this.crowd;
    this.crowd = null;
    this.glide(gain.gain, 0);
    this.glide(cheers.gain, 0);
    source.stop(this.ctx.currentTime + SMOOTHING * 8);
  }

  private follow(i: number, { state, maxSpeed }: Rival, ear: CarState, distance: number, waiting: boolean, now: number, dt: number): void {
    const speed = Math.hypot(state.vx, state.vy);
    let voice = this.voices.get(i);
    if (!voice) this.voices.set(i, (voice = this.start(this.models[i]!, speed)));
    const { box, sources, filter, gain, pan } = voice;
    const { profile } = box;
    const push = dt > 0 ? (speed - voice.lastSpeed) / dt : 0;
    voice.lastSpeed = speed;
    // On ne connaît pas l'accélérateur des autres : il se devine à la vitesse qui monte ou qui baisse.
    const wanted = waiting ? clamp01(Math.sin(now * (1.7 + (i % 5) * 0.31) + i * 2) * 3 - 1.6) : push < -45 ? 0 : speed > maxSpeed * 0.9 || push > 12 ? 1 : 0.45;
    voice.gas += (wanted - voice.gas) * (1 - Math.exp(-dt / 0.09));
    box.update(speed / maxSpeed, voice.gas, dt);
    const revs = box.rpm / profile.maxRpm;
    const pitch = doppler(ear, state);
    const high = clamp01((box.rpm - sources[0]!.rpm) / (sources[1]!.rpm - sources[0]!.rpm));
    sources.forEach(({ node, gain: share, rpm }, n) => {
      this.glide(node.playbackRate, (box.rpm / rpm) * pitch);
      this.glide(share.gain, n === 0 ? 1 - high : high);
    });
    // L'air étouffe les aigus avec la distance.
    this.glide(filter.frequency, 500 + (900 + (profile.brightness - 1400) * voice.gas * revs) * fade(distance, 420, REACH * 1.4));
    this.glide(gain.gain, RIVAL_VOLUME * profile.volume * fade(distance, HALF, REACH) * (box.shifting ? profile.shiftCut : 1) * (0.35 + 0.25 * revs + 0.4 * voice.gas));
    this.glide(pan.pan, 0.85 * sideOf(ear, state));
  }

  private listenToCrowd(ear: CarState, now: number): void {
    if (this.stands.length === 0 || !this.people) return;
    const crowd = (this.crowd ??= this.startCrowd(this.people.murmur));
    const distances = this.stands.map((zone) => outsideZone(zone, ear));
    const nearest = Math.min(...distances);
    const loud = fade(nearest, CROWD_HALF, CROWD_REACH);
    this.glide(crowd.gain.gain, MURMUR_VOLUME * loud, 0.15);
    this.glide(crowd.cheers.gain, loud, 0.15);
    this.glide(crowd.filter.frequency, 900 + 7000 * loud, 0.15);
    this.glide(crowd.pan.pan, 0.7 * sideOf(ear, this.stands[distances.indexOf(nearest)]!), 0.15);
    const passing = nearest < PASSING && Math.hypot(ear.vx, ear.vy) > 150;
    if (passing && !this.wasPassing && now - this.lastCheer > MIN_CHEER_GAP) this.cheer(0.45 + 0.3 * Math.random());
    this.wasPassing = passing;
  }

  private startCrowd(murmur: AudioBuffer): Crowd {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = murmur;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const cheers = ctx.createGain();
    cheers.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const pan = ctx.createStereoPanner();
    source.connect(gain).connect(filter);
    cheers.connect(filter);
    filter.connect(pan).connect(this.out);
    source.start();
    return { source, filter, gain, cheers, pan };
  }

  private start(model: CarModel, speed: number): Voice {
    const { ctx } = this;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    filter.connect(gain).connect(pan).connect(this.out);
    const sources = this.loopsFor(model).map(({ rpm, buffer }) => {
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      const share = ctx.createGain();
      share.gain.value = 0;
      node.connect(share).connect(filter);
      node.start();
      return { node, gain: share, rpm };
    });
    return { box: new Gearbox(ENGINES[model]), sources, filter, gain, pan, lastSpeed: speed, gas: 0 };
  }

  private silence(i: number, { gain, sources }: Voice): void {
    this.voices.delete(i);
    this.glide(gain.gain, 0);
    for (const { node } of sources) node.stop(this.ctx.currentTime + SMOOTHING * 8);
  }

  private loopsFor(model: CarModel): { rpm: number; buffer: AudioBuffer }[] {
    let loops = this.loops.get(model);
    if (!loops) {
      const profile = ENGINES[model];
      loops = LOOP_STEPS.map((step) => {
        const rpm = Math.round(profile.idleRpm + (profile.maxRpm - profile.idleRpm) * step);
        return { rpm, buffer: this.store(renderEngineLoop(profile, rpm, RATE)) };
      });
      this.loops.set(model, loops);
    }
    return loops;
  }

  private store(wave: Float32Array<ArrayBuffer>): AudioBuffer {
    const buffer = this.ctx.createBuffer(1, wave.length, RATE);
    buffer.getChannelData(0).set(wave);
    return buffer;
  }

  private glide(param: AudioParam, target: number, smoothing = SMOOTHING): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(target, now, smoothing);
  }
}
