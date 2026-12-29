import Phaser from 'phaser';
import { formatTime } from '../core/race';
import { loadSave } from '../core/save';
import { TRACKS } from '../core/track';
import type { Track } from '../core/types';
import { APP } from '../ui/app';
import { reloadIfStale } from '../ui/freshVersion';
import { setBackdrop } from '../ui/backdrop';
import { accent, displayFont, muted, panel } from '../ui/menuStyle';
import { nameButton } from '../ui/nameField';
import { textButton } from '../ui/textButton';
import { TOUCH } from '../ui/touch';

function circuitMap(scene: Phaser.Scene, track: Track, x: number, y: number): void {
  const { centerline } = track;
  const xs = centerline.map(point => point.x);
  const ys = centerline.map(point => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = 66 / Math.max(maxX - minX, maxY - minY);
  const points = centerline.map(point => ({
    x: x + (point.x - (minX + maxX) / 2) * scale,
    y: y + (point.y - (minY + maxY) / 2) * scale,
  }));
  const shape = scene.add.graphics();
  shape.lineStyle(7, 0x4ab3d0, 0.18).strokePoints(points, true);
  shape.lineStyle(2, 0x9fe5f6).strokePoints(points, true);
  shape.fillStyle(0xff5663).fillCircle(points[0].x, points[0].y, 3.5);
}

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
    setBackdrop(this, 'linear-gradient(0deg,#070c13 3%,#070c13f7 27%,transparent 62%), linear-gradient(90deg,#090e17ee,#090e1799 27%,transparent 68%), url("' + image + '") center / cover');
    const save = loadSave();
    const text = { fontFamily: 'Arial, sans-serif', color: '#f5f7fb' };
    const typography = { ...text, fontFamily: displayFont, fontStyle: 'bold italic' };

    accent(this, 47, 133, 129);
    this.add.text(67, 117, 'MOTORS\nFIGHT', {
      ...typography, fontSize: '76px', lineSpacing: -8, padding: { right: 12 },
    });
    this.add.text(1224, 33, save.money.toLocaleString('fr-FR') + ' CR', {
      ...typography, color: '#ffcf7e', fontSize: '23px', padding: { right: 4 },
    }).setOrigin(1, 0);
    nameButton(this, 1224, 78).setOrigin(1, 0.5).setFontSize(18).setPadding(16, 8);
    if (APP) {
      this.add.text(1224, 108, 'Confidentialité', { ...text, fontSize: '18px', padding: { x: 8, y: 8 } })
        .setOrigin(1, 0).setInteractive({ useHandCursor: true })
        .on('pointerup', () => location.assign('https://hfael.github.io/motors-fight/confidentialite.html'));
    }

    textButton(this, 69, 323, 'Course en ligne   ›', () => this.scene.start('duo'), 'primary')
      .setOrigin(0, 0.5).setFontSize(26).setFixedSize(282, 57);
    textButton(this, 69, 392, 'Garage   ›', () => this.scene.start('garage'))
      .setOrigin(0, 0.5).setFontSize(25).setFixedSize(282, 53);

    panel(this, 38, 446, 1204, 222, 0.95);
    this.add.text(58, 455, 'COURSE SOLO', {
      ...typography, fontSize: '25px', padding: { right: 6 },
    });
    TRACKS.forEach((track, i) => {
      const x = 56 + i * 168;
      const best = save.bestLaps[track.id];
      const detail = best ? formatTime(best) + '  ·  Record' : track.laps + ' tours';
      textButton(this, x, 496, '', () => this.scene.start('choose', { trackId: track.id }))
        .setOrigin(0).setFixedSize(160, 153);
      circuitMap(this, track, x + 80, 538);
      this.add.text(x + 80, 579, track.name, {
        ...text, fontSize: '18px', fontStyle: 'bold', align: 'center', wordWrap: { width: 140 },
      }).setOrigin(0.5, 0);
      this.add.text(x + 80, 631, detail, { ...text, color: muted, fontSize: '16px' }).setOrigin(0.5);
    });
    const help = TOUCH
      ? 'Pouce gauche pour tourner, pouce droit pour accélérer et freiner'
      : 'Flèches ou ZQSD Conduite  ·  C Vue intérieure  ·  V Commentateur  ·  M Son  ·  Échap ou P Pause';
    this.add.text(640, 693, help, { ...text, color: muted, fontSize: TOUCH ? '22px' : '17px' }).setOrigin(0.5);
  }
}
