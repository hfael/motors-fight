import Phaser from 'phaser';
import { loadSave } from '../core/save';
import { TRACKS } from '../core/track';
import { hostDuo, joinDuo } from '../net/duo';
import { duoSession, openSession, type DuoSession } from '../net/session';
import { textButton } from '../ui/textButton';

/** Salon du duo : invitation, attente de l'ami, puis choix du circuit par l'hôte. */
export class DuoScene extends Phaser.Scene {
  constructor() {
    super('duo');
  }

  create(data: { code?: string }): void {
    const session = duoSession();
    if (session && !data.code) this.enter(session);
    else if (data.code) void this.join(data.code);
    else void this.invite();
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
      const copy = textButton(this, 640, 410, 'Copier le lien', () => {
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
      for (const key of ['menu', 'garage', 'duo']) game.scene.stop(key);
      game.scene.start('race', { trackId, duo: true });
    };
    session.onFriend = () => this.lobby(session);
    session.onClosed = () => this.fail(new Error('Votre ami a quitté la partie.'));
    this.events.once('shutdown', () => (session.onFriend = session.onClosed = null));
    session.link.send({ type: 'hello', setup: loadSave().setup });
    this.lobby(session);
  }

  private lobby(session: DuoSession): void {
    if (!session.friend) return this.show('Votre ami arrive…');
    this.show(session.host ? 'Votre ami est là. Choisissez le circuit.' : 'Vous êtes reliés. Votre ami choisit le circuit.');
    if (session.host) {
      TRACKS.forEach((track, i) => {
        textButton(this, 440 + (i % 2) * 400, 330 + Math.floor(i / 2) * 90, track.name, () => {
          session.link.send({ type: 'start', trackId: track.id });
          this.scene.start('race', { trackId: track.id, duo: true });
        });
      });
    }
    textButton(this, 800, 620, 'Garage', () => this.scene.start('garage', { back: 'duo' }));
  }

  private fail(error: unknown): void {
    this.show(error instanceof Error ? error.message : 'Connexion impossible.');
    textButton(this, 640, 400, 'Créer une partie', () => this.scene.restart({}));
  }

  private show(message: string): void {
    this.children.removeAll(true);
    const style = { fontFamily: 'sans-serif', color: '#ffffff' };
    this.add.text(640, 130, 'Jouer en duo', { ...style, fontSize: '64px', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(640, 235, message, { ...style, fontSize: '26px', color: '#c5ccd6' }).setOrigin(0.5);
    textButton(this, 480, 620, 'Menu', () => {
      duoSession()?.close();
      this.scene.start('menu');
    });
  }

  /** Rend une fonction qui dit si l'écran est resté ouvert depuis l'appel. */
  private watch(): () => boolean {
    let alive = true;
    this.events.once('shutdown', () => (alive = false));
    return () => alive;
  }
}
