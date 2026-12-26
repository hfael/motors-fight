import Phaser from 'phaser';
import { textButton } from '../ui/textButton';

export class RaceScene extends Phaser.Scene {
  constructor() {
    super('race');
  }

  create(): void {
    this.add.text(640, 300, 'Course à venir', { fontFamily: 'sans-serif', fontSize: '48px', color: '#ffffff' }).setOrigin(0.5);
    textButton(this, 640, 420, 'Retour', () => this.scene.start('menu'));
  }
}
