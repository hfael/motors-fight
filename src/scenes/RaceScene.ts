import Phaser from 'phaser';
import { aiInput, chooseLine, pitInput, pitReach, type Line, type Place } from '../core/ai';
import { keepInside } from '../core/barriers';
import { Commentator, type Line as Phrase } from '../core/commentary';
import type { RIVALS } from '../core/phrases';
import { computeStats, DEFAULT_SETUP, MAX_UPGRADE_LEVEL } from '../core/car';
import { ENGINES } from '../core/engines';
import { Gearbox } from '../core/gearbox';
import { raceReward } from '../core/garage';
import { unlockRewards } from '../core/rewards';
import { stepCar } from '../core/physics';
import { fromStart, locateOnTrack } from '../core/pits';
import { boxAt, limitPitSpeed, newPitStop, PENALTY_MS, pitZone, servePit, SERVICE_MS, serviceProgress, type PitStop } from '../core/pitStop';
import { advance, formatTime, lapMessage, ranking, startProgress, type Progress } from '../core/race';
import { loadSave, writeSave } from '../core/save';
import { GameSound } from '../core/sound';
import { placeVenue } from '../core/scenery';
import { slopeAt } from '../core/terrain';
import { nearestOnTrack, pointAlong, trackLength, TRACKS } from '../core/track';
import { duoSession, type DuoSession } from '../net/session';
import { MAX_CARS, type DuoMessage, type DuoStanding } from '../net/duo';
import type { CarSetup, CarState, CarStats, DriveInput, Point, RaceResult, SaveData, Track } from '../core/types';
import { WHEEL_GUNS } from '../three/pitCrew';
import { RaceView } from '../three/raceView';
import { hideStage } from '../three/stage';
import { raceShown, startRace } from '../ui/loading';
import { openPauseMenu } from '../ui/pauseMenu';
import { createSpeedometer } from '../ui/speedometer';
import { HEIGHT, WIDTH } from '../ui/sharp';
import { textButton } from '../ui/textButton';
import { TOUCH, TouchControls, upright } from '../ui/touch';
import { Voice } from '../ui/voice';

interface Racer {
  name: string;
  state: CarState;
  stats: CarStats;
  progress: Progress;
  setup: CarSetup;
  /** Le même sur les deux ordinateurs d'un duo. */
  id: string;
  /** remote : la voiture est conduite sur l'autre ordinateur. */
  control: 'player' | 'ai' | 'remote';
  skill: number;
  /** Dernière position reçue, prolongée à vitesse constante. */
  target: CarState | null;
  pit: PitStop;
  /** Ordinateur : tour de l'arrêt, emplacement, et passage en cours dans la voie des stands. */
  pitLap: number;
  pitBox: number;
  pitting: boolean;
  /** Ordinateur : ligne préférée sur la piste. */
  home: number;
  /** Avancement reçu du changement de pneus d'une voiture conduite sur l'autre ordinateur. */
  remotePit: number;
  /** Vitesse à l'image précédente, pour deviner les lâchers de gaz. */
  lastSpeed: number;
}

const STEP = 1 / 60;
/** Une position envoyée tous les 3 pas, soit 20 fois par seconde. */
const SEND_EVERY = 3;
/** Au-delà de ce nombre de joueurs, deux fois moins d'envois : l'hôte parle à tout le monde avec une seule connexion. */
const CROWDED = 4;
const CAR_RADIUS = 20;
const COUNTDOWN_MS = 3000;
const LAP_MESSAGE_MS = 3500;
/** En ligne, temps laissé aux autres après l'arrivée du premier joueur. */
const LAST_CALL_MS = 90_000;
/** Du plus rapide au plus lent. */
const OPPONENTS: { name: (typeof RIVALS)[number]; skill: number; look: Partial<CarSetup> }[] = [
  { name: 'Nova', skill: 0.95, look: { model: 'apex', livery: 'racing', color: 0x1e88e5, kit: 'race', number: 1 } },
  { name: 'Blitz', skill: 0.91, look: { model: 'monoplace', livery: 'racing', color: 0xe53935, number: 5 } },
  { name: 'Ombre', skill: 0.87, look: { model: 'nocturne', rim: 'black' } },
  { name: 'Turbo', skill: 0.83, look: { model: 'kurve', livery: 'stripes', color: 0xffbe0b, spoiler: 'large', number: 11 } },
  { name: 'Kaze', skill: 0.79, look: { model: 'ronin', kit: 'wide', color: 0xf5f5f5, livery: 'stripes', accent: 0xe5202b, rim: 'red', number: 23 } },
  { name: 'Baron', skill: 0.75, look: { model: 'titan', color: 0x14245c, finish: 'metal', rim: 'silver', number: 16 } },
  { name: 'Foudre', skill: 0.7, look: { model: 'rossa', livery: 'flames', color: 0x263238, accent: 0xff7a00, spoiler: 'duck', number: 66 } },
  { name: 'Comète', skill: 0.65, look: { model: 'apex', color: 0x8e24aa, finish: 'pearl', number: 8 } },
  { name: 'Diesel', skill: 0.6, look: { model: 'toro', livery: 'bicolor', color: 0x2a9d8f, number: 42 } },
  { name: 'Pixel', skill: 0.54, look: { model: 'kurve', color: 0xec407a, kit: 'wide', number: 88 } },
  { name: 'Sergent', skill: 0.48, look: { model: 'toro', livery: 'camo', color: 0xc9b58c, accent: 0x4b5a35, number: 77 } },
];
/** Voitures au départ, et case du joueur : la dernière, pour que personne ne cache sa vue au départ. */
const GRID = MAX_CARS;
/** Sur téléphone, le bas de l'écran est pour les pouces : le plan monte sous les boutons. */
const MAP = TOUCH ? { x: 1096, y: 100, width: 150, height: 135 } : { x: 1050, y: 510, width: 200, height: 180 };

