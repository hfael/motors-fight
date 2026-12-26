import Phaser from 'phaser';
import { ChooseScene } from './scenes/ChooseScene';
import { DuoScene } from './scenes/DuoScene';
import { GarageScene } from './scenes/GarageScene';
import { MenuScene } from './scenes/MenuScene';
import { RaceScene } from './scenes/RaceScene';
import { preloadPhotos } from './three/textures';
import { reloadIfStale } from './ui/freshVersion';
import { gameSize, SharpPlugin } from './ui/sharp';

void reloadIfStale();
preloadPhotos();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, ...gameSize() },
  plugins: { scene: [{ key: 'sharp', plugin: SharpPlugin }] },
  scene: [MenuScene, ChooseScene, GarageScene, DuoScene, RaceScene],
});

window.addEventListener('resize', () => {
  const { width, height } = gameSize();
  // Sans cette mesure, Phaser garderait l'ancienne taille de la fenêtre.
  game.scale.getParentBounds();
  game.scale.setGameSize(width, height);
});

// Accès au jeu depuis la console, en développement seulement.
if (import.meta.env.DEV) Object.assign(window, { game });
