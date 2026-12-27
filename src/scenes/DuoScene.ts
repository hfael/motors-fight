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
import { modelPicker } from '../ui/modelPicker';
import { textButton } from '../ui/textButton';
import { TOUCH } from '../ui/touch';

/** Salon du duo : invitation, attente de l'ami, puis choix du circuit par l'hôte. */
export class DuoScene extends Phaser.Scene {
  /** Voiture du joueur, montrée quand les deux joueurs sont reliés. */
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
    this.show('Connexion à votre ami…');
    const alive = this.watch();
    try {
      const link = await joinDuo(code);
      if (!alive()) return link.close();
      this.enter(openGuestSession(link));
    } catch (error) {
      if (alive()) this.fail(error);
    }
  }

  /** Les deux joueurs sont reliés. */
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
    session.lobby(loadSave().setup);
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
    modelPicker(this, 960, 320, save, (model) => {
      const next = setAppearance(save, { model });
      writeSave(next);
      session.updateSetup(next.setup);
      this.lobby(session);
    });
    if (session.code) this.invitation(session.code);
    if (session.host && count >= 2) {
      TRACKS.forEach((track, i) => {
        textButton(this, 760 + (i % 3) * 200, 420 + Math.floor(i / 3) * 62, track.name, () => {
          session.start(track.id);
        }).setFontSize(20).setPadding(12, TOUCH ? 15 : 9);
      });
    }
    textButton(this, 800, 620, 'Garage', () => this.scene.start('garage', { back: 'duo' }));
  }

  private invitation(code: string): void {
    const url = `${location.origin}${location.pathname}?duo=${code}`;
    const send = APP !== null || (TOUCH && 'share' in navigator);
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
    this.add.text(640, 130, 'Course en ligne', { ...style, fontSize: '64px', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(640, 235, message, { ...style, fontSize: '26px', color: '#c5ccd6' }).setOrigin(0.5);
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
