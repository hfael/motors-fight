import Phaser from 'phaser';
import { aiInput } from '../core/ai';
import { computeStats, DEFAULT_SETUP, MAX_UPGRADE_LEVEL } from '../core/car';
import { raceReward } from '../core/garage';
import { stepCar } from '../core/physics';
import { advance, formatTime, ranking, startProgress, type Progress } from '../core/race';
import { loadSave, writeSave } from '../core/save';
import { GameSound } from '../core/sound';
import { nearestOnTrack, pointAlong, TRACKS } from '../core/track';
import type { CarSetup, CarState, CarStats, DriveInput, Point, RaceResult, SaveData, Track } from '../core/types';
import { createCarView } from '../ui/carView';
import { drawLandscape, drawRoadMarkings } from '../ui/sceneryView';
import { textButton } from '../ui/textButton';

interface Racer {
  name: string;
  state: CarState;
  stats: CarStats;
  progress: Progress;
  view: Phaser.GameObjects.Container;
  color: number;
  /** null pour le joueur. */
  skill: number | null;
}

const STEP = 1 / 60;
const CAR_RADIUS = 20;
const COUNTDOWN_MS = 3000;
const OPPONENTS = [
  { name: 'Nova', color: 0x3a86ff, skill: 0.9 },
  { name: 'Turbo', color: 0xffbe0b, skill: 0.75 },
  { name: 'Diesel', color: 0x2a9d8f, skill: 0.6 },
];
const MAP = { x: 1050, y: 510, width: 200, height: 180 };

export class RaceScene extends Phaser.Scene {
  private track!: Track;
  private save!: SaveData;
  private racers: Racer[] = [];
  private clockMs = 0;
  private accumulator = 0;
  private over = false;
  /** Un seul pour toutes les courses. null si le navigateur n'a pas Web Audio. */
  private audio: GameSound | null = null;
  private muted = false;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private hud!: Phaser.GameObjects.Text;
  private message!: Phaser.GameObjects.Text;
  private warning!: Phaser.GameObjects.Text;
  private dots!: Phaser.GameObjects.Graphics;

  constructor() {
    super('race');
  }

  create(data: { trackId?: string }): void {
    this.track = TRACKS.find((t) => t.id === data.trackId) ?? TRACKS[0];
    this.save = loadSave();
    this.clockMs = -COUNTDOWN_MS;
    this.accumulator = 0;
    this.over = false;

    drawLandscape(this, this.track);
    this.drawTrack();
    this.createRacers();
    drawRoadMarkings(this, this.track, this.racers.map((r) => r.state));
    this.createHud();
    this.keys = this.input.keyboard!.addKeys('UP,DOWN,LEFT,RIGHT,Z,Q,S,D,W,A') as typeof this.keys;
    this.input.keyboard!.on('keydown-M', (event: KeyboardEvent) => {
      if (event.repeat) return;
      this.muted = !this.muted;
      this.audio?.setMuted(this.muted);
    });
    if (!this.audio && this.sound instanceof Phaser.Sound.WebAudioSoundManager) this.audio = new GameSound(this.sound.context);
    this.events.once('shutdown', () => this.audio?.stop());
    this.input.keyboard!.once('keydown-ESC', () => this.scene.start('menu'));

    const player = this.racers[0];
    this.cameras.main.startFollow(player.view, true, 0.15, 0.15);
    this.cameras.main.centerOn(player.state.x, player.state.y);
  }

