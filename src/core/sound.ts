/** Volume général, modéré. */
const MASTER_VOLUME = 0.4;

/** Moteur : fréquence à l'arrêt et à pleine vitesse, en hertz. */
const ENGINE_MIN_HZ = 55;
const ENGINE_MAX_HZ = 220;

/** Moteur : volume au ralenti et à pleins gaz. */
const ENGINE_IDLE_VOLUME = 0.1;
const ENGINE_FULL_VOLUME = 0.28;

/** Durées en secondes : montée d'un son, lissage des réglages continus, écart minimal entre deux chocs. */
const ATTACK = 0.006;
const SMOOTHING = 0.05;
const MIN_HIT_GAP = 0.1;

interface Engine {
  main: OscillatorNode;
  sub: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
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
    const engine = (this.engine ??= this.startEngine());

    const hz = ENGINE_MIN_HZ + (ENGINE_MAX_HZ - ENGINE_MIN_HZ) * speed;
    this.glide(engine.main.frequency, hz);
    this.glide(engine.sub.frequency, hz / 2);
    this.glide(engine.filter.frequency, 300 + 900 * speed + 600 * gas);
    this.glide(engine.gain.gain, ENGINE_IDLE_VOLUME + (ENGINE_FULL_VOLUME - ENGINE_IDLE_VOLUME) * gas);
  }

  /** Bip du compte à rebours, plus aigu et plus long au départ. */
  countdown(final: boolean): void {
    this.note(final ? 880 : 440, this.ctx.currentTime, final ? 0.5 : 0.18, 0.35, 'square');
  }

  /** Choc, force de 0 à 1. Les chocs trop rapprochés sont ignorés, par exemple en frottant un mur. */
  hit(strength: number): void {
    const force = clamp01(strength);
    const now = this.ctx.currentTime;
    if (force === 0 || now - this.lastHit < MIN_HIT_GAP) return;
    this.lastHit = now;

    const duration = 0.12 + 0.2 * force;

    const crash = this.ctx.createBufferSource();
    crash.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500 + 2000 * force;
    crash.connect(filter).connect(this.envelope(now, duration, 0.7 * force));
    crash.start(now);
    crash.stop(now + duration);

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
    const { main, sub, gain } = this.engine;
    this.engine = null;
    this.glide(gain.gain, 0);
    const end = this.ctx.currentTime + SMOOTHING * 10;
    main.stop(end);
    sub.stop(end);
  }

  private startEngine(): Engine {
    const main = this.ctx.createOscillator();
    main.type = 'sawtooth';
    main.frequency.value = ENGINE_MIN_HZ;
    const sub = this.ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = ENGINE_MIN_HZ / 2;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    main.connect(filter);
    sub.connect(filter);
    filter.connect(gain).connect(this.master);
    main.start();
    sub.start();
    return { main, sub, filter, gain };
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
  private glide(param: AudioParam, target: number): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(target, now, SMOOTHING);
  }
}
