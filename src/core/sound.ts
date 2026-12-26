import { renderEngineLoop } from './engineLoop';

/** Volume général, modéré. */
const MASTER_VOLUME = 0.4;

/** Moteur : régimes en tours par minute, proches de ceux du V8 biturbo de la F40. */
const IDLE_RPM = 1000;
const LAUNCH_RPM = 3800;
const MAX_RPM = 7700;
/** Régimes des boucles fabriquées. Entre deux, on passe de l'une à l'autre en fondu. */
const LOOP_RPMS: readonly number[] = [1000, 2200, 4000, 6000, 7700];

/** Fraction de la vitesse maximale atteinte au régime maximal, pour chacun des 5 rapports. */
const GEAR_TOPS: readonly number[] = [0.22, 0.4, 0.6, 0.8, 1.04];
/** On rétrograde sous cette fraction de la vitesse maximale du rapport inférieur. */
const DOWNSHIFT_AT = 0.75;
/**
 * La voiture atteint sa vitesse maximale en moins de 2 s, trop vite pour entendre 5 rapports.
 * Le moteur suit donc la vitesse avec du retard : environ 5 s pour monter tous les rapports.
 */
const CLIMB_RATE = 0.28;
const FALL_RATE = 0.5;

/** Moteur : volume au ralenti et à pleins gaz. */
const ENGINE_IDLE_VOLUME = 0.3;
const ENGINE_FULL_VOLUME = 1;

/** Durées en secondes : montée d'un son, lissage des réglages, coupure au changement de rapport. */
const ATTACK = 0.006;
const SMOOTHING = 0.05;
const SHIFT_TIME = 0.14;
const MIN_SHIFT_GAP = 0.4;
/** Temps que met le turbo à se charger. */
const TURBO_LAG = 0.6;
/** Écarts minimaux entre deux chocs, et entre deux lâchers de gaz. */
const MIN_HIT_GAP = 0.1;
const MIN_LIFT_GAP = 0.6;

interface Engine {
  loops: { source: AudioBufferSourceNode; gain: GainNode; rpm: number }[];
  hiss: AudioBufferSourceNode;
  whistle: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  hissFilter: BiquadFilterNode;
  hissGain: GainNode;
  whistleGain: GainNode;
  gear: number;
  shiftedAt: number;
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
function loopWeight(rpm: number, i: number): number {
  const at = LOOP_RPMS[i]!;
  const next = LOOP_RPMS[rpm < at ? i - 1 : i + 1];
  if (next === undefined) return 1;
  return clamp01(1 - Math.abs(rpm - at) / Math.abs(next - at));
}

/** Sons du jeu, fabriqués avec Web Audio, sans fichier audio. */
export class GameSound {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private readonly loops: { rpm: number; buffer: AudioBuffer }[];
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

    this.loops = LOOP_RPMS.map((rpm) => {
      const wave = renderEngineLoop(rpm, ctx.sampleRate);
      const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
      buffer.getChannelData(0).set(wave);
      return { rpm, buffer };
    });
  }