  update(_time: number, delta: number): void {
    this.accumulator += Math.min(delta / 1000, 0.1);
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      this.step();
    }
    for (const r of this.racers) r.view.setPosition(r.state.x, r.state.y).setRotation(r.state.heading);
    this.updateHud();
    if (!this.over) {
      const { state, stats } = this.racers[0];
      this.audio?.setEngine(Math.hypot(state.vx, state.vy) / stats.maxSpeed, this.playerInput().throttle);
    }
  }

  private step(): void {
    // Au tout premier pas, aucun chiffre n'a encore sonné.
    const before = this.clockMs === -COUNTDOWN_MS ? null : Math.ceil(-this.clockMs / 1000);
    this.clockMs += STEP * 1000;
    const after = Math.ceil(-this.clockMs / 1000);
    if (after !== before && after >= 0) this.audio?.countdown(after === 0);
    if (this.clockMs < 0) return;
    for (const r of this.racers) {
      const { distance } = nearestOnTrack(this.track, r.state);
      const finished = r.progress.finishMs !== null;
      const input: DriveInput = finished
        ? { ...aiInput(this.track, r.state, r.stats, 0.4), throttle: 0.3 }
        : r.skill === null
          ? this.playerInput()
          : aiInput(this.track, r.state, r.stats, r.skill);
      r.state = stepCar(r.state, r.stats, input, distance <= this.track.roadWidth / 2, STEP);
    }
    this.separateCars();
    for (const r of this.racers) {
      r.progress = advance(r.progress, nearestOnTrack(this.track, r.state).progress, this.clockMs, this.track.laps);
    }
    if (!this.over && this.racers[0].progress.finishMs !== null) this.finish();
  }

  private playerInput(): DriveInput {
    const k = this.keys;
    const left = k.LEFT.isDown || k.Q.isDown || k.A.isDown;
    const right = k.RIGHT.isDown || k.D.isDown;
    return {
      throttle: k.UP.isDown || k.Z.isDown || k.W.isDown ? 1 : 0,
      brake: k.DOWN.isDown || k.S.isDown ? 1 : 0,
      steer: Number(right) - Number(left),
    };
  }

  /** Écarte les voitures qui se touchent et échange leur vitesse dans l'axe du choc. */
  private separateCars(): void {
    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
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
        const half = overlap / 2;
        this.racers[i].state = { ...a, x: a.x - nx * half, y: a.y - ny * half, vx: a.vx - nx * push, vy: a.vy - ny * push };
        this.racers[j].state = { ...b, x: b.x + nx * half, y: b.y + ny * half, vx: b.vx + nx * push, vy: b.vy + ny * push };
      }
    }
  }

  private createRacers(): void {
    const levels = Object.values(this.save.setup.upgrades).reduce((a, b) => a + b, 0) / 3;
    // Les adversaires progressent avec le joueur, avec un léger retard.
    const level = Math.min(MAX_UPGRADE_LEVEL, levels * 0.8);
    const rivalStats = computeStats({ ...DEFAULT_SETUP, upgrades: { engine: level, tires: level, brakes: level } });

    const add = (name: string, setup: CarSetup, stats: CarStats, skill: number | null, slot: number): Racer => {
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
      const view = createCarView(this, setup).setPosition(state.x, state.y).setRotation(state.heading);
      const progress = startProgress(nearestOnTrack(this.track, state).progress);
      return { name, state, stats, progress, view, color: setup.color, skill };
    };
    this.racers = [
      add('Vous', this.save.setup, computeStats(this.save.setup), null, 3),
      ...OPPONENTS.map((o, i) =>
        add(o.name, { ...DEFAULT_SETUP, color: o.color, spoiler: 'small', wheels: 'sport' }, rivalStats, o.skill, i),
      ),
    ];
    this.racers[0].view.setDepth(1);
  }

  private drawTrack(): void {
    const { centerline: line, roadWidth } = this.track;
    const g = this.add.graphics().setDepth(-1.5);
    const stroke = (width: number, color: number) => {
      g.lineStyle(width, color).strokePoints(line, true, true);
      g.fillStyle(color);
      for (const p of line) g.fillCircle(p.x, p.y, width / 2);
    };
    stroke(roadWidth + 16, 0xf1f1f1);
    stroke(roadWidth, 0x3b3f46);

    // Ligne d'arrivée en damier.
    const angle = Math.atan2(line[1].y - line[0].y, line[1].x - line[0].x);
    const cell = roadWidth / 10;
    g.save();
    g.translateCanvas(line[0].x, line[0].y);
    g.rotateCanvas(angle);
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 2; col++) {
        g.fillStyle((row + col) % 2 ? 0xffffff : 0x111111).fillRect((col - 1) * cell, row * cell - roadWidth / 2, cell, cell);
      }
    }
    g.restore();
  }

  private createHud(): void {
    const style = { fontFamily: 'sans-serif', color: '#ffffff', stroke: '#14171c', strokeThickness: 5 };
    this.hud = this.add.text(24, 20, '', { ...style, fontSize: '26px', lineSpacing: 6 }).setScrollFactor(0).setDepth(10);
    this.message = this.add.text(640, 220, '', { ...style, fontSize: '110px', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0).setDepth(10);
    this.warning = this.add
      .text(640, 120, 'Raccourci : revenez là où vous avez quitté la piste', { ...style, fontSize: '32px', color: '#ffd166' })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(10)
      .setVisible(false);
    const map = this.add.graphics().setScrollFactor(0).setDepth(10);
    map.fillStyle(0x14171c, 0.6).fillRoundedRect(MAP.x - 14, MAP.y - 14, MAP.width + 28, MAP.height + 28, 8);
    map.lineStyle(5, 0xdfe3e8).strokePoints(this.track.centerline.map((p) => this.toMap(p)), true, true);
    this.dots = this.add.graphics().setScrollFactor(0).setDepth(11);
  }

  private toMap(p: Point): Phaser.Math.Vector2 {
    const xs = this.track.centerline.map((q) => q.x);
    const ys = this.track.centerline.map((q) => q.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const scale = Math.min(MAP.width / (Math.max(...xs) - minX), MAP.height / (Math.max(...ys) - minY));
    return new Phaser.Math.Vector2(MAP.x + (p.x - minX) * scale, MAP.y + (p.y - minY) * scale);
  }

  private updateHud(): void {
    const { progress, state } = this.racers[0];
    const position = ranking(this.racers.map((r) => r.progress)).indexOf(0) + 1;
    const lap = Math.min(progress.laps + 1, this.track.laps);
    const time = progress.finishMs ?? Math.max(0, this.clockMs);
    this.hud.setText([
      `Position ${position}/${this.racers.length}`,
      `Tour ${lap}/${this.track.laps}`,
      formatTime(time),
      `${Math.round(Math.hypot(state.vx, state.vy) * 0.45)} km/h`,
    ]);
    if (this.clockMs < 0) this.message.setText(String(Math.ceil(-this.clockMs / 1000)));
    else this.message.setText(this.clockMs < 800 ? 'Partez !' : '');
    this.warning.setVisible(progress.offCourse && !this.over);

    this.dots.clear();
    for (const r of [...this.racers].reverse()) {
      const p = this.toMap(r.state);
      this.dots.fillStyle(0xffffff).fillCircle(p.x, p.y, 7).fillStyle(r.color).fillCircle(p.x, p.y, 5);
    }
  }

  private finish(): void {
    this.over = true;
    this.audio?.stop();
    const { progress } = this.racers[0];
    const order = ranking(this.racers.map((r) => r.progress));
    const position = order.indexOf(0) + 1;
    const result: RaceResult = {
      position,
      totalMs: progress.finishMs!,
      bestLapMs: progress.bestLapMs!,
      reward: raceReward(position),
    };
    this.audio?.finish(position === 1);
    const oldBest = this.save.bestLaps[this.track.id];
    const record = oldBest === undefined || result.bestLapMs < oldBest;
    writeSave({
      ...this.save,
      money: this.save.money + result.reward,
      bestLaps: { ...this.save.bestLaps, [this.track.id]: record ? result.bestLapMs : oldBest },
    });

    const panel = this.add.rectangle(640, 350, 560, 460, 0x14171c, 0.94).setScrollFactor(0).setDepth(20);
    const title = position === 1 ? 'Victoire !' : `Arrivée en position ${position}`;
    const lines = [
      `Temps : ${formatTime(result.totalMs)}`,
      `Meilleur tour : ${formatTime(result.bestLapMs)}${record ? ' (record)' : ''}`,
      `Gains : ${result.reward} crédits`,
      '',
      ...order.map((i, rank) => `${rank + 1}. ${this.racers[i].name}`),
    ];
    const style = { fontFamily: 'sans-serif', color: '#ffffff' };
    this.add.text(640, panel.y - 185, title, { ...style, fontSize: '42px', fontStyle: 'bold' }).setOrigin(0.5).setScrollFactor(0).setDepth(21);
    this.add.text(640, panel.y - 10, lines, { ...style, fontSize: '24px', align: 'center', lineSpacing: 5 }).setOrigin(0.5).setScrollFactor(0).setDepth(21);
    const y = panel.y + 180;
    textButton(this, 520, y, 'Rejouer', () => this.scene.restart({ trackId: this.track.id })).setScrollFactor(0).setDepth(21);
    textButton(this, 750, y, 'Menu', () => this.scene.start('menu')).setScrollFactor(0).setDepth(21);
  }
}
