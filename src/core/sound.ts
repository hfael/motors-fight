import { renderFlutter, renderPop } from './effects';
import { renderEngineLoop } from './engineLoop';
import { ENGINES, type EngineProfile } from './engines';
import type { CarModel } from './types';

/** Volume général, modéré. */
const MASTER_VOLUME = 0.4;

/** Régimes des boucles fabriquées, du ralenti (0) au maximum (1). Entre deux, on passe en fondu. */
const LOOP_STEPS: readonly number[] = [0, 0.2, 0.45, 0.74, 1];

/** On rétrograde sous cette fraction de la vitesse maximale du rapport inférieur. */
const DOWNSHIFT_AT = 0.75;
/**
 * Le moteur entendu suit la vitesse avec un léger retard, pour que tous les rapports s'entendent :
 * environ 5 s pour les monter tous (climbRate), 2 s pour redescendre.
 */
const FALL_RATE = 0.5;

/** Moteur : part du volume au ralenti. */
const IDLE_VOLUME = 0.3;

/** Durées en secondes : montée d'un son, lissage des réglages. */
const ATTACK = 0.006;
const SMOOTHING = 0.05;
const MIN_SHIFT_GAP = 0.4;
/** Durée du coup de gaz donné en rétrogradant. */
const BLIP_TIME = 0.16;
/** Temps que met le turbo à se charger. */
const TURBO_LAG = 0.6;
/** Écarts minimaux entre deux chocs, et entre deux lâchers de gaz. */
const MIN_HIT_GAP = 0.1;
const MIN_LIFT_GAP = 0.6;
/** Détonations d'échappement fabriquées, de la plus petite à la plus grosse. */
const POP_SIZES: readonly number[] = [0, 0.25, 0.5, 0.75, 1];

interface Loop {
  rpm: number;
  buffer: AudioBuffer;
}

interface Engine {
  profile: EngineProfile;
  loops: { source: AudioBufferSourceNode; gain: GainNode; rpm: number }[];
  hiss: AudioBufferSourceNode;
  whistle: OscillatorNode;
  whine: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  hissFilter: BiquadFilterNode;
  hissGain: GainNode;
  whistleGain: GainNode;
  whineGain: GainNode;
  gear: number;
  shiftedAt: number;
  downshift: boolean;
  /** Accélérateur ouvert au moins une fois depuis le dernier lâcher. */
  loaded: boolean;
  /** Vitesse entendue, en retard sur la vraie. */
  speed: number;
  /** Charge du turbo, de 0 à 1. */
  boost: number;
  updatedAt: number;
}

/** Ramène une valeur entre 0 et 1. Une valeur invalide (NaN) devient 0. */
function clamp01(value: number): number {
  return value > 0 ? Math.min(value, 1) : 0;
}

/** Part de la boucle i à ce régime, de 0 à 1. Deux boucles voisines se partagent le son. */
function loopWeight(loops: { rpm: number }[], rpm: number, i: number): number {
  const at = loops[i]!.rpm;
  const next = loops[rpm < at ? i - 1 : i + 1]?.rpm;
  if (next === undefined) return 1;
  return clamp01(1 - Math.abs(rpm - at) / Math.abs(next - at));
}

/** Sons du jeu, fabriqués avec Web Audio, sans fichier audio. */
export class GameSound {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private readonly pops: AudioBuffer[];
  private readonly flutter: AudioBuffer;
  /** Boucles déjà fabriquées, pour chaque voiture. */
  private readonly loops = new Map<CarModel, Loop[]>();
  private model: CarModel = 'rossa';
  private engine: Engine | null = null;
  private lastHit = -Infinity;
  private lastLift = -Infinity;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = MASTER_VOLUME;
    this.master.connect(ctx.destination);

