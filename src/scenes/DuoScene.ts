import Phaser from 'phaser';
import { setAppearance } from '../core/garage';
import { loadSave, writeSave } from '../core/save';
import { TRACKS } from '../core/track';
import { hostDuo, joinDuo } from '../net/duo';
import { duoSession, openSession, type DuoSession } from '../net/session';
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
      const { code, link } = await hostDuo();
      if (!alive()) return link.close();
      const session = openSession(link, true);
      const url = `${location.origin}${location.pathname}?duo=${code}`;
      this.show('Envoyez ce lien à votre ami, et gardez cette page ouverte.');
      this.add.text(640, 330, url, { fontFamily: 'monospace', fontSize: '22px', color: '#ffd166' }).setOrigin(0.5);
      const send = APP !== null || (TOUCH && 'share' in navigator);
      const copy = textButton(this, 640, 410, send ? 'Envoyer le lien' : 'Copier le lien', () => {
        // Le partage du téléphone. L'annuler n'est pas une erreur.
        if (APP) return APP.share(url);
        if (send) return void navigator.share({ title: 'Motors Fight', url }).catch(() => {});
        navigator.clipboard.writeText(url).then(
          () => copy.setText('Lien copié'),
          () => copy.setText('Copie impossible, recopiez-le'),
        );
      });
      link.onOpen(() => this.enter(session));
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
      this.enter(openSession(link, false));
    } catch (error) {
      if (alive()) this.fail(error);
    }
  }

  /** Les deux joueurs sont reliés. */
  private enter(session: DuoSession): void {
    const { game } = this;
    session.onStart = (trackId) => {
      for (const key of ['menu', 'choose', 'garage', 'duo']) game.scene.stop(key);
      startRace(game.scene, { trackId, duo: true });
    };
    session.onFriend = () => this.lobby(session);
    session.onClosed = () => this.fail(new Error('Votre ami a quitté la partie.'));
    this.events.once('shutdown', () => (session.onFriend = session.onClosed = null));
    session.link.send({ type: 'hello', setup: loadSave().setup });
    this.lobby(session);
  }

  private lobby(session: DuoSession): void {
    if (!session.friend) return this.show('Votre ami arrive…');
    this.show(session.host ? 'Votre ami est là. Choisissez votre voiture, puis le circuit.' : 'Choisissez votre voiture. Votre ami choisit le circuit.');
    const save = loadSave();
    this.view ??= new GarageView();
    this.view.setCar(save.setup);
    modelPicker(this, 960, 320, save, (model) => {
      const next = setAppearance(save, { model });
      writeSave(next);
      session.link.send({ type: 'hello', setup: next.setup });
      this.lobby(session);
    });
    if (session.host) {
      TRACKS.forEach((track, i) => {
        textButton(this, 760 + (i % 3) * 200, 420 + Math.floor(i / 3) * 62, track.name, () => {
          session.link.send({ type: 'start', trackId: track.id });
          startRace(this.scene, { trackId: track.id, duo: true });
        }).setFontSize(20).setPadding(12, TOUCH ? 15 : 9);
      });
    }
    textButton(this, 800, 620, 'Garage', () => this.scene.start('garage', { back: 'duo' }));
  }

  private fail(error: unknown): void {
    this.closeView();
    this.show(error instanceof Error ? error.message : 'Connexion impossible.');
    textButton(this, 640, 400, 'Créer une partie', () => this.scene.restart({}));
  }

  private show(message: string): void {
    this.children.removeAll(true);
    const style = { fontFamily: 'sans-serif', color: '#ffffff' };
    this.add.text(640, 130, 'Jouer en duo', { ...style, fontSize: '64px', fontStyle: 'bold' }).setOrigin(0.5);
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
