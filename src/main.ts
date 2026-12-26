import Phaser from 'phaser';
import { DuoScene } from './scenes/DuoScene';
import { GarageScene } from './scenes/GarageScene';
import { MenuScene } from './scenes/MenuScene';
import { RaceScene } from './scenes/RaceScene';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: 1280, height: 720 },
  scene: [MenuScene, GarageScene, DuoScene, RaceScene],
});

// Accès au jeu depuis la console, en développement seulement.
if (import.meta.env.DEV) Object.assign(window, { game });
