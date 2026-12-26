import Phaser from 'phaser';
import { GarageScene } from './scenes/GarageScene';
import { MenuScene } from './scenes/MenuScene';
import { RaceScene } from './scenes/RaceScene';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#14171c',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: 1280, height: 720 },
  scene: [MenuScene, GarageScene, RaceScene],
});

// Accès au jeu depuis la console, en développement seulement.
if (import.meta.env.DEV) Object.assign(window, { game });
