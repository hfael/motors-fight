import { renderFlutter, renderOutdoors, renderPop, renderStarter, renderWheelGun } from './effects';
import { renderEngineLoop } from './engineLoop';
import { ENGINES, type EngineProfile } from './engines';
import { clamp01, Gearbox } from './gearbox';
import type { Zone } from './scenery';
import { Surroundings, type Rival } from './surroundings';
import type { CarModel, CarState } from './types';

/** Volume général, modéré. Le compresseur le remonte un peu. */
const MASTER_VOLUME = 0.3;
/** Part du volume gardée sous la voix du commentateur. */
const QUIET = 0.45;

/** Régimes des boucles fabriquées, du ralenti (0) au maximum (1). Entre deux, on passe en fondu. */
const LOOP_STEPS: readonly number[] = [0, 0.2, 0.45, 0.74, 1];

/** Moteur : part du volume au ralenti. */
const IDLE_VOLUME = 0.3;

/** Part du son renvoyée par le décor. */
const ECHO = 0.16;

/** Durées en secondes : montée d'un son, lissage des réglages. */
const ATTACK = 0.006;
const SMOOTHING = 0.05;
/** Temps que met le turbo à se charger. */
const TURBO_LAG = 0.6;
/** Au démarrage, le moteur prend pendant que le démarreur tourne encore. */
const START_TIME = 0.7;
/** Coupures par seconde de l'antipatinage. */
const TRACTION_CUTS = 17;
/** Écarts minimaux entre deux chocs, et entre deux lâchers de gaz. */
const MIN_HIT_GAP = 0.1;
const MIN_LIFT_GAP = 0.6;
/** Entre deux allumages de la postcombustion. */
const MIN_BURN_GAP = 2;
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
  /** Compresseur, sur les voitures qui en ont un. */
  blower: { osc: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null;
  wind: BiquadFilterNode;
  windGain: GainNode;
  /** Le régime d'un vrai moteur tremble toujours un peu. */
  tremble: number;
  box: Gearbox;
  /** Accélérateur ouvert au moins une fois depuis le dernier lâcher. */
  loaded: boolean;
  /** Gaz ouverts à l'image précédente, pour l'allumage de la postcombustion. */
  pushing: boolean;
  /** Heure du démarrage à froid, ou null si le moteur tournait déjà. */
  startedAt: number | null;
  /** Charge du turbo, de 0 à 1. */
  boost: number;
  updatedAt: number;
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
  private readonly gun: AudioBuffer;
  /** Où vont tous les sons : directement, et vers l'écho du décor. */
  private readonly mix: GainNode;
  /** Détonations déjà lancées, à annoncer quand on les entendra. */
  private announced: { at: number; size: number }[] = [];
  /** Appelée au moment où une détonation s'entend, taille de 0 à 1. Pour les flammes. */
  onPop: ((size: number) => void) | null = null;
  /** Boucles déjà fabriquées, pour chaque voiture. */
  private readonly loops = new Map<CarModel, Loop[]>();
  private readonly starters = new Map<string, AudioBuffer>();
  private model: CarModel = 'rossa';
  /** Moteur froid : le prochain départ fait entendre le démarreur. */
  private cold = false;
  private muted = false;
  /** Le commentateur parle : tout le reste baisse. */
  private quiet = false;
  private engine: Engine | null = null;
  private lastHit = -Infinity;
  private lastLift = -Infinity;
  private lastBurn = -Infinity;
  /** Les autres voitures et le public. */
  private readonly around: Surroundings;

  /** `heard` : voitures adverses entendues à la fois. */
  constructor(ctx: AudioContext, heard: number) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = MASTER_VOLUME;
    // Le compresseur retient les pointes quand moteur, chocs et détonations s'ajoutent.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    this.master.connect(limiter).connect(ctx.destination);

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
    this.gun = store(renderWheelGun(ctx.sampleRate));

    this.mix = ctx.createGain();
    this.mix.connect(this.master);
    const echo = ctx.createConvolver();
    echo.buffer = store(renderOutdoors(ctx.sampleRate));
    const wet = ctx.createGain();
    wet.gain.value = ECHO;
    this.mix.connect(echo).connect(wet).connect(this.master);
    this.around = new Surroundings(ctx, this.mix, heard);
  }

  /** Choisit le moteur entendu. La première fois, sa fabrication prend une fraction de seconde. */
  setCar(model: CarModel): void {
    if (model !== this.model) this.stopEngine();
    this.model = model;
    this.cold = true;
    this.loopsFor(model);
  }

  /** Prépare les voitures adverses, dans l'ordre de setAround, et les tribunes du circuit. */
  setRace(rivals: CarModel[], stands: readonly Zone[]): void {
    this.around.setRace(rivals, stands);
  }

  /** À appeler à chaque image, avec la voiture du joueur puis les autres. `waiting` : avant le départ. */
  setAround(player: CarState, rivals: readonly Rival[], waiting: boolean): void {
    this.around.update(player, rivals, waiting);
  }

  /** Les tribunes crient, force de 0 à 1. */
  cheer(strength: number): void {
    this.around.cheer(strength);
  }

  /** L'adversaire i pétarade, taille de 0 à 1. */
  rivalPop(i: number, size: number): void {
    this.around.pop(i, this.pops[Math.round(clamp01(size) * (this.pops.length - 1))]!, 0.4 + 0.6 * size);
  }

  /** À appeler à chaque image. Démarre le moteur s'il est coupé, y compris après stop(). */
  setEngine(speedRatio: number, throttle: number): void {
    const gas = clamp01(throttle);
    const now = this.ctx.currentTime;
    const engine = (this.engine ??= this.startEngine());
    const { profile, box } = engine;
    const dt = Math.min(0.1, now - engine.updatedAt);
    engine.updatedAt = now;
    this.announce(now);

    const shift = box.update(speedRatio, gas, dt);
    if (shift === 'up' && gas > 0.5) this.release(engine);
    if (shift) this.shiftNoise(engine, gas);
    const { rpm, shifting, blip } = box;
    const revs = rpm / profile.maxRpm;

    if (gas > 0.5 && revs > 0.45) engine.loaded = true;
    if (gas < 0.2 && engine.loaded) this.lift(engine, revs);
    engine.boost += (gas * revs - engine.boost) * (1 - Math.exp(-dt / TURBO_LAG));

    // Il tremble surtout au ralenti.
    engine.tremble += (Math.random() - 0.5) * 0.4 - engine.tremble * 0.12;
    const pitch = 1 + engine.tremble * (0.012 - 0.008 * revs);
    engine.loops.forEach((loop, i) => {
      this.glide(loop.source.playbackRate, (rpm / loop.rpm) * pitch);
      this.glide(loop.gain.gain, loopWeight(engine.loops, rpm, i));
    });
    if (profile.turbine > 0 && gas > 0.5 && !engine.pushing && revs > 0.2 && now - this.lastBurn > MIN_BURN_GAP) this.afterburner(now, profile.turbine);
    engine.pushing = gas > 0.5;
    const load = blip ? Math.max(gas, 0.7) : gas;
    this.glide(engine.filter.frequency, 700 + 1600 * revs + (profile.brightness - 2300) * load * revs);
    const awake = engine.startedAt === null ? 1 : clamp01((now - engine.startedAt) / START_TIME) ** 2;
    const slipping = profile.tractionControl && box.gear === 0 && gas > 0.5 && revs > 0.4 && (now * TRACTION_CUTS) % 1 < 0.4;
    const volume = awake * (slipping ? 0.45 : 1) * profile.volume * (IDLE_VOLUME + (1 - IDLE_VOLUME) * (0.25 * revs + load * (0.35 + 0.4 * revs)));
    this.glide(engine.gain.gain, shifting ? volume * profile.shiftCut : volume, shifting || slipping ? 0.012 : blip ? 0.03 : SMOOTHING);

    const boost = engine.boost * profile.turbo;
    const { turbine } = profile;
    this.glide(engine.hissFilter.frequency, 1500 + 2500 * engine.boost);
    this.glide(engine.hissGain.gain, 0.06 * boost * (1 + 1.5 * turbine));
    // Un réacteur siffle plus grave qu'un turbo, et bien plus fort.
    this.glide(engine.whistle.frequency, (2200 + 4200 * engine.boost) * (1 - 0.55 * turbine));
    this.glide(engine.whistleGain.gain, 0.012 * boost * (engine.boost + 2.5 * turbine));
    // Les pignons sifflent avec la vitesse de la voiture, à une hauteur qui dépend du rapport.
    this.glide(engine.whine.frequency, 150 + 2100 * box.speed * (1 - 0.05 * box.gear));
    this.glide(engine.whineGain.gain, 0.02 * profile.whine * box.speed);
    if (engine.blower) {
      // Lié au régime, il hurle dès qu'on accélère et retombe avec les gaz.
      const pitchHz = rpm * 0.31 * pitch;
      this.glide(engine.blower.osc.frequency, pitchHz);
      this.glide(engine.blower.filter.frequency, pitchHz * 2.2);
      this.glide(engine.blower.gain.gain, 0.13 * (profile.blower ?? 0) * revs * (0.25 + 0.75 * load));
    }
    // L'air et les pneus : on les entend surtout à grande vitesse, gaz coupés.
    const pace = clamp01(speedRatio);
    this.glide(engine.wind.frequency, 250 + 900 * pace);
    this.glide(engine.windGain.gain, 0.16 * pace ** 2);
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

  /** Visseuse pneumatique, au changement d'une roue. */
  wheelGun(): void {
    this.play(this.gun, this.ctx.currentTime, 0.4, 0.94 + 0.12 * Math.random());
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
    this.muted = muted;
    this.setVolume();
  }

  /** Baisse les sons de la course pendant que le commentateur parle. */
  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    this.setVolume();
  }

  private setVolume(): void {
    this.glide(this.master.gain, this.muted ? 0 : this.quiet ? MASTER_VOLUME * QUIET : MASTER_VOLUME);
  }

  /** Coupe le moteur, les autres voitures et le public. */
  stop(): void {
    this.around.stop();
    this.stopEngine();
  }

  /** Coupe le moteur du joueur. Une mélodie ou un choc en cours va jusqu'au bout. */
  stopEngine(): void {
    if (!this.engine) return;
    const { loops, hiss, whistle, whine, gain, hissGain, whistleGain, whineGain, blower, windGain } = this.engine;
    this.engine = null;
    this.announced = [];
    for (const node of [gain, hissGain, whistleGain, whineGain, windGain, ...(blower ? [blower.gain] : [])]) this.glide(node.gain, 0);
    const end = this.ctx.currentTime + SMOOTHING * 10;
    for (const source of [...loops.map((loop) => loop.source), hiss, whistle, whine, ...(blower ? [blower.osc] : [])]) source.stop(end);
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

  private starterFor(kind: NonNullable<EngineProfile['starter']>): AudioBuffer {
    let buffer = this.starters.get(kind);
    if (!buffer) {
      const wave = renderStarter(this.ctx.sampleRate, kind);
      buffer = this.ctx.createBuffer(1, wave.length, this.ctx.sampleRate);
      buffer.getChannelData(0).set(wave);
      this.starters.set(kind, buffer);
    }
    return buffer;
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
    filter.connect(gain).connect(this.mix);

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
    hiss.connect(hissFilter).connect(hissGain).connect(this.mix);
    const wind = ctx.createBiquadFilter();
    wind.type = 'lowpass';
    wind.frequency.value = 250;
    const windGain = silent();
    hiss.connect(wind).connect(windGain).connect(this.mix);
    hiss.start();

    const tone = (type: OscillatorType, hz: number): [OscillatorNode, GainNode] => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = hz;
      const toneGain = silent();
      osc.connect(toneGain).connect(this.mix);
      osc.start();
      return [osc, toneGain];
    };
    const [whistle, whistleGain] = tone('sine', 2200);
    const [whine, whineGain] = tone('triangle', 150);

    let blower: Engine['blower'] = null;
    if (profile.blower) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = profile.idleRpm * 0.31;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = profile.idleRpm * 0.7;
      const blowerGain = silent();
      osc.connect(band).connect(blowerGain).connect(this.mix);
      osc.start();
      blower = { osc, filter: band, gain: blowerGain };
    }

    const { starter } = profile;
    const starting = this.cold && starter !== undefined;
    if (starting) this.play(this.starterFor(starter), ctx.currentTime, 0.5, 1);
    this.cold = false;

    return {
      profile, loops, hiss, whistle, whine, filter, gain, hissFilter, hissGain, whistleGain, whineGain,
      blower, wind, windGain, tremble: 0, box: new Gearbox(profile), loaded: false,
      pushing: false, startedAt: starting ? ctx.currentTime : null, boost: 0, updatedAt: ctx.currentTime,
    };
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

  /** Allumage du réacteur à l'accélération : une détonation, puis un rugissement qui s'éteint. */
  private afterburner(now: number, force: number): void {
    this.lastBurn = now;
    this.pop(now, 0.8 * force);
    this.burst(now + 0.02, 1.1, 0.5 * force, 'lowpass', 1800, 260);
  }

  /** Une détonation dans l'échappement. Plus elle est forte, plus elle est grosse et grave. */
  private pop(at: number, volume: number): void {
    const size = clamp01(volume * 0.7 + 0.3 * (Math.random() - 0.5));
    const buffer = this.pops[Math.round(size * (this.pops.length - 1))]!;
    this.play(buffer, at, volume, 0.92 + 0.16 * Math.random());
    this.announced.push({ at, size });
  }

  /** Signale les détonations dont l'heure est venue. */
  private announce(now: number): void {
    const due = this.announced.filter(({ at }) => at <= now);
    if (due.length === 0) return;
    this.announced = this.announced.filter(({ at }) => at > now);
    for (const { size } of due) this.onPop?.(size);
  }

  /** Joue un son déjà fabriqué. */
  private play(buffer: AudioBuffer, at: number, volume: number, rate: number): void {
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.mix);
    source.start(at);
  }

  /** Bruit du passage de rapport, propre à chaque boîte. */
  private shiftNoise(engine: Engine, gas: number): void {
    const now = this.ctx.currentTime;
    const { gearbox, clunk = 0 } = engine.profile;
    // Les pignons s'engagent derrière le conducteur : un coup grave et un bruit de métal.
    if (clunk > 0) {
      this.note(70, now + 0.04, 0.12, 0.45 * clunk, 'sine');
      this.burst(now + 0.04, 0.045, 0.3 * clunk, 'bandpass', 900, 500);
    }
    if (gearbox === 'manual') {
      // Le levier quitte sa grille, puis s'enclenche.
      this.burst(now, 0.03, 0.4, 'bandpass', 2300, 1700);
      this.burst(now + 0.09, 0.04, 0.6, 'bandpass', 1500, 1000);
      this.note(95, now + 0.09, 0.09, 0.35, 'sine');
    } else if (gearbox === 'dual') {
      // Presque sans coupure : un petit déclic, et l'allumage claque si on accélère.
      this.burst(now, 0.025, 0.25, 'bandpass', 2600, 1900);
      if (gas > 0.5 && !engine.box.downshift) this.pop(now + 0.03, 0.55);
    } else {
      // Un seul embrayage : à-coup dans la transmission et forte détonation.
      this.note(62, now + 0.05, 0.16, 0.6, 'sine');
      this.burst(now + 0.05, 0.05, 0.6, 'bandpass', 1000, 600);
      if (gas > 0.5 && !engine.box.downshift) this.pop(now + 0.1, 0.9);
    }
  }

  /** Décharge du turbo, s'il est chargé : souffle, ou sifflement haché « stututu ». */
  private release(engine: Engine): void {
    const { release, releaseVolume } = engine.profile;
    if (release === 'none' || engine.boost < 0.4) return;
    const now = this.ctx.currentTime;
    if (release === 'whoosh') this.burst(now, 0.32 + 0.12 * (releaseVolume - 1), 0.4 * releaseVolume * engine.boost, 'bandpass', 3000, 800);
    else this.play(this.flutter, now + 0.03, 0.75 * releaseVolume * engine.boost, 0.95 + 0.1 * Math.random());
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
    node.connect(this.mix);
    return node;
  }

  /** Amène un réglage vers une valeur sans saut. */
  private glide(param: AudioParam, target: number, smoothing = SMOOTHING): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(target, now, smoothing);
  }
}
