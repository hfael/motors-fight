import type Phaser from 'phaser';

export const displayFont = 'Arial Black, Arial, sans-serif';
export const muted = '#a4b2c4';

export function panel(scene: Phaser.Scene, x: number, y: number, width: number, height: number, opacity = 0.94): void {
  const shape = scene.add.graphics();
  const cut = 16;
  const points = [
    { x, y }, { x: x + width - cut, y }, { x: x + width, y: y + cut },
    { x: x + width, y: y + height }, { x: x + cut, y: y + height }, { x, y: y + height - cut },
  ];
  shape.fillStyle(0x111b28, opacity).fillPoints(points, true);
  shape.lineStyle(1, 0x8298b0, 0.55).strokePoints(points, true);
  shape.fillStyle(0x58728a, 0.12).fillPoints([
    { x: x + width * 0.58, y }, { x: x + width - cut, y },
    { x: x + width, y: y + cut }, { x: x + width, y: y + Math.min(height - 2, 48) },
  ], true);
  shape.lineStyle(2, 0x90d6ea, 0.8).lineBetween(x + 1, y + 1, x + Math.min(width * 0.24, 136), y + 1);
}

export function accent(scene: Phaser.Scene, x: number, y: number, height: number): void {
  const shape = scene.add.graphics();
  shape.fillStyle(0xff4653).fillPoints([
    { x: x + 8, y }, { x: x + 14, y }, { x: x + 6, y: y + height }, { x, y: y + height },
  ], true);
}
