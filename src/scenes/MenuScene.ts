import Phaser from 'phaser';
import { formatTime } from '../core/race';
import { loadSave } from '../core/save';
import { TRACKS } from '../core/track';
import { APP } from '../ui/app';
import { reloadIfStale } from '../ui/freshVersion';
import { setBackdrop } from '../ui/backdrop';
import { accent, displayFont, muted, panel } from '../ui/menuStyle';
import { nameButton } from '../ui/nameField';
import { textButton } from '../ui/textButton';
import { TOUCH } from '../ui/touch';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create(): void {
    const code = new URLSearchParams(location.search).get('duo');
    if (code) {
      history.replaceState(null, '', location.pathname);
      this.scene.start('duo', { code });
      return;
    }
    void reloadIfStale();

    const image = import.meta.env.BASE_URL + 'textures/menu.jpg';
    setBackdrop(this, 'linear-gradient(90deg, #090e17 0%, #090e17b8 36%, #090e1730 76%), url("' + image + '") center / cover');
    const save = loadSave();
    const style = { fontFamily: 'Arial, sans-serif', color: '#f5f7fb' };

    accent(this, 52, 92, 136);
    this.add.text(75, 76, 'MOTORS\nFIGHT', {
      ...style, fontFamily: displayFont, fontStyle: 'bold italic', fontSize: '76px', lineSpacing: -8, padding: { right: 12 },
    });
    this.add.text(76, 254, save.money.toLocaleString('fr-FR') + ' crédits', {
      ...style, color: '#ffcf7e', fontSize: '24px',
    });

    textButton(this, 76, 350, 'Course en ligne', () => this.scene.start('duo'), 'primary')
      .setOrigin(0, 0.5).setFixedSize(342, 58);
    textButton(this, 76, 424, 'Garage', () => this.scene.start('garage'))
      .setOrigin(0, 0.5).setFixedSize(342, 58);
    nameButton(this, 76, 498).setOrigin(0, 0.5).setFontSize(23).setFixedSize(342, 54);

    panel(this, 478, 66, 754, 562, 0.87);
    this.add.text(510, 93, 'Course solo', {
      ...style, fontFamily: displayFont, fontStyle: 'bold', fontSize: '34px',
    });
    TRACKS.forEach((track, i) => {
      const x = 510 + (i % 2) * 352;
      const y = 172 + Math.floor(i / 2) * 107;
      textButton(this, x, y, track.name, () => this.scene.start('choose', { trackId: track.id }))
        .setOrigin(0).setFontSize(27).setPadding(18, 12).setFixedSize(338, 92);
      const best = save.bestLaps[track.id];
      const detail = best ? track.laps + ' tours  ·  Record ' + formatTime(best) : track.laps + ' tours';
      this.add.text(x + 18, y + 53, detail, { ...style, color: muted, fontSize: '19px' });
      this.add.text(x + 305, y + 23, '›', { ...style, color: '#ff7981', fontSize: '30px' });
    });

    if (APP) {
      this.add.text(1232, 20, 'Confidentialité', { ...style, fontSize: '20px', padding: { x: 8, y: 8 } })
        .setOrigin(1, 0).setInteractive({ useHandCursor: true })
        .on('pointerup', () => location.assign('https://hfael.github.io/motors-fight/confidentialite.html'));
    }
    const help = TOUCH
      ? 'Pouce gauche pour tourner, pouce droit pour accélérer et freiner'
      : 'Flèches ou ZQSD pour conduire  ·  C Vue intérieure  ·  V Commentateur  ·  M Son  ·  Échap ou P Pause';
    this.add.text(640, 674, help, { ...style, color: muted, fontSize: TOUCH ? '24px' : '19px' }).setOrigin(0.5);
  }
}
