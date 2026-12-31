import { sentences } from '../core/phrases';

/** Phrase → fichier de public/voix. Vide tant qu'on ne l'a pas, ou si le chargement échoue. */
let index: Promise<Record<string, string>> | null = null;
/** Sons déjà décodés, gardés d'une course à l'autre. */
const sounds = new Map<string, Promise<Clip | null>>();

interface Clip {
  buffer: AudioBuffer;
  /** Partie parlée, sans les silences du début et de la fin, en secondes. */
  from: number;
  length: number;
  gain: number;
}

const base = 'voix/';
/** Entre deux phrases d'une même annonce, en secondes. */
const GAP = 0.09;
/** Force moyenne visée : toutes les phrases sortent au même niveau. */
const LEVEL = 0.16;
/** Une phrase qui met plus longtemps à arriver n'est plus d'actualité. */
const LATE_MS = 1500;

/** Repère la partie parlée et sa force. */
function clip(buffer: AudioBuffer): Clip {
  const wave = buffer.getChannelData(0);
  const step = Math.round(buffer.sampleRate / 100);
  const loud: number[] = [];
  for (let i = 0; i + step <= wave.length; i += step) {
    let sum = 0;
    for (let k = i; k < i + step; k++) sum += wave[k]! ** 2;
    loud.push(Math.sqrt(sum / step));
  }
  const spoken = (level: number) => level > 0.012;
  const first = Math.max(0, loud.findIndex(spoken) - 3);
  const last = Math.min(loud.length, loud.length - [...loud].reverse().findIndex(spoken) + 8);
  const voiced = loud.filter((level) => level > 0.03);
  const mean = voiced.reduce((sum, level) => sum + level, 0) / Math.max(1, voiced.length);
  return { buffer, from: first / 100, length: Math.max(0.1, (last - first) / 100), gain: mean > 0 ? Math.min(3, LEVEL / mean) : 1 };
}

/** Le commentateur enregistré. Une phrase sans enregistrement (le pseudo d'un ami) reste en sous-titre. */
export class Clips {
  private readonly out: GainNode;
  private known: Record<string, string> = {};
  private playing: AudioBufferSourceNode[] = [];
  private turn = 0;
  private busy = false;

  constructor(private readonly ctx: AudioContext, private readonly onTalk: (talking: boolean) => void) {
    this.out = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 5;
    this.out.connect(limiter).connect(ctx.destination);
    index ??= fetch(`${base}index.json`).then((r) => (r.ok ? r.json() : {})).catch(() => {
      index = null;
      return {};
    });
    void index.then((known) => (this.known = known));
  }

  get ready(): boolean {
    return Object.keys(this.known).length > 0;
  }

  say(text: string, urgent: boolean): void {
    if (this.busy && !urgent) return;
    this.stop();
    const files = sentences(text).map((sentence) => this.known[sentence]).filter((file) => file !== undefined);
    if (files.length === 0) return;
    const turn = ++this.turn;
    const asked = performance.now();
    this.busy = true;
    void Promise.all(files.map((file) => this.load(file))).then((loaded) => {
      if (turn !== this.turn) return;
      const clips = loaded.filter((c) => c !== null);
      if (clips.length === 0 || performance.now() - asked > LATE_MS) this.busy = false;
      else this.play(clips, turn);
    });
  }

  private play(clips: Clip[], turn: number): void {
    let at = this.ctx.currentTime + 0.02;
    for (const { buffer, from, length, gain } of clips) {
      const source = this.ctx.createBufferSource();
      const volume = this.ctx.createGain();
      source.buffer = buffer;
      volume.gain.value = gain;
      source.connect(volume).connect(this.out);
      source.start(at, from, length);
      at += length + GAP;
      this.playing.push(source);
    }
    this.playing.at(-1)!.onended = () => {
      if (turn === this.turn) this.stop();
    };
    this.onTalk(true);
  }

  private load(file: string): Promise<Clip | null> {
    let sound = sounds.get(file);
    if (!sound) {
      sound = fetch(base + file).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(file)))).then((data) => this.ctx.decodeAudioData(data)).then(clip).catch(() => {
        sounds.delete(file);
        return null;
      });
      sounds.set(file, sound);
    }
    return sound;
  }

  stop(): void {
    this.turn++;
    const talked = this.playing.length > 0;
    for (const source of this.playing) source.stop();
    this.playing = [];
    this.busy = false;
    if (talked) this.onTalk(false);
  }

  dispose(): void {
    this.stop();
    this.out.disconnect();
  }
}
