import Phaser from 'phaser';
import { setAppearance } from '../core/garage';
import { loadSave, writeSave } from '../core/save';
import { TRACKS } from '../core/track';
import { hostDuo, joinDuo, MAX_CARS } from '../net/duo';
import { duoSession, openGuestSession, openHostSession, type DuoSession } from '../net/session';
import { GarageView } from '../three/garageView';
import { hideStage } from '../three/stage';
import { APP } from '../ui/app';
import { startRace } from '../ui/loading';
import { nameButton } from '../ui/nameField';
import { modelPicker } from '../ui/modelPicker';
import { accent, displayFont, muted, panel } from '../ui/menuStyle';
import { textButton } from '../ui/textButton';
import { TOUCH } from '../ui/touch';

/** Salon de la course en ligne : invitation, liste des pilotes, puis choix du circuit par l'hôte. */
export class DuoScene extends Phaser.Scene {
  /** Voiture du joueur, montrée une fois relié au salon. */
  private view: GarageView | null = null;

  constructor() {
    super('duo');
  }

  create(data: { code?: string }): void {
    this.events.once('back', () => this.leave());
    this.events.once('shutdown', () => {
      this.events.off('back');
      this.closeView();
    });
    const session = duoSession();
    if (session && !data.code) this.enter(session);
    else if (data.code) void this.join(data.code);
    else void this.invite();
  }

  update(_time: number, delta: number): void {
    this.view?.update(Math.min(delta / 1000, 0.1));
  }

  private closeView(): void {
    this.view?.dispose();
    this.view = null;
    hideStage();
  }

  private async invite(): Promise<void> {
    this.show('Création de la partie…');
    const alive = this.watch();
    try {
      const room = await hostDuo();
      if (!alive()) return room.close();
      this.enter(openHostSession(room));
    } catch (error) {
      if (alive()) this.fail(error);
    }
  }

  private async join(code: string): Promise<void> {
    this.show('Connexion à la partie…');
    const alive = this.watch();
    try {
      const link = await joinDuo(code);
      if (!alive()) return link.close();
      this.enter(openGuestSession(link));
    } catch (error) {
      if (alive()) this.fail(error);
    }
  }

  private enter(session: DuoSession): void {
    if (!session.open) return this.fail(new Error(session.error ?? 'La partie est fermée.'));
    const { game } = this;
    session.onStart = (trackId) => {
      for (const key of ['menu', 'choose', 'garage', 'duo', 'race']) game.scene.stop(key);
      startRace(game.scene, { trackId, duo: true });
    };
    session.onRoster = () => this.lobby(session);
    session.onClosed = () => this.fail(new Error(session.error ?? 'La partie est fermée.'));
    this.events.once('shutdown', () => (session.onRoster = session.onClosed = null));
    const { pilot, setup } = loadSave();
    session.lobby(pilot, setup);
    this.lobby(session);
  }

  private lobby(session: DuoSession): void {
    if (!session.players.length) return this.show('En attente du salon…');
    const count = session.players.length;
    const grid = `${count}/${MAX_CARS} pilotes · ${MAX_CARS - count} bots`;
    this.show(session.host ? grid : `${grid} · L’hôte choisit le circuit`);
    const save = loadSave();
    this.view ??= new GarageView();
    this.view.setCar(save.setup);
    panel(this, 650, 249, 594, 338, 0.89);
    modelPicker(this, 960, 320, save, (model) => {
      const next = setAppearance(save, { model });
      writeSave(next);
      session.present(next.pilot, next.setup);
      this.lobby(session);
    });
    this.pilots(session);
    if (session.code) this.invitation(session.code);
    if (session.host && count >= 2) {
      TRACKS.forEach((track, i) => {
        textButton(this, 760 + (i % 3) * 200, 420 + Math.floor(i / 3) * 62, track.name, () => {
          session.start(track.id);
        }).setFontSize(20).setPadding(12, TOUCH ? 15 : 9);
      });
    }
    textButton(this, 720, 620, 'Garage', () => this.scene.start('garage', { back: 'duo' }));
  }

  /** Pilotes présents, sur deux lignes de six, le joueur en jaune. */
  private pilots({ players, self }: DuoSession): void {
    players.forEach(({ id, name }, i) => {
      const inRow = Math.min(6, players.length - (i < 6 ? 0 : 6));
      const x = 640 + ((i % 6) - (inRow - 1) / 2) * 200;
      this.add.text(x, i < 6 ? 196 : 228, `${i + 1}. ${name}`, { fontFamily: 'sans-serif', fontSize: '21px', color: id === self ? '#ffd166' : '#ffffff' }).setOrigin(0.5);
    });
    nameButton(this, 1090, 620, () => {
      const { pilot, setup } = loadSave();
      duoSession()?.present(pilot, setup);
    }).setFontSize(24).setPadding(20, TOUCH ? 19 : 14);
  }

  private invitation(code: string): void {
    const url = `${location.origin}${location.pathname}?duo=${code}`;
    const send = APP !== null || (TOUCH && 'share' in navigator);
    panel(this, 124, 480, 512, 106, 0.9);
    const copy = textButton(this, 380, 520, send ? 'Envoyer le lien' : 'Copier le lien', () => {
      if (APP) return APP.share(url);
      if (send) return void navigator.share({ title: 'Motors Fight', url }).catch(() => {});
      navigator.clipboard.writeText(url).then(
        () => copy.setText('Lien copié'),
        () => copy.setText('Copie impossible'),
      );
    });
    this.add.text(380, 561, url, { fontFamily: 'monospace', fontSize: '14px', color: '#ffd166' }).setOrigin(0.5);
  }

  private fail(error: unknown): void {
    this.closeView();
    this.show(error instanceof Error ? error.message : 'Connexion impossible.');
    textButton(this, 640, 400, 'Créer une partie', () => this.scene.restart({}));
  }

  private show(message: string): void {
    this.children.removeAll(true);
    const style = { fontFamily: 'sans-serif', color: '#ffffff' };
    panel(this, 40, 30, 1200, 215, 0.88);
    accent(this, 40, 62, 82);
    this.add.text(640, 81, 'Course en ligne', { ...style, fontFamily: displayFont, fontSize: '52px', fontStyle: 'bold italic' }).setOrigin(0.5);
    this.add.text(640, 145, message, { ...style, fontSize: '26px', color: muted }).setOrigin(0.5);
    textButton(this, 480, 620, 'Menu', () => this.leave());
  }

  private leave(): void {
    duoSession()?.close();
    this.scene.start('menu');
  }

  /** Rend une fonction qui dit si l'écran est resté ouvert depuis l'appel. */
  private watch(): () => boolean {
    let alive = true;
    this.events.once('shutdown', () => (alive = false));
    return () => alive;
  }
}
