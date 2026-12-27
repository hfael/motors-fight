import Phaser from 'phaser';
import { formatTime } from '../core/race';
import { loadSave } from '../core/save';
import { TRACKS } from '../core/track';
import { APP } from '../ui/app';
import { reloadIfStale } from '../ui/freshVersion';
import { setBackdrop } from '../ui/backdrop';
import { nameButton } from '../ui/nameField';
import { textButton } from '../ui/textButton';
import { TOUCH } from '../ui/touch';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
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
    // Le décor va jusqu'aux bords de la fenêtre, plus large que l'interface sur un téléphone.
    const veil = 'rgba(16, 21, 28, 0.62)';
    setBackdrop(this, `linear-gradient(${veil}, ${veil}), url("${import.meta.env.BASE_URL}textures/menu.jpg") center / cover`);
    const save = loadSave();
    const style = { fontFamily: 'sans-serif', color: '#e4e9ef', fontSize: '22px' };
    this.add
      .text(640, 130, 'Motors Fight', { ...style, fontSize: '84px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);
    this.add.text(640, 215, `${save.money} crédits`, style).setOrigin(0.5);

    TRACKS.forEach((track, i) => {
      // Trois par ligne, la dernière ligne au milieu.
      const row = Math.floor(i / 3);
      const count = Math.min(3, TRACKS.length - row * 3);
      const x = 640 + ((i % 3) - (count - 1) / 2) * 330;
      const y = 300 + row * 104;
      textButton(this, x, y, track.name, () => this.scene.start('choose', { trackId: track.id }));
      const best = save.bestLaps[track.id];
      const detail = best ? `${track.laps} tours, meilleur tour ${formatTime(best)}` : `${track.laps} tours`;
      this.add.text(x, y + 46, detail, { ...style, fontSize: '18px' }).setOrigin(0.5);
    });
    // Le Play Store demande ce lien dans l'application.
    if (APP) {
      this.add.text(1264, 24, 'Confidentialité', { ...style, fontSize: '20px', padding: { x: 12, y: 12 } }).setOrigin(1, 0).setInteractive()
        .on('pointerup', () => location.assign('https://hfael.github.io/motors-fight/confidentialite.html'));
    }
    nameButton(this, 330, 615);
    textButton(this, 640, 615, 'Garage', () => this.scene.start('garage'));
    textButton(this, 900, 615, 'Course en ligne', () => this.scene.start('duo'));
    const help = TOUCH
      ? 'Pouce gauche pour tourner, pouce droit pour accélérer et freiner'
      : 'Flèches ou ZQSD pour conduire, C pour la vue intérieure, V pour le commentateur, M pour couper le son, Échap ou P pour la pause';
    this.add.text(640, 690, help, { ...style, fontSize: TOUCH ? '24px' : '18px' }).setOrigin(0.5);
  }
}
