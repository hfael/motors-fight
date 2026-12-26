import Phaser from 'phaser';

export function textButton(scene: Phaser.Scene, x: number, y: number, label: string, onClick: () => void): Phaser.GameObjects.Text {
  const button = scene.add
    .text(x, y, label, {
      fontFamily: 'sans-serif',
      fontSize: '32px',
      color: '#ffffff',
      backgroundColor: '#2b313b',
      padding: { x: 32, y: 14 },
    })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  button.on('pointerover', () => button.setBackgroundColor('#e5383b'));
  button.on('pointerout', () => button.setBackgroundColor('#2b313b'));
  button.on('pointerup', onClick);
  return button;
}
