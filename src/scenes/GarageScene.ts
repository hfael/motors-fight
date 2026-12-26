import Phaser from 'phaser';
import { textButton } from '../ui/textButton';

export class GarageScene extends Phaser.Scene {
  constructor() {
    super('garage');
  }

  create(): void {
    this.add.text(640, 300, 'Garage à venir', { fontFamily: 'sans-serif', fontSize: '48px', color: '#ffffff' }).setOrigin(0.5);
    textButton(this, 640, 420, 'Retour', () => this.scene.start('menu'));
  }
}