export class RaceScene extends Phaser.Scene {
  private track!: Track;
  private save!: SaveData;
  private view!: RaceView;
  private racers: Racer[] = [];
  private clockMs = 0;
  private accumulator = 0;
  private over = false;
  private reportedFinish = false;
  private officialPosition: number | null = null;
  private duo: DuoSession | null = null;
  private stepCount = 0;
  private notice = '';
  /** Un seul pour toutes les courses. null si le navigateur n'a pas Web Audio. */
  private audio: GameSound | null = null;
  private muted = false;
  private commentator!: Commentator;
  private voice!: Voice;
  /** Commentaire coupé avec V, réglage gardé d'une course à l'autre. */
  private silent = false;
  private subtitle!: Phaser.GameObjects.Text;
  private subtitleUntil = 0;
  /** Vue du pilote, gardée d'une course à l'autre. */
  private inside = false;
  /** Images dessinées derrière l'écran d'attente, ou null tant que le circuit se prépare. */
  private warmUp: number | null = null;
  /** Passe du circuit au plan : calculé une fois par course. */
  private toMap!: (p: Point) => Phaser.Math.Vector2;
  /** Menu pause ouvert, ou null. */
  private pauseMenu: ReturnType<typeof openPauseMenu> | null = null;
  /** Volant et pédales à l'écran, sur téléphone seulement. */
  private touch: TouchControls | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private hudFrame = 0;
  private hud!: Phaser.GameObjects.Text;
  private message!: Phaser.GameObjects.Text;
  private warning!: Phaser.GameObjects.Text;
  private lapNote!: Phaser.GameObjects.Text;
  private lapNoteUntil = 0;
  /** Pseudos écrits au-dessus des voitures des autres joueurs. */
  private tags: { racer: number; text: Phaser.GameObjects.Text }[] = [];
  private gunsHeard = 0;
  private pitNote!: Phaser.GameObjects.Text;
  private dots!: Phaser.GameObjects.Graphics;
  private box!: Gearbox;
  private meter!: ReturnType<typeof createSpeedometer>;
  /** Le compteur du bas, masqué dans l'habitacle qui a les siens. */
  private meterLayer!: Phaser.GameObjects.Container;

  constructor() {
    super('race');
  }

