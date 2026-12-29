import Phaser from 'phaser';

export function textButton(
  scene: Phaser.Scene, x: number, y: number, label: string, onClick: () => void, variant: 'default' | 'primary' = 'default',
): Phaser.GameObjects.Text {
  const background = variant === 'primary' ? '#b52237' : '#202c3e';
  const button = scene.add
    .text(x, y, label, {
      fontFamily: 'Arial, sans-serif',
      fontSize: '32px',
      color: '#f5f7fb',
      backgroundColor: background,
      padding: { x: 32, y: 14 },
    })
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true });
  button.on('pointerover', () => button.setBackgroundColor(variant === 'primary' ? '#ce2940' : '#394b64'));
  button.on('pointerout', () => button.setBackgroundColor(background));
  button.on('pointerup', onClick);
  return button;
}
