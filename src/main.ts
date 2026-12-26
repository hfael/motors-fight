import Phaser from 'phaser';
import { ChooseScene } from './scenes/ChooseScene';
import { DuoScene } from './scenes/DuoScene';
import { GarageScene } from './scenes/GarageScene';
import { MenuScene } from './scenes/MenuScene';
import { RaceScene } from './scenes/RaceScene';
import { preloadPhotos } from './three/textures';

preloadPhotos();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: 1280, height: 720 },
  scene: [MenuScene, ChooseScene, GarageScene, DuoScene, RaceScene],
});

// Accès au jeu depuis la console, en développement seulement.
if (import.meta.env.DEV) Object.assign(window, { game });