  create(data: { trackId?: string; duo?: boolean }): void {
    this.track = TRACKS.find((t) => t.id === data.trackId) ?? TRACKS[0];
    this.save = loadSave();
    this.clockMs = -COUNTDOWN_MS;
    this.accumulator = 0;
    this.over = false;
    this.reportedFinish = false;
    this.officialPosition = null;
    this.stepCount = 0;
    this.notice = '';
    this.pauseMenu = null;
    this.duo = data.duo ? duoSession() : null;

    this.createRacers();
    this.view = new RaceView(this.track, this.racers.map((r) => r.setup), this.racers.map((r) => r.name));
    this.view.inside = this.inside;
    this.prepareView();
    this.toMap = this.mapScale();
    this.createHud();
    if (this.duo) {
      this.duo.onRaceMessage = (message, sender) => this.receive(message, sender);
      this.duo.onClosed = () => this.friendLeft();
      this.duo.onDeparture = (id) => this.friendLeft(id);
    }
    this.touch = TOUCH ? new TouchControls() : null;
    this.placeMeter();
    this.keys = this.input.keyboard!.addKeys('UP,DOWN,LEFT,RIGHT,Z,Q,S,D,W,A') as typeof this.keys;
    this.input.keyboard!.on('keydown-M', (event: KeyboardEvent) => {
      if (event.repeat) return;
      this.toggleSound();
      this.pauseMenu?.showSound(this.muted);
    });
    this.input.keyboard!.on('keydown-C', (event: KeyboardEvent) => {
      if (!event.repeat) this.changeView();
    });
    if (!this.audio && this.sound instanceof Phaser.Sound.WebAudioSoundManager) this.audio = new GameSound(this.sound.context, TOUCH ? 3 : 5);
    if (this.audio) this.audio.onPop = (size) => this.view.flame(0, size);
    this.audio?.setCar(this.save.setup.model);
    this.audio?.setRace(this.racers.slice(1).map((r) => r.setup.model), placeVenue(this.track).stands);
    this.commentator = new Commentator(this.track.name, this.track.laps);
    this.voice = new Voice(this.sound instanceof Phaser.Sound.WebAudioSoundManager ? this.sound.context : null, (talking) => this.audio?.setQuiet(talking));
    this.input.keyboard!.on('keydown-V', (event: KeyboardEvent) => {
      if (!event.repeat) this.toggleCommentator();
    });
    // Un appel ou un autre onglet : la course attend le retour du joueur.
    const hidden = () => {
      if (!this.pauseMenu && !this.duo?.open) this.togglePause();
    };
    this.game.events.on('hidden', hidden);
    this.scale.on('resize', this.placeMeter, this);
    this.events.once('shutdown', () => {
      if (this.duo) this.duo.onRaceMessage = this.duo.onClosed = this.duo.onDeparture = null;
      this.game.events.off('hidden', hidden);
      this.events.off('back');
      this.scale.off('resize', this.placeMeter, this);
      this.touch?.dispose();
      this.voice.dispose();
      this.audio?.stop();
      this.view.dispose();
      hideStage();
    });
    // Bouton retour d'Android.
    const back = () => (this.over ? this.quit() : this.togglePause());
    this.events.on('back', back);
    const pauseKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (this.over) {
        if (event.key === 'Escape') this.quit();
      } else this.togglePause();
    };
    this.input.keyboard!.on('keydown-ESC', pauseKey).on('keydown-P', pauseKey);
    const pause = textButton(this, TOUCH ? 1186 : 1216, 36, 'Pause', () => this.togglePause());
    const view = textButton(this, TOUCH ? 1030 : 1108, 36, TOUCH ? 'Vue' : 'Vue (C)', () => this.changeView());
    for (const button of [pause, view]) {
      button.setScrollFactor(0).setDepth(12);
      if (TOUCH) button.setFontSize(28).setPadding(28, 16).setY(46);
      else button.setFontSize(20).setPadding(16, 8);
    }
  }

  /** Sur téléphone, le compteur se range à droite du volant, plus petit. */
  private placeMeter(): void {
    if (!this.touch) return;
    const shown = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    const left = (window.innerWidth - WIDTH * shown) / 2;
    const size = 0.62;
    // Le compteur est dessiné à 20 du bord gauche, posé à 704 du haut.
    this.meterLayer.setScale(size).setPosition((this.touch.wheelEdge - left) / shown + 24 - 20 * size, 704 * (1 - size));
  }

  private toggleCommentator(): boolean {
    this.silent = !this.silent;
    this.voice.stop();
    this.subtitle.setText(this.silent ? 'Commentateur coupé' : 'Commentateur de retour');
    this.subtitleUntil = this.time.now + 1800;
    return this.silent;
  }

  private prepareView(): void {
    const { view } = this;
    this.warmUp = null;
    const ready = () => {
      if (this.view === view) this.warmUp = 0;
    };
    // En cas d'échec, la première image compilera ce qui manque.
    view.prepare(this.racers.map((r) => r.state)).then(ready, ready);
  }

  /** Passe de derrière la voiture à la place du pilote, et inversement. */
  private changeView(): void {
    this.view.inside = this.inside = !this.inside;
  }

  private toggleSound(): boolean {
    this.muted = !this.muted;
    this.audio?.setMuted(this.muted);
    if (this.muted) this.voice.stop();
    return this.muted;
  }

  /** Seul, la course s'arrête vraiment. En duo elle continue, car l'ami roule toujours. */
  private togglePause(): void {
    if (this.over) return;
    if (this.pauseMenu) {
      this.closePause();
      return;
    }
    if (!this.duo?.open) {
      this.audio?.stop();
      this.voice.stop();
    }
    this.pauseMenu = openPauseMenu(this, { muted: this.muted, silent: this.silent }, {
      resume: () => this.closePause(),
      restart: this.duo?.open ? undefined : () => startRace(this.scene, { trackId: this.track.id }),
      toggleSound: () => this.toggleSound(),
      toggleCommentator: () => this.toggleCommentator(),
      quit: () => this.quit(),
    });
  }

  private closePause(): void {
    this.pauseMenu?.close();
    this.pauseMenu = null;
  }

  update(_time: number, delta: number): void {
    if (this.warmUp === null) return;
    // Les premières images envoient les textures à la carte graphique : elles restent cachées.
    if (this.warmUp < 3 && ++this.warmUp === 3) raceShown();
    if (upright() && !this.pauseMenu && !this.duo?.open) this.togglePause();
    this.touch?.show(!this.pauseMenu && !this.over);
    if (this.pauseMenu && !this.duo?.open) {
      // Image figée, mais redessinée pour suivre la taille de la fenêtre.
      this.view.redraw();
      return;
    }
    this.accumulator += Math.min(delta / 1000, 0.1);
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      this.step();
    }
    this.backfire(Math.min(delta / 1000, 0.1));
    const pits = this.racers.map((r) => ({ progress: this.pitProgress(r), box: r.control === 'ai' ? r.pitBox : null }));
    const order = ranking(this.racers.map((r) => r.progress));
    this.comment(order);
    this.view.order = order;
    this.view.update(this.racers.map((r) => r.state), Math.min(delta / 1000, 0.1), pits);
    this.wheelGuns(pits[0].progress);
    this.placeTags();
    this.updateHud();
    const { state, stats, progress } = this.racers[0];
    const speed = Math.hypot(state.vx, state.vy);
    const throttle = progress.finishMs === null ? this.playerInput().throttle : 0;
    this.audio?.setAround(state, this.racers.slice(1).map((r) => ({ state: r.state, maxSpeed: r.stats.maxSpeed })), this.clockMs < 0);
    if (progress.finishMs === null) this.audio?.setEngine(speed / stats.maxSpeed, throttle);
    this.box.update(speed / stats.maxSpeed, throttle, Math.min(delta / 1000, 0.1));
    this.meter(speed * 0.45, this.box);
    this.meterLayer.setVisible(!this.view.inside);
    this.view.setDash({ kmh: speed * 0.45, rpm: this.box.rpm, gear: this.box.gear + 1 });
  }

  /** Les pseudos suivent les voitures, et s'effacent au loin ou tout près. */
  private placeTags(): void {
    if (this.tags.length === 0) return;
    // L'image 3D remplit la fenêtre, l'interface garde ses proportions au milieu.
    const shown = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
    for (const { racer, text } of this.tags) {
      const at = this.over ? null : this.view.locate(racer);
      const alpha = at ? Phaser.Math.Clamp((1300 - at.distance) / 400, 0, 1) * Phaser.Math.Clamp((at.distance - 40) / 40, 0, 1) : 0;
      text.setVisible(alpha > 0);
      if (!at || alpha === 0) continue;
      text.setAlpha(alpha).setScale(Phaser.Math.Clamp(260 / at.distance, 0.6, 1));
      text.setPosition(WIDTH / 2 + ((at.x - 0.5) * window.innerWidth) / shown, HEIGHT / 2 + ((at.y - 0.5) * window.innerHeight) / shown);
    }
  }

  /** Le commentateur regarde la course et parle quand il se passe quelque chose. */
  private comment(order: number[]): void {
    const seen = this.racers.map((r) => ({ name: r.name, total: r.progress.total, finished: r.progress.finishMs !== null, tires: r.pit.done ? 1 : this.pitProgress(r) }));
    const line = this.commentator.update(this.clockMs, seen, order);
    if (line) this.say(line);
  }

  /** Dit et écrit une phrase. Le sous-titre reste même quand le son est coupé. */
  private say({ text, urgent }: Phrase): void {
    if (this.silent) return;
    this.subtitle.setText(text);
    if (!this.muted) this.voice.say(text, urgent);
    this.subtitleUntil = this.time.now + 1600 + text.length * 62;
  }

  /** Flammes aux échappements quand une voiture lâche les gaz ou freine à bonne allure. */
  private backfire(dt: number): void {
    this.racers.forEach((r, i) => {
      const speed = Math.hypot(r.state.vx, r.state.vy);
      const drop = (r.lastSpeed - speed) / Math.max(dt, 1e-3);
      r.lastSpeed = speed;
      // Pour le joueur, les flammes suivent les détonations qu'on entend.
      if (i === 0 && this.audio) return;
      if (speed <= 170 || drop <= 60 || Math.random() >= dt * 9) return;
      const size = 0.3 + Math.random() * 0.7;
      this.view.flame(i, size);
      if (i > 0) this.audio?.rivalPop(i - 1, size);
    });
  }

  private step(): void {
    // Au tout premier pas, aucun chiffre n'a encore sonné.
    const before = this.clockMs === -COUNTDOWN_MS ? null : Math.ceil(-this.clockMs / 1000);
    this.clockMs += STEP * 1000;
    const after = Math.ceil(-this.clockMs / 1000);
    if (after !== before && after >= 0) this.audio?.countdown(after === 0);
    if (after === 0 && before === 1) this.audio?.cheer(1);
    if (this.clockMs < 0) return;
    const places = this.racers.map(({ state }): Place => {
      const { along, side, distance } = locateOnTrack(this.track, state);
      return { along, offset: side * distance, speed: Math.hypot(state.vx, state.vy) };
    });
    for (const [i, r] of this.racers.entries()) {
      if (r.control === 'remote') {
        this.moveRemote(r);
        continue;
      }
      const { distance } = nearestOnTrack(this.track, r.state);
      const finished = r.progress.finishMs !== null;
      const input: DriveInput = finished
        ? { ...aiInput(this.track, r.state, r.stats, 0.4), throttle: 0.3 }
        : r.control === 'player'
          ? this.playerInput()
          : this.computerInput(r, this.lineFor(i, places));
      const { zone } = pitZone(this.track, r.state);
      r.state = stepCar(r.state, r.stats, input, zone !== null || distance <= this.track.roadWidth / 2, STEP, slopeAt(this.track, r.state));
      if (zone === 'limited' || zone === 'box') r.state = limitPitSpeed(r.state, STEP);
      if (!finished) ({ stop: r.pit, car: r.state } = servePit(this.track, r.pit, r.state, this.clockMs, STEP));
    }
    this.separateCars();
    for (const [i, r] of this.racers.entries()) {
      if (r.control === 'remote') continue;
      const { car, impact } = keepInside(this.track, r.state);
      r.state = car;
      if (i === 0) this.audio?.hit(impact / 300);
      const before = r.progress;
      r.progress = advance(before, nearestOnTrack(this.track, r.state).progress, this.clockMs, this.track.laps);
      if (before.finishMs === null && r.progress.finishMs !== null) r.progress = this.withPenalty(r);
      const note = i === 0 ? lapMessage(before, r.progress, this.track.laps) : null;
      if (note) {
        this.showNote(note);
      }
    }
    if (this.duo?.open && this.stepCount++ % (this.duo.grid.length > CROWDED ? SEND_EVERY * 2 : SEND_EVERY) === 0) this.sendCars(this.duo);
    this.checkFinish();
  }

  /** L'ordinateur s'arrête une fois aux stands, au tour prévu. */
  private computerInput(r: Racer, line?: Line): DriveInput {
    const from = fromStart(this.track, nearestOnTrack(this.track, r.state).progress * trackLength(this.track));
    const reach = pitReach(this.track);
    if (!r.pitting && !r.pit.done && r.progress.laps + 1 >= r.pitLap && from > -reach - 250 && from < -reach) {
      r.pitting = true;
      r.pitBox = this.freeBox(r);
    }
    if (from > reach || from < -reach - 300) r.pitting = false;
    return r.pitting ? pitInput(this.track, r.state, r.stats, r.pitBox, r.pit.done) : aiInput(this.track, r.state, r.stats, r.skill, line);
  }

  /** Emplacement prévu, ou le plus proche qui n'est ni occupé ni visé par une autre voiture. */
  private freeBox(r: Racer): number {
    const taken = this.racers.filter((o) => o !== r && (o.pitting || o.pit.startMs !== null) && !o.pit.done)
      .map((o) => boxAt(this.track, o.pit.startMs === null ? o.pitBox : pitZone(this.track, o.state).from).from);
    const boxes = Array.from({ length: 8 }, (_, i) => (i - 4) * 76 + 38).filter((box) => !taken.includes(box));
    return boxes.reduce((a, b) => (Math.abs(b - r.pitBox) < Math.abs(a - r.pitBox) ? b : a), boxes[0] ?? r.pitBox);
  }

  /** Ligne de la voiture i dans le trafic. Les voitures aux stands ne gênent personne. */
  private lineFor(i: number, places: Place[]): Line {
    const others = places.filter((p, j) => j !== i && Math.abs(p.offset) <= this.track.roadWidth / 2 && this.racers[j].pit.startMs === null);
    return chooseLine(this.track, places[i], others, this.racers[i].home);
  }

  /** Arrivée sans arrêt aux stands : du temps en plus. */
  private withPenalty({ progress, pit, remotePit }: Racer): Progress {
    if (pit.done || remotePit === 1 || progress.finishMs === null) return progress;
    return { ...progress, finishMs: progress.finishMs + PENALTY_MS };
  }

  private pitProgress(r: Racer): number {
    return r.control === 'remote' ? r.remotePit : serviceProgress(r.pit, this.clockMs);
  }

  /** Une visseuse par roue, au moment où le mécanicien s'en sert. */
  private wheelGuns(progress: number): void {
    const count = WHEEL_GUNS.filter((at) => progress < 1 && progress >= at).length;
    if (count > this.gunsHeard) this.audio?.wheelGun();
    this.gunsHeard = count;
  }

  private showNote(text: string): void {
    this.lapNote.setText(text);
    this.lapNoteUntil = this.clockMs + LAP_MESSAGE_MS;
  }

  private playerInput(): DriveInput {
    if (this.pauseMenu) return { throttle: 0, brake: 0, steer: 0 };
    const k = this.keys;
    const left = k.LEFT.isDown || k.Q.isDown || k.A.isDown;
    const right = k.RIGHT.isDown || k.D.isDown;
    const thumbs = this.touch?.input;
    return {
      throttle: k.UP.isDown || k.Z.isDown || k.W.isDown ? 1 : (thumbs?.throttle ?? 0),
      brake: k.DOWN.isDown || k.S.isDown ? 1 : (thumbs?.brake ?? 0),
      steer: Number(right) - Number(left) || (thumbs?.steer ?? 0),
    };
  }

  /** Écarte les voitures qui se touchent et échange leur vitesse dans l'axe du choc. */
  private separateCars(): void {
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        // Devant les garages, personne ne se bloque : l'ordinateur doit pouvoir atteindre son emplacement.
        if ([i, j].some((k) => this.racers[k].pitting || this.racers[k].pit.startMs !== null)) continue;
        const a = this.racers[i].state;
        const b = this.racers[j].state;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const overlap = CAR_RADIUS * 2 - dist;
        if (overlap <= 0) continue;
        const nx = dist > 0 ? (b.x - a.x) / dist : 1;
        const ny = dist > 0 ? (b.y - a.y) / dist : 0;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        const push = Math.max(0, closing) * 0.7;
        if (i === 0) this.audio?.hit(closing / 300);
        // Chaque ordinateur ne déplace que ses propres voitures.
        const [fixedA, fixedB] = [i, j].map((k) => this.racers[k].control === 'remote');
        if (fixedA && fixedB) continue;
        const shareA = fixedA ? 0 : fixedB ? 1 : 0.5;
        const backA = overlap * shareA;
        const backB = overlap - backA;
        if (!fixedA) this.racers[i].state = { ...a, x: a.x - nx * backA, y: a.y - ny * backA, vx: a.vx - nx * push, vy: a.vy - ny * push };
        if (!fixedB) this.racers[j].state = { ...b, x: b.x + nx * backB, y: b.y + ny * backB, vx: b.vx + nx * push, vy: b.vy + ny * push };
      }
    }
  }

  private createRacers(): void {
    const me = this.duo?.self ?? 'solo';
    const players = this.duo?.grid ?? [{ id: me, name: this.save.pilot, setup: this.save.setup }];
    const rivals = OPPONENTS.slice(0, GRID - players.length);
    const shift = Phaser.Math.Between(0, 2);
    const levels = Object.values(this.save.setup.upgrades).reduce((a, b) => a + b, 0) / 3;
    // Les adversaires progressent avec le joueur, avec un léger retard.
    const level = Math.min(MAX_UPGRADE_LEVEL, levels * 0.8);
    const rivalStats = computeStats({ ...DEFAULT_SETUP, upgrades: { engine: level, tires: level, brakes: level } });

    const add = (id: string, name: string, setup: CarSetup, stats: CarStats, control: Racer['control'], skill: number, slot: number, pitLap = 0, pitBox = 0): Racer => {
      const back = 50 + Math.floor(slot / 2) * 80;
      const lateral = (slot % 2 === 0 ? -1 : 1) * this.track.roadWidth * 0.2;
      const spot = pointAlong(this.track, -back);
      const ahead = pointAlong(this.track, -back + 10);
      const heading = Math.atan2(ahead.y - spot.y, ahead.x - spot.x);
      const state: CarState = {
        x: spot.x - Math.sin(heading) * lateral,
        y: spot.y + Math.cos(heading) * lateral,
        heading,
        vx: 0,
        vy: 0,
      };
      const progress = startProgress(nearestOnTrack(this.track, state).progress);
      return { name, state, stats, progress, setup, id, control, skill, target: null, pit: newPitStop(), pitLap, pitBox, home: (slot % 2 === 0 ? -1 : 1) * 14, pitting: false, remotePit: 0, lastSpeed: 0 };
    };
    this.racers = [
      add(me, players.find((player) => player.id === me)?.name || 'Vous', this.save.setup, computeStats(this.save.setup), 'player', 1, rivals.length + players.findIndex(player => player.id === me)),
      ...players.flatMap(({ id, name, setup }, index) => id === me ? [] : [
        add(id, name, setup, computeStats(setup),
          this.duo?.host && !this.duo.players.some(player => player.id === id) ? 'ai' : 'remote', 0.75,
          rivals.length + index, 2 + index % 3, (Math.floor(index / 3) * 2 - 4) * 76 + 38),
      ]),
      ...rivals.map((o, i) =>
        // Les arrêts sont répartis sur trois tours, chacun devant son garage.
        add(`rival-${i}`, o.name, { ...DEFAULT_SETUP, spoiler: 'small', wheels: 'sport', ...o.look }, rivalStats, this.duo && !this.duo.host ? 'remote' : 'ai', o.skill, i, 2 + ((i + shift) % 3), (Math.floor(i / 3) * 2 - 4) * 76 + 38),
      ),
    ];
  }

  private quit(): void {
    this.duo?.close();
    this.scene.start('menu');
  }

  private sendCars(duo: DuoSession): void {
    const round = (v: number, step = 10) => Math.round(v * step) / step;
    const cars = this.racers
      .filter((r) => duo.host || r.control === 'player')
      .map((r) => ({ ...r, tires: Math.floor(this.pitProgress(r) * 100) / 100 }))
      .map(({ id, state: s, progress, tires }) => ({
        id, pit: tires, x: round(s.x), y: round(s.y), heading: round(s.heading, 1000), vx: round(s.vx), vy: round(s.vy),
        // Arrondi vers le bas : un tour presque fini ne doit pas compter comme fini.
        progress: Math.floor(progress.total * 10000) / 10000,
      }));
    duo.sendRace({ type: 'state', cars });
  }

  private receive(message: DuoMessage, sender: string): void {
    if (message.type === 'finish') {
      const guest = this.racers.find((r) => r.id === sender && r.control === 'remote');
      if (guest?.progress.finishMs === null) {
        guest.progress = { ...guest.progress, finishMs: Math.max(0, this.clockMs) };
        guest.progress = this.withPenalty(guest);
      }
    }
    if (message.type === 'ranking') {
      const { standings } = message;
      if (standings.length === this.racers.length && this.racers.every(r => standings.some(entry => entry.id === r.id))) {
        this.finish(standings);
      }
    }
    if (message.type !== 'state') return;
    for (const { id, progress: total, pit, ...state } of message.cars) {
      const racer = this.racers.find((r) => r.id === id && r.control === 'remote');
      if (!racer) continue;
      racer.target = state;
      racer.remotePit = pit;
      const p = racer.progress;
      racer.progress = {
        ...p,
        total,
        last: ((total % 1) + 1) % 1,
        laps: Math.max(p.laps, Math.floor(total)),
        finishMs: p.finishMs ?? (!this.duo?.host && total >= this.track.laps ? Math.max(0, this.clockMs) : null),
      };
    }
  }

  /** Prolonge la trajectoire reçue et rapproche la voiture affichée en douceur. */
  private moveRemote(r: Racer): void {
    if (!r.target) return;
    const t = (r.target = { ...r.target, x: r.target.x + r.target.vx * STEP, y: r.target.y + r.target.vy * STEP });
    const s = r.state;
    // Trop loin : on place la voiture directement.
    const k = Math.hypot(t.x - s.x, t.y - s.y) > 200 ? 1 : 0.15;
    const turn = Math.atan2(Math.sin(t.heading - s.heading), Math.cos(t.heading - s.heading));
    r.state = {
      x: s.x + t.vx * STEP * (1 - k) + (t.x - s.x) * k,
      y: s.y + t.vy * STEP * (1 - k) + (t.y - s.y) * k,
      heading: s.heading + turn * k,
      vx: t.vx,
      vy: t.vy,
    };
  }

  /** L'ordinateur reprend les voitures de l'ami parti, pour finir la course. */
  private friendLeft(id?: string): void {
    const gone = this.racers.find((r) => r.id === id);
    // Le menu d'un duo n'arrête pas la course : on le ferme pour qu'elle ne se fige pas d'un coup.
    this.closePause();
    for (const r of this.racers) {
      if (r.control !== 'remote' || (id && r.id !== id)) continue;
      r.control = 'ai';
      r.pit = { done: r.remotePit === 1, startMs: null };
    }
    this.notice = gone ? `${gone.name} est parti, l’ordinateur prend sa voiture` : "L’hôte est parti, la course continue avec les bots";
    this.time.delayedCall(5000, () => (this.notice = ''));
  }

  private createHud(): void {
    const style = { fontFamily: 'sans-serif', color: '#ffffff', stroke: '#14171c', strokeThickness: 5 };
    this.hud = this.add.text(24, 20, '', { ...style, fontSize: '26px', lineSpacing: 6 }).setScrollFactor(0).setDepth(10);
    this.message = this.add.text(640, 220, '', { ...style, fontSize: '110px', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0).setDepth(10);
    this.warning = this.add
      .text(640, TOUCH ? 138 : 120, '', { ...style, fontSize: '32px', color: '#ffd166' })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(10);
    this.lapNote = this.add
      .text(640, 160, '', { ...style, fontSize: '44px', fontStyle: 'bold', align: 'center', lineSpacing: 4 })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(10);
    this.lapNoteUntil = 0;
    this.tags = this.racers.flatMap(({ id, name }, racer) => {
      if (racer === 0 || !this.duo?.grid.some((player) => player.id === id)) return [];
      return [{ racer, text: this.add.text(0, 0, name, { ...style, fontSize: '20px', fontStyle: 'bold', color: '#ffd166' }).setOrigin(0.5, 1).setScrollFactor(0).setDepth(8) }];
    });
    this.pitNote = this.add
      .text(TOUCH ? 640 : 698, TOUCH ? 92 : 622, '', { ...style, fontSize: '26px', fontStyle: 'bold', align: 'center', wordWrap: { width: 580 } })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(10);
    this.subtitle = this.add
      .text(TOUCH ? 640 : 698, TOUCH ? 12 : 712, '', { fontFamily: 'sans-serif', color: '#ffffff', fontSize: TOUCH ? '22px' : '18px', align: 'center', backgroundColor: '#0c0f14cc', padding: { x: 12, y: 5 }, wordWrap: { width: 580 } })
      .setOrigin(0.5, TOUCH ? 0 : 1)
      .setScrollFactor(0)
      .setDepth(22);
    this.subtitleUntil = 0;
    const map = this.add.graphics().setScrollFactor(0).setDepth(10);
    map.fillStyle(0x14171c, 0.6).fillRoundedRect(MAP.x - 14, MAP.y - 14, MAP.width + 28, MAP.height + 28, 8);
    map.lineStyle(5, 0xdfe3e8).strokePoints(this.track.centerline.map((p) => this.toMap(p)), true, true);
    this.dots = this.add.graphics().setScrollFactor(0).setDepth(11);
    this.box = new Gearbox(ENGINES[this.save.setup.model]);
    const others = new Set(this.children.list);
    this.meter = createSpeedometer(this, this.save.setup.model);
    const pieces = this.children.list.filter((o) => !others.has(o)) as Phaser.GameObjects.Image[];
    this.meterLayer = this.add.container(0, 0, pieces.sort((a, b) => a.depth - b.depth)).setDepth(10);
  }

  private mapScale(): (p: Point) => Phaser.Math.Vector2 {
    const xs = this.track.centerline.map((q) => q.x);
    const ys = this.track.centerline.map((q) => q.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const scale = Math.min(MAP.width / (Math.max(...xs) - minX), MAP.height / (Math.max(...ys) - minY));
    return (p) => new Phaser.Math.Vector2(MAP.x + (p.x - minX) * scale, MAP.y + (p.y - minY) * scale);
  }

  private updateHud(): void {
    const { progress } = this.racers[0];
    const position = this.officialPosition ?? ranking(this.racers.map((r) => r.progress)).indexOf(0) + 1;
    const lap = Math.min(progress.laps + 1, this.track.laps);
    const time = progress.finishMs ?? Math.max(0, this.clockMs);
    // Redessiner ce texte coûte cher sur téléphone : quinze fois par seconde suffisent.
    if (!TOUCH || this.hudFrame++ % 4 === 0) this.hud.setText([
      `Position ${position}/${this.racers.length}`,
      `Tour ${lap}/${this.track.laps}`,
      formatTime(time),
      this.racers[0].pit.done ? 'Arrêt aux stands fait' : 'Arrêt aux stands à faire',
    ]);
    this.pitNote.setText(this.over || progress.finishMs !== null ? '' : this.pitMessage());
    if (this.clockMs < 0) this.message.setText(String(Math.ceil(-this.clockMs / 1000)));
    else this.message.setText(this.clockMs < 800 ? 'Partez !' : '');
    const offCourse = progress.offCourse && !this.over;
    const waiting = !this.over && progress.finishMs !== null ? 'Arrivée enregistrée, classement en attente…' : '';
    const left = this.duo?.open && !this.over ? this.lastCall() : Infinity;
    const hurry = left < Infinity ? `Un pilote est arrivé : il vous reste ${Math.max(0, Math.ceil(left / 1000))} s` : '';
    this.warning.setText(waiting || hurry || (offCourse ? 'Raccourci : revenez là où vous avez quitté la piste' : this.notice));

    this.subtitle.setVisible(this.subtitle.text !== '' && this.time.now < this.subtitleUntil);
    this.lapNote.setVisible(!this.over && this.clockMs < this.lapNoteUntil);

    this.dots.clear();
    for (const r of [...this.racers].reverse()) {
      const p = this.toMap(r.state);
      this.dots.fillStyle(0xffffff).fillCircle(p.x, p.y, 7).fillStyle(r.setup.color).fillCircle(p.x, p.y, 5);
    }
  }

  /** Consigne pendant un passage aux stands, ou rappel quand il ne reste plus beaucoup de tours. */
  private pitMessage(): string {
    const { pit, state, progress } = this.racers[0];
    if (pit.startMs !== null) return `Changement de pneus : ${(((1 - serviceProgress(pit, this.clockMs)) * SERVICE_MS) / 1000).toFixed(1)} s`;
    const { zone } = pitZone(this.track, state);
    if (pit.done) return zone === 'box' || zone === 'limited' ? 'Pneus neufs, repartez !' : '';
    if (zone === 'box') return 'Freinez jusqu’à l’arrêt';
    if (zone === 'limited') return 'Arrêtez-vous dans un cadre jaune, devant un garage';
    if (zone === 'lane') return 'Entrée des stands';
    if (this.clockMs > 1500 && this.clockMs < 9000) return 'Un arrêt aux stands est obligatoire';
    if (progress.laps === this.track.laps - 1) return `Dernier tour : sans arrêt aux stands, ${PENALTY_MS / 1000} s de pénalité`;
    return '';
  }

  private checkFinish(): void {
    const { finishMs } = this.racers[0].progress;
    if (this.over) return;
    if (!this.duo?.open) {
      if (finishMs !== null) this.finish();
      return;
    }
    if (finishMs !== null && !this.reportedFinish) {
      this.reportedFinish = true;
      this.audio?.stopEngine();
      if (!this.duo.host) this.duo.sendRace({ type: 'finish', timeMs: finishMs });
    }
    if (!this.duo.host) return;
    if (this.lastCall() > 0 && this.racers.some(r => r.progress.finishMs === null)) return;
    this.estimateFinishes();
    const standings = ranking(this.racers.map(r => r.progress)).map(i => {
      const { id, progress } = this.racers[i];
      return { id, timeMs: progress.finishMs! };
    });
    this.duo.sendRace({ type: 'ranking', standings });
    this.finish(standings);
  }

  /** Temps laissé aux retardataires en ligne, en millisecondes. Infini tant qu'aucun joueur n'est arrivé. */
  private lastCall(): number {
    const arrivals = this.racers.flatMap(({ id, progress }) => (progress.finishMs !== null && this.duo?.grid.some((player) => player.id === id) ? [progress.finishMs] : []));
    return arrivals.length ? Math.min(...arrivals) + LAST_CALL_MS - this.clockMs : Infinity;
  }

  /** Arrivée probable des voitures encore en piste, d'après leur allure. */
  private estimateFinishes(): void {
    for (const r of this.racers) {
      const total = Math.max(0.1, r.progress.total);
      const missing = r.pit.done || r.remotePit === 1 || r.progress.finishMs !== null ? 0 : PENALTY_MS / 2;
      r.progress = { ...r.progress, finishMs: r.progress.finishMs ?? Math.max(this.clockMs, (this.clockMs * this.track.laps) / total) + missing };
    }
  }

  private finish(standings?: DuoStanding[]): void {
    if (this.over) return;
    this.over = true;
    this.closePause();
    this.audio?.stopEngine();
    const { id, progress, pit } = this.racers[0];
    // En ligne, les autres n'attendent pas toujours le dernier : son temps est alors estimé.
    const cutShort = standings !== undefined && !this.reportedFinish;
    const penalty = !pit.done && !cutShort;
    // Pénalisé en solo : on estime l'arrivée des voitures encore en piste, pour un classement juste.
    if (penalty && !standings) this.estimateFinishes();
    const order = standings
      ? standings.map(entry => this.racers.findIndex(r => r.id === entry.id))
      : ranking(this.racers.map(r => r.progress));
    const position = order.indexOf(0) + 1;
    this.officialPosition = position;
    standings?.forEach((entry, rank) => {
      this.racers[order[rank]].progress.finishMs = entry.timeMs;
    });
    const result: RaceResult = {
      position,
      totalMs: standings?.find(entry => entry.id === id)?.timeMs ?? progress.finishMs!,
      bestLapMs: progress.bestLapMs ?? Infinity,
      reward: raceReward(position),
    };
    this.audio?.finish(position === 1);
    this.audio?.cheer(position <= 3 ? 1 : 0.6);
    this.say(this.commentator.finish(position, penalty));
    const oldBest = this.save.bestLaps[this.track.id];
    const record = result.bestLapMs < (oldBest ?? Infinity);
    const { save, gained } = unlockRewards(this.save, this.track.id, position);
    writeSave({
      ...save,
      money: save.money + result.reward,
      bestLaps: record ? { ...save.bestLaps, [this.track.id]: result.bestLapMs } : save.bestLaps,
    });

    const panel = this.add.rectangle(640, 360, 860, 560, 0x14171c, 0.94).setScrollFactor(0).setDepth(20);
    const title = position === 1 ? 'Victoire !' : `Arrivée en position ${position}`;
    const lines = [
      `Temps : ${formatTime(result.totalMs)}${cutShort ? ' (estimé, la course est terminée)' : ''}`,
      ...(penalty ? [`Dont ${PENALTY_MS / 1000} s de pénalité : pas d'arrêt aux stands`] : []),
      ...(result.bestLapMs < Infinity ? [`Meilleur tour : ${formatTime(result.bestLapMs)}${record ? ' (record)' : ''}`] : []),
      `Gains : ${result.reward} crédits`,
      ...gained.map((r) => `Débloqué au garage : ${r.label}`),
    ];
    const names = order.map((i, rank) => `${rank + 1}. ${this.racers[i].name}${standings ? ` · ${formatTime(standings[rank].timeMs)}` : ''}`);
    const style = { fontFamily: 'sans-serif', color: '#ffffff' };
    this.add.text(640, panel.y - 235, title, { ...style, fontSize: '42px', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0).setDepth(21);
    this.add.text(640, panel.y - 195, lines, { ...style, fontSize: '22px', align: 'center', lineSpacing: 4 }).setOrigin(0.5, 0).setScrollFactor(0).setDepth(21);
    // Classement sur deux colonnes, le joueur en jaune.
    names.forEach((name, rank) => {
      const half = Math.ceil(names.length / 2);
      const text = this.add.text(rank < half ? 270 : 660, panel.y + (rank % half) * 28 - 5, name, { ...style, fontSize: '22px' });
      text.setScrollFactor(0).setDepth(21).setColor(order[rank] === 0 ? '#ffd166' : '#ffffff');
    });
    const y = panel.y + 225;
    const again = () => (this.duo?.open ? this.scene.start('duo') : startRace(this.scene, { trackId: this.track.id }));
    textButton(this, 520, y, this.duo?.open ? 'Salon' : 'Rejouer', again).setScrollFactor(0).setDepth(21);
    textButton(this, 750, y, 'Menu', () => this.quit()).setScrollFactor(0).setDepth(21);
  }
}
