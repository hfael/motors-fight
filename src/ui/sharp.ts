import Phaser from 'phaser';
import { TOUCH } from './touch';

/** Les scènes placent leurs éléments dans cette surface, quelle que soit la taille de l'écran. */
export const WIDTH = 1280;
export const HEIGHT = 720;

/** Sur téléphone, l'interface reste nette à moins de points, et la puce graphique garde sa force pour la 3D. */
const MOST = TOUCH ? 1.4 : 3;

/** Pixels réels de l'écran pour un pixel de la surface de travail. Au-delà de 3, le gain ne se voit plus. */
export function pixelScale(): number {
  const shown = Math.min(window.innerWidth / WIDTH, window.innerHeight / HEIGHT);
  return Phaser.Math.Clamp(shown * window.devicePixelRatio, 1, MOST);
}

export const gameSize = (): { width: number; height: number } => {
  const k = pixelScale();
  return { width: Math.round(WIDTH * k), height: Math.round(HEIGHT * k) };
};

/** Dessine chaque scène à la résolution de l'écran, textes compris, au lieu d'agrandir une petite image. */
export class SharpPlugin extends Phaser.Plugins.ScenePlugin {
  boot(): void {
    const events = this.systems!.events;
    const fit = () => {
      this.scene!.cameras.main.setOrigin(0, 0).setZoom(this.game!.scale.width / WIDTH);
      this.scene!.children.each((o) => this.sharpen(o));
    };
    events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, (o: Phaser.GameObjects.GameObject) => this.sharpen(o));
    events.on(Phaser.Scenes.Events.START, () => {
      fit();
      this.game!.scale.on(Phaser.Scale.Events.RESIZE, fit);
    });
    events.on(Phaser.Scenes.Events.SHUTDOWN, () => this.game!.scale.off(Phaser.Scale.Events.RESIZE, fit));
  }

  private sharpen(o: Phaser.GameObjects.GameObject): void {
    if (o instanceof Phaser.GameObjects.Text) o.setResolution(this.game!.scale.width / WIDTH);
  }
}
