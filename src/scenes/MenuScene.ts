import Phaser from 'phaser';
import { formatTime } from '../core/race';
import { loadSave } from '../core/save';
import { TRACKS } from '../core/track';
import { reloadIfStale } from '../ui/freshVersion';
import { textButton } from '../ui/textButton';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  preload(): void {
    if (!this.textures.exists('menu-background')) {
      this.load.image('menu-background', `${import.meta.env.BASE_URL}textures/menu.jpg`);
    }
  }

  create(): void {
    // Lien d'invitation reçu d'un ami. On le retire de l'adresse pour ne pas le rejouer.
    const code = new URLSearchParams(location.search).get('duo');
    if (code) {
      history.replaceState(null, '', location.pathname);
      this.scene.start('duo', { code });
      return;
    }
    void reloadIfStale();
    if (this.textures.exists('menu-background')) {
      this.add.image(640, 360, 'menu-background').setDisplaySize(1280, 720);
      this.add.rectangle(640, 360, 1280, 720, 0x10151c, 0.62);
    }
    const save = loadSave();
    const style = { fontFamily: 'sans-serif', color: '#e4e9ef', fontSize: '22px' };
    this.add
      .text(640, 130, 'Motors Fight', { ...style, fontSize: '84px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);
    this.add.text(640, 215, `${save.money} crédits`, style).setOrigin(0.5);

    TRACKS.forEach((track, i) => {
      const x = 440 + (i % 2) * 400;
      const y = 310 + Math.floor(i / 2) * 110;
      textButton(this, x, y, track.name, () => this.scene.start('choose', { trackId: track.id }));
      const best = save.bestLaps[track.id];
      const detail = best ? `${track.laps} tours, meilleur tour ${formatTime(best)}` : `${track.laps} tours`;
      this.add.text(x, y + 46, detail, { ...style, fontSize: '18px' }).setOrigin(0.5);
    });
    textButton(this, 520, 570, 'Garage', () => this.scene.start('garage'));
    textButton(this, 750, 570, 'Jouer en duo', () => this.scene.start('duo'));
    this.add.text(640, 690, 'Flèches ou ZQSD pour conduire, C pour la vue intérieure, V pour le commentateur, M pour couper le son, Échap ou P pour la pause', { ...style, fontSize: '18px' }).setOrigin(0.5);
  }
}