    this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.5), ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    const store = (wave: Float32Array<ArrayBuffer>): AudioBuffer => {
      const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
      buffer.getChannelData(0).set(wave);
      return buffer;
    };
    this.pops = POP_SIZES.map((size) => store(renderPop(ctx.sampleRate, size)));
    this.flutter = store(renderFlutter(ctx.sampleRate));
  }

  /** Choisit le moteur entendu. La première fois, sa fabrication prend une fraction de seconde. */
  setCar(model: CarModel): void {
    if (model !== this.model) this.stop();
    this.model = model;
    this.loopsFor(model);
  }

  /** À appeler à chaque image. Démarre le moteur s'il est coupé, y compris après stop(). */
  setEngine(speedRatio: number, throttle: number): void {
    const target = clamp01(speedRatio);
    const gas = clamp01(throttle);
    const now = this.ctx.currentTime;
    const engine = (this.engine ??= this.startEngine());
    const { profile } = engine;
    const dt = Math.min(0.1, now - engine.updatedAt);
    engine.updatedAt = now;

    const climb = profile.climbRate * (1 - 0.5 * engine.speed) * dt;
    engine.speed += Math.min(climb, Math.max(-FALL_RATE * dt, target - engine.speed));

    this.changeGear(engine, gas);
    const sinceShift = now - engine.shiftedAt;
    const shifting = !engine.downshift && sinceShift < profile.shiftTime;
    const blip = engine.downshift && sinceShift < BLIP_TIME;

    const top = profile.gears[engine.gear] ?? 1;
    // En première, l'embrayage patine : le régime monte avec les gaz avant la vitesse.
    const slip = engine.gear === 0 ? profile.idleRpm + (profile.launchRpm - profile.idleRpm) * gas : profile.idleRpm;
    const rpm = Math.min(profile.maxRpm, Math.max(slip, (engine.speed / top) * profile.maxRpm * (blip ? 1.06 : 1)));
    const revs = rpm / profile.maxRpm;

    if (gas > 0.5 && revs > 0.45) engine.loaded = true;
    if (gas < 0.2 && engine.loaded) this.lift(engine, revs);
    engine.boost += (gas * revs - engine.boost) * (1 - Math.exp(-dt / TURBO_LAG));

    engine.loops.forEach((loop, i) => {
      this.glide(loop.source.playbackRate, rpm / loop.rpm);
      this.glide(loop.gain.gain, loopWeight(engine.loops, rpm, i));
    });
    const load = blip ? Math.max(gas, 0.7) : gas;
    this.glide(engine.filter.frequency, 700 + 1600 * revs + (profile.brightness - 2300) * load * revs);
    const volume = profile.volume * (IDLE_VOLUME + (1 - IDLE_VOLUME) * (0.25 * revs + load * (0.35 + 0.4 * revs)));
    this.glide(engine.gain.gain, shifting ? volume * profile.shiftCut : volume, shifting ? 0.012 : blip ? 0.03 : SMOOTHING);

    const boost = engine.boost * profile.turbo;
    this.glide(engine.hissFilter.frequency, 1500 + 2500 * engine.boost);
    this.glide(engine.hissGain.gain, 0.06 * boost);
    this.glide(engine.whistle.frequency, 2200 + 4200 * engine.boost);
    this.glide(engine.whistleGain.gain, 0.012 * boost * engine.boost);
    // Les pignons sifflent avec la vitesse de la voiture, à une hauteur qui dépend du rapport.
    this.glide(engine.whine.frequency, 150 + 2100 * engine.speed * (1 - 0.05 * engine.gear));
    this.glide(engine.whineGain.gain, 0.02 * profile.whine * engine.speed);
  }

  /** Bip du compte à rebours, plus aigu et plus long au départ. */
  countdown(final: boolean): void {
    this.note(final ? 880 : 440, this.ctx.currentTime, final ? 0.6 : 0.2, 0.35, 'triangle');
  }

  /** Choc, force de 0 à 1. Les chocs trop rapprochés sont ignorés, par exemple en frottant un mur. */
  hit(strength: number): void {
    const force = clamp01(strength);
    const now = this.ctx.currentTime;
    if (force === 0 || now - this.lastHit < MIN_HIT_GAP) return;
    this.lastHit = now;

    const duration = 0.12 + 0.2 * force;

    this.burst(now, duration, 0.7 * force, 'lowpass', 500 + 2000 * force, 300 + 700 * force);

    const thump = this.ctx.createOscillator();
    thump.frequency.setValueAtTime(130, now);
    thump.frequency.exponentialRampToValueAtTime(45, now + duration);
    thump.connect(this.envelope(now, duration, 0.7 * force));
    thump.start(now);
    thump.stop(now + duration);
  }

  /** Courte mélodie d'arrivée : montante en cas de victoire, descendante sinon. */
  finish(won: boolean): void {
    const melody = won ? [523.25, 659.25, 783.99, 1046.5] : [392, 349.23, 293.66];
    const step = won ? 0.14 : 0.22;
    const start = this.ctx.currentTime;
    melody.forEach((hz, i) => {
      const last = i === melody.length - 1;
      this.note(hz, start + i * step, last ? 0.6 : step, 0.4, 'triangle');
    });
  }

  /** Coupe ou rétablit tous les sons, en douceur. */
  setMuted(muted: boolean): void {
    this.glide(this.master.gain, muted ? 0 : MASTER_VOLUME);
  }

  /** Coupe le moteur. Une mélodie ou un choc en cours va jusqu'au bout. */
  stop(): void {
    if (!this.engine) return;
    const { loops, hiss, whistle, whine, gain, hissGain, whistleGain, whineGain } = this.engine;
    this.engine = null;
    for (const node of [gain, hissGain, whistleGain, whineGain]) this.glide(node.gain, 0);
    const end = this.ctx.currentTime + SMOOTHING * 10;
    for (const source of [...loops.map((loop) => loop.source), hiss, whistle, whine]) source.stop(end);
  }

  private loopsFor(model: CarModel): Loop[] {
    let loops = this.loops.get(model);
    if (!loops) {
      const profile = ENGINES[model];
      loops = LOOP_STEPS.map((step) => {
        const rpm = Math.round(profile.idleRpm + (profile.maxRpm - profile.idleRpm) * step);
        const wave = renderEngineLoop(profile, rpm, this.ctx.sampleRate);
        const buffer = this.ctx.createBuffer(1, wave.length, this.ctx.sampleRate);
        buffer.getChannelData(0).set(wave);
        return { rpm, buffer };
      });
      this.loops.set(model, loops);
    }
    return loops;
  }

  private startEngine(): Engine {
    const { ctx } = this;
    const profile = ENGINES[this.model];
    const silent = (): GainNode => {
      const node = ctx.createGain();
      node.gain.value = 0;
      return node;
    };
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    const gain = silent();
    filter.connect(gain).connect(this.master);

    // Les boucles partent ensemble et tournent au même régime : leurs explosions restent alignées.
    const loops = this.loopsFor(this.model).map(({ rpm, buffer }) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = profile.idleRpm / rpm;
      const loopGain = silent();
      source.connect(loopGain).connect(filter);
      source.start();
      return { source, gain: loopGain, rpm };
    });

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 1500;
    const hissGain = silent();
    hiss.connect(hissFilter).connect(hissGain).connect(this.master);
    hiss.start();

    const tone = (type: OscillatorType, hz: number): [OscillatorNode, GainNode] => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      const toneGain = silent();
      osc.connect(toneGain).connect(this.master);
      osc.start();
      return [osc, toneGain];
    };
    const [whistle, whistleGain] = tone('sine', 2200);
    const [whine, whineGain] = tone('triangle', 150);

    return {
      profile, loops, hiss, whistle, whine, filter, gain, hissFilter, hissGain, whistleGain, whineGain,
      gear: 0, shiftedAt: -Infinity, downshift: false, loaded: false, speed: 0, boost: 0, updatedAt: ctx.currentTime,
    };
  }

  /** Boîte automatique : un rapport à la fois, avec un écart minimal pour ne pas hésiter. */
  private changeGear(engine: Engine, gas: number): void {
    const now = this.ctx.currentTime;
    if (now - engine.shiftedAt < MIN_SHIFT_GAP) return;
    const { gears } = engine.profile;
    const lower = gears[engine.gear - 1];
    if (engine.gear < gears.length - 1 && engine.speed > gears[engine.gear]! * 0.97) {
      engine.gear++;
      engine.downshift = false;
      if (gas > 0.5) this.release(engine);
    } else if (lower !== undefined && engine.speed < lower * DOWNSHIFT_AT) {
      engine.gear--;
      engine.downshift = true;
    } else {
      return;
    }
    engine.shiftedAt = now;
    this.shiftNoise(engine, gas);
  }

  /** Lâcher de gaz : le turbo se vide et l'échappement pétarade, de moins en moins fort. */
  private lift(engine: Engine, revs: number): void {
    const now = this.ctx.currentTime;
    engine.loaded = false;
    if (now - this.lastLift < MIN_LIFT_GAP) return;
    this.lastLift = now;
    this.release(engine);
    const { pops, popVolume } = engine.profile;
    let at = now + 0.1;
    for (let i = 0; i < pops; i++) {
      this.pop(at, popVolume * revs * (1 - (0.6 * i) / pops) * (0.6 + 0.4 * Math.random()));
      // Souvent par deux ou trois coups serrés, comme un vrai échappement.
      at += Math.random() < 0.45 ? 0.035 + 0.02 * Math.random() : 0.1 + 0.14 * Math.random();
    }
  }

  /** Une détonation dans l'échappement. Plus elle est forte, plus elle est grosse et grave. */
  private pop(at: number, volume: number): void {
    const size = clamp01(volume * 0.7 + 0.3 * (Math.random() - 0.5));
    const buffer = this.pops[Math.round(size * (this.pops.length - 1))]!;
    this.play(buffer, at, volume, 0.92 + 0.16 * Math.random());
  }

  /** Joue un son déjà fabriqué. */
  private play(buffer: AudioBuffer, at: number, volume: number, rate: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.master);
    source.start(at);
  }

  /** Bruit du passage de rapport, propre à chaque boîte. */
  private shiftNoise(engine: Engine, gas: number): void {
    const now = this.ctx.currentTime;
    const { gearbox } = engine.profile;
    if (gearbox === 'manual') {
      // Le levier quitte sa grille, puis s'enclenche.
      this.burst(now, 0.03, 0.4, 'bandpass', 2300, 1700);
      this.burst(now + 0.09, 0.04, 0.6, 'bandpass', 1500, 1000);
      this.note(95, now + 0.09, 0.09, 0.35, 'sine');
    } else if (gearbox === 'dual') {
      // Presque sans coupure : un petit déclic, et l'allumage claque si on accélère.
      this.burst(now, 0.025, 0.25, 'bandpass', 2600, 1900);
      if (gas > 0.5 && !engine.downshift) this.pop(now + 0.03, 0.55);
    } else {
      // Un seul embrayage : à-coup dans la transmission et forte détonation.
      this.note(62, now + 0.05, 0.16, 0.6, 'sine');
      this.burst(now + 0.05, 0.05, 0.6, 'bandpass', 1000, 600);
      if (gas > 0.5 && !engine.downshift) this.pop(now + 0.1, 0.9);
    }
  }

  /** Décharge du turbo, s'il est chargé : souffle, ou sifflement haché « stututu ». */
  private release(engine: Engine): void {
    const { release } = engine.profile;
    if (release === 'none' || engine.boost < 0.4) return;
    const now = this.ctx.currentTime;
    if (release === 'whoosh') this.burst(now, 0.32, 0.4 * engine.boost, 'bandpass', 3000, 800);
    else this.play(this.flutter, now + 0.03, 0.75 * engine.boost, 0.95 + 0.1 * Math.random());
    engine.boost *= 0.3;
  }

  /** Bruit filtré, dont la couleur glisse d'une fréquence à l'autre. */
  private burst(start: number, duration: number, volume: number, type: BiquadFilterType, fromHz: number, toHz: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(fromHz, start);
    filter.frequency.exponentialRampToValueAtTime(toHz, start + duration);
    source.connect(filter).connect(this.envelope(start, duration, volume));
    source.start(start);
    source.stop(start + duration);
  }

  private note(hz: number, start: number, duration: number, volume: number, type: OscillatorType): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz;
    osc.connect(this.envelope(start, duration, volume));
    osc.start(start);
    osc.stop(start + duration);
  }

  /** Volume qui part de 0 et y revient, pour éviter les claquements. */
  private envelope(start: number, duration: number, volume: number): GainNode {
    const node = this.ctx.createGain();
    node.gain.value = 0;
    node.gain.setValueAtTime(0, start);
    node.gain.linearRampToValueAtTime(volume, start + ATTACK);
    node.gain.exponentialRampToValueAtTime(volume * 0.01, start + duration - ATTACK);
    node.gain.linearRampToValueAtTime(0, start + duration);
    node.connect(this.master);
    return node;
  }

  /** Amène un réglage vers une valeur sans saut. */
  private glide(param: AudioParam, target: number, smoothing = SMOOTHING): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(target, now, smoothing);
  }
}
