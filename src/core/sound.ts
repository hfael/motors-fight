
/** Volume général, modéré. */
const MASTER_VOLUME = 0.4;

/** Moteur : régimes en tours par minute, proches de ceux d'un V8 biturbo de F40. */
const IDLE_RPM = 1000;
const LAUNCH_RPM = 4200;
const MAX_RPM = 7700;

/** Fraction de la vitesse maximale atteinte au régime maximal, pour chaque rapport. */
const GEAR_TOPS: readonly number[] = [0.3, 0.52, 0.76, 1.04];
/** On rétrograde sous cette fraction de la vitesse maximale du rapport inférieur. */
const DOWNSHIFT_AT = 0.72;

/** Moteur : volume au ralenti et à pleins gaz. */
const ENGINE_IDLE_VOLUME = 0.12;
const ENGINE_FULL_VOLUME = 0.34;

/** Force des harmoniques du moteur. La 2e est celle des explosions, elle domine. */
const HARMONICS: readonly number[] = [0, 0.3, 1, 0.22, 0.5, 0.12, 0.28, 0.06, 0.16, 0.03, 0.08, 0, 0.04];

/** Durées en secondes : montée d'un son, lissage des réglages, coupure au changement de rapport. */
const ATTACK = 0.006;
const SMOOTHING = 0.05;
const SHIFT_TIME = 0.09;
const MIN_SHIFT_GAP = 0.3;
/** Temps que met le turbo à se charger. */
const TURBO_LAG = 0.45;
/** Écarts minimaux entre deux chocs, et entre deux souffles de turbo. */
const MIN_HIT_GAP = 0.1;
const MIN_BLOWOFF_GAP = 0.5;

interface Engine {
  /** Les deux bancs de cylindres, très légèrement désaccordés. */
  banks: [OscillatorNode, OscillatorNode];
  hiss: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  hissFilter: BiquadFilterNode;
  hissGain: GainNode;
  gear: number;
  shiftedAt: number;
  /** Charge du turbo, de 0 à 1. */
  boost: number;
  updatedAt: number;
}

/** Ramène une valeur entre 0 et 1. Une valeur invalide (NaN) devient 0. */
function clamp01(value: number): number {
  return value > 0 ? Math.min(value, 1) : 0;
}

/** Sons du jeu, fabriqués avec Web Audio, sans fichier audio. */
export class GameSound {
  private readonly ctx: AudioContext;
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private engine: Engine | null = null;
  private lastHit = -Infinity;
  private lastBlowOff = -Infinity;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = MASTER_VOLUME;
    this.master.connect(ctx.destination);

    this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.5), ctx.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }

  /** À appeler à chaque image. Démarre le moteur s'il est coupé, y compris après stop(). */
  setEngine(speedRatio: number, throttle: number): void {
    const speed = clamp01(speedRatio);
    const gas = clamp01(throttle);
    const now = this.ctx.currentTime;
    const engine = (this.engine ??= this.startEngine());

    this.changeGear(engine, speed, gas);
    const shifting = now - engine.shiftedAt < SHIFT_TIME;

    const top = GEAR_TOPS[engine.gear] ?? 1;
    // En première, l'embrayage patine : le régime monte avec les gaz avant la vitesse.
    const slip = engine.gear === 0 ? IDLE_RPM + (LAUNCH_RPM - IDLE_RPM) * gas : IDLE_RPM;
    const rpm = Math.min(MAX_RPM, Math.max(slip, (speed / top) * MAX_RPM));
    const revs = rpm / MAX_RPM;

    const boostTarget = gas * revs;
    engine.boost += (boostTarget - engine.boost) * (1 - Math.exp((engine.updatedAt - now) / TURBO_LAG));
    engine.updatedAt = now;
    if (gas < 0.2 && engine.boost > 0.4) this.blowOff(engine);

    // Une explosion sur deux par banc : 4 explosions par tour au total, en 2e harmonique.
    const hz = (rpm / 60) * 2;
    for (const bank of engine.banks) this.glide(bank.frequency, hz);
    this.glide(engine.filter.frequency, 350 + 1500 * revs + 1300 * gas * revs);
    const volume = ENGINE_IDLE_VOLUME + (ENGINE_FULL_VOLUME - ENGINE_IDLE_VOLUME) * gas * (0.5 + 0.5 * revs);
    this.glide(engine.gain.gain, shifting ? volume * 0.35 : volume, shifting ? 0.015 : SMOOTHING);
    this.glide(engine.hissFilter.frequency, 1200 + 1800 * engine.boost);
    this.glide(engine.hissGain.gain, 0.07 * engine.boost);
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
    const { banks, hiss, gain, hissGain } = this.engine;
    this.engine = null;
    this.glide(gain.gain, 0);
    this.glide(hissGain.gain, 0);
    const end = this.ctx.currentTime + SMOOTHING * 10;
    for (const source of [...banks, hiss]) source.stop(end);
  }

  private startEngine(): Engine {
    const { ctx } = this;
    const wave = ctx.createPeriodicWave(new Float32Array(HARMONICS.length), Float32Array.from(HARMONICS));
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 400;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    filter.connect(gain).connect(this.master);

    const bank = (detune: number): OscillatorNode => {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(wave);
      osc.frequency.value = (IDLE_RPM / 60) * 2;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start();
      return osc;
    };

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.noise;
    hiss.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 1200;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0;
    hiss.connect(hissFilter).connect(hissGain).connect(this.master);
    hiss.start();

    return {
      banks: [bank(-5), bank(5)],
      hiss, filter, gain, hissFilter, hissGain,
      gear: 0, shiftedAt: -Infinity, boost: 0, updatedAt: ctx.currentTime,
    };
  }

  /** Boîte automatique : un rapport à la fois, avec un écart minimal pour ne pas hésiter. */
  private changeGear(engine: Engine, speed: number, gas: number): void {
    const now = this.ctx.currentTime;
    if (now - engine.shiftedAt < MIN_SHIFT_GAP) return;
    const top = GEAR_TOPS[engine.gear] ?? 1;
    const lower = GEAR_TOPS[engine.gear - 1];
    if (engine.gear < GEAR_TOPS.length - 1 && speed > top * 0.96) {
      engine.gear++;
      if (gas > 0.5 && engine.boost > 0.4) this.blowOff(engine);
    } else if (lower !== undefined && speed < lower * DOWNSHIFT_AT) {
      engine.gear--;
    } else {
      return;
    }
    engine.shiftedAt = now;
    this.clack();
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
    const now = this.ctx.currentTime;
    if (now - this.lastBlowOff < MIN_BLOWOFF_GAP) return;
    this.lastBlowOff = now;
    this.burst(now, 0.3, 0.35 * engine.boost, 'bandpass', 2600, 800);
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
