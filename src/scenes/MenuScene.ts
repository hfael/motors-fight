import Phaser from 'phaser';
import { formatTime } from '../core/race';
import { loadSave } from '../core/save';
import { TRACKS } from '../core/track';
import { textButton } from '../ui/textButton';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create(): void {
    const save = loadSave();
    const style = { fontFamily: 'sans-serif', color: '#aeb6c2', fontSize: '22px' };
    this.add
      .text(640, 130, 'Motors Fight', { ...style, fontSize: '84px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);
    this.add.text(640, 215, `${save.money} crédits`, style).setOrigin(0.5);

    TRACKS.forEach((track, i) => {
      const y = 300 + i * 100;
      textButton(this, 640, y, track.name, () => this.scene.start('race', { trackId: track.id }));
      const best = save.bestLaps[track.id];
      const detail = best ? `${track.laps} tours, meilleur tour ${formatTime(best)}` : `${track.laps} tours`;
      this.add.text(640, y + 44, detail, { ...style, fontSize: '18px' }).setOrigin(0.5);
    });
    textButton(this, 640, 330 + TRACKS.length * 100, 'Garage', () => this.scene.start('garage'));
    this.add.text(640, 690, 'Flèches ou ZQSD pour conduire, M pour couper le son, Échap pour quitter', { ...style, fontSize: '18px' }).setOrigin(0.5);
  }
}
