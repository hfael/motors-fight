import Phaser from 'phaser';
import type { CarSetup } from '../core/types';

/** Dessine une voiture vue de dessus, tournée vers la droite, longue de 56 pixels. */
export function createCarView(scene: Phaser.Scene, setup: CarSetup): Phaser.GameObjects.Container {
  const g = scene.add.graphics();
  drawCar(g, setup);
  return scene.add.container(0, 0, [g]);
}

export function drawCar(g: Phaser.GameObjects.Graphics, setup: CarSetup): void {
  const dark = Phaser.Display.Color.IntegerToColor(setup.color).darken(30).color;
  g.clear();
  g.fillStyle(0x000000, 0.25).fillRoundedRect(-26, -11, 56, 30, 8);

  for (const x of [-17, 16]) {
    for (const y of [-15, 15]) {
      g.fillStyle(0x111111).fillRoundedRect(x - 7, y - 4, 14, 8, 2);
      drawRim(g, x, y, setup.wheels);
    }
  }

  g.fillStyle(setup.color).fillRoundedRect(-28, -13, 56, 26, 8);
  g.fillStyle(dark).fillRect(-10, -13, 3, 26).fillRect(14, -9, 10, 2).fillRect(14, 7, 10, 2);
  g.fillStyle(0x1d2733).fillRoundedRect(-16, -10, 26, 20, 5);
  g.fillStyle(setup.color).fillRoundedRect(-10, -8, 13, 16, 3);
  g.fillStyle(0xfff3b0).fillRect(25, -10, 3, 5).fillRect(25, 5, 3, 5);
  g.fillStyle(0x8c1c13).fillRect(-28, -10, 2, 5).fillRect(-28, 5, 2, 5);

  if (setup.spoiler !== 'none') {
    const large = setup.spoiler === 'large';
    const half = large ? 17 : 12;
    g.fillStyle(dark).fillRect(-26, -8, 5, 3).fillRect(-26, 5, 5, 3);
    g.fillStyle(0x20242b).fillRect(-31, -half, large ? 7 : 4, half * 2);
  }
}

function drawRim(g: Phaser.GameObjects.Graphics, x: number, y: number, wheels: CarSetup['wheels']): void {
  // Vues de dessus, les jantes dépassent sur le flanc extérieur du pneu.
  const outer = y + Math.sign(y) * 3;
  if (wheels === 'classic') g.fillStyle(0x9aa3ad).fillRect(x - 3, outer - 1, 6, 2);
  if (wheels === 'sport') g.fillStyle(0xe8edf2).fillRect(x - 6, outer - 1, 12, 2);
  if (wheels === 'star') {
    g.fillStyle(0xf4c430);
    for (const dx of [-5, -1, 3]) g.fillRect(x + dx, outer - 1.5, 2, 3);
  }
}
