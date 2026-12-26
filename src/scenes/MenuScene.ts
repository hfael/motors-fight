import Phaser from 'phaser';
import { textButton } from '../ui/textButton';

export class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create(): void {
    this.add
      .text(640, 220, 'Motors Fight', { fontFamily: 'sans-serif', fontSize: '84px', fontStyle: 'bold', color: '#ffffff' })
      .setOrigin(0.5);
    textButton(this, 640, 400, 'Course', () => this.scene.start('race'));
    textButton(this, 640, 480, 'Garage', () => this.scene.start('garage'));
  }
}