  /** À appeler à chaque image. Démarre le moteur s'il est coupé, y compris après stop(). */
  setEngine(speedRatio: number, throttle: number): void {
    const target = clamp01(speedRatio);
    const gas = clamp01(throttle);
    const now = this.ctx.currentTime;
    const engine = (this.engine ??= this.startEngine());
    const dt = Math.min(0.1, now - engine.updatedAt);
    engine.updatedAt = now;

    const climb = CLIMB_RATE * (1 - 0.5 * engine.speed) * dt;
    engine.speed += Math.min(climb, Math.max(-FALL_RATE * dt, target - engine.speed));

    this.changeGear(engine);
    const shifting = now - engine.shiftedAt < SHIFT_TIME;

    const top = GEAR_TOPS[engine.gear] ?? 1;
    // En première, l'embrayage patine : le régime monte avec les gaz avant la vitesse.
    const slip = engine.gear === 0 ? IDLE_RPM + (LAUNCH_RPM - IDLE_RPM) * gas : IDLE_RPM;
    const rpm = Math.min(MAX_RPM, Math.max(slip, (engine.speed / top) * MAX_RPM));
    const revs = rpm / MAX_RPM;

    if (gas < 0.2 && engine.boost > 0.4) this.lift(engine);
    engine.boost += (gas * revs - engine.boost) * (1 - Math.exp(-dt / TURBO_LAG));

    engine.loops.forEach((loop, i) => {
      this.glide(loop.source.playbackRate, rpm / loop.rpm);
      this.glide(loop.gain.gain, loopWeight(rpm, i));
    });
    this.glide(engine.filter.frequency, 700 + 1600 * revs + 5500 * gas * revs);
    const volume = ENGINE_IDLE_VOLUME + (ENGINE_FULL_VOLUME - ENGINE_IDLE_VOLUME) * (0.25 * revs + gas * (0.35 + 0.4 * revs));
    this.glide(engine.gain.gain, shifting ? volume * 0.3 : volume, shifting ? 0.02 : SMOOTHING);
    this.glide(engine.hissFilter.frequency, 1500 + 2500 * engine.boost);
    this.glide(engine.hissGain.gain, 0.06 * engine.boost);
    this.glide(engine.whistle.frequency, 2200 + 4200 * engine.boost);
    this.glide(engine.whistleGain.gain, 0.012 * engine.boost ** 2);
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
    const { loops, hiss, whistle, gain, hissGain, whistleGain } = this.engine;
    this.engine = null;
    for (const node of [gain, hissGain, whistleGain]) this.glide(node.gain, 0);
    const end = this.ctx.currentTime + SMOOTHING * 10;
    for (const source of [...loops.map((loop) => loop.source), hiss, whistle]) source.stop(end);
  }

  private startEngine(): Engine {
    const { ctx } = this;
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
    const loops = this.loops.map(({ rpm, buffer }) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = IDLE_RPM / rpm;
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

    const whistle = ctx.createOscillator();
    whistle.frequency.value = 2200;
    const whistleGain = silent();
    whistle.connect(whistleGain).connect(this.master);
    whistle.start();

    return {
      loops, hiss, whistle, filter, gain, hissFilter, hissGain, whistleGain,
      gear: 0, shiftedAt: -Infinity, speed: 0, boost: 0, updatedAt: ctx.currentTime,
    };
  }

  /** Boîte automatique : un rapport à la fois, avec un écart minimal pour ne pas hésiter. */
  private changeGear(engine: Engine): void {
    const now = this.ctx.currentTime;
    if (now - engine.shiftedAt < MIN_SHIFT_GAP) return;
    const top = GEAR_TOPS[engine.gear] ?? 1;
    const lower = GEAR_TOPS[engine.gear - 1];
    if (engine.gear < GEAR_TOPS.length - 1 && engine.speed > top * 0.97) {
      engine.gear++;
      if (engine.boost > 0.4) this.blowOff(engine);
    } else if (lower !== undefined && engine.speed < lower * DOWNSHIFT_AT) {
      engine.gear--;
    } else {
      return;
    }
    engine.shiftedAt = now;
    this.clack();
  }

  /** Lâcher de gaz : le turbo se vide et l'échappement pétarade. */
  private lift(engine: Engine): void {
    const now = this.ctx.currentTime;
    if (now - this.lastLift < MIN_LIFT_GAP) return;
    this.lastLift = now;
    this.blowOff(engine);
    let at = now + 0.12;
    for (let i = 0; i < 5; i++) {
      this.burst(at, 0.05 + 0.03 * Math.random(), 0.25 + 0.35 * Math.random(), 'lowpass', 1400, 250);
      at += 0.05 + 0.13 * Math.random();
    }
  }

  /** Claquement métallique du levier dans sa grille. */
  private clack(): void {
    const now = this.ctx.currentTime;
    this.burst(now, 0.035, 0.5, 'bandpass', 1900, 1500);
    this.burst(now + 0.05, 0.05, 0.6, 'bandpass', 1100, 800);
    this.note(95, now + 0.05, 0.08, 0.35, 'sine');
  }

  /** Souffle de la soupape de décharge quand le turbo est chargé. */
  private blowOff(engine: Engine): void {
    this.burst(this.ctx.currentTime, 0.32, 0.4 * engine.boost, 'bandpass', 3000, 800);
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
