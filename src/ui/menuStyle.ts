import type Phaser from 'phaser';

export const displayFont = 'Arial Black, Arial, sans-serif';
export const muted = '#a4b2c4';

export function panel(scene: Phaser.Scene, x: number, y: number, width: number, height: number, opacity = 0.94): void {
  const shape = scene.add.graphics();
  shape.fillStyle(0x0d1521, opacity).fillRoundedRect(x, y, width, height, 12);
  shape.lineStyle(1, 0x8298b0, 0.30).strokeRoundedRect(x, y, width, height, 12);
}

export function accent(scene: Phaser.Scene, x: number, y: number, height: number): void {
  scene.add.rectangle(x, y, 4, height, 0xff4653).setOrigin(0);
}
