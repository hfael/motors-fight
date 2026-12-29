import Phaser from 'phaser';

const FINISHES: Record<string, [string, string, string]> = {
  '#202c3e': ['#2b3846', '#121a24', '#728697'],
  '#394b64': ['#395064', '#1d3142', '#95d8ef'],
  '#b52237': ['#e74858', '#931f31', '#ff9b9f'],
  '#ce2940': ['#ff6572', '#b32138', '#ffc0bf'],
  '#ffffff': ['#e9faff', '#a8d1df', '#ffffff'],
  '#e3ebf7': ['#e9faff', '#a8d1df', '#ffffff'],
};

class MenuButton extends Phaser.GameObjects.Text {
  override updateText(): this {
    const color = this.style.backgroundColor;
    this.style.backgroundColor = '';
    super.updateText();
    this.style.backgroundColor = color;

    const [top, bottom, edge] = FINISHES[color] ?? [color, color, '#7890a3'];
    const { context, width, height } = this;
    const corner = Math.min(11, height * 0.22);
    context.save();
    context.scale(this.style.resolution, this.style.resolution);
    context.globalCompositeOperation = 'destination-over';
    context.beginPath();
    context.moveTo(1, 1);
    context.lineTo(width - corner, 1);
    context.lineTo(width - 1, corner);
    context.lineTo(width - 1, height - 1);
    context.lineTo(corner, height - 1);
    context.lineTo(1, height - corner);
    context.closePath();
    context.strokeStyle = edge;
    context.stroke();
    const gradient = context.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, top);
    gradient.addColorStop(0.52, bottom);
    gradient.addColorStop(1, bottom);
    context.fillStyle = gradient;
    context.fill();
    context.restore();
    this.frame.source.update();
    return this;
  }
}

export function textButton(
  scene: Phaser.Scene, x: number, y: number, label: string, onClick: () => void, variant: 'default' | 'primary' = 'default',
): Phaser.GameObjects.Text {
  const background = variant === 'primary' ? '#b52237' : '#202c3e';
  const button = new MenuButton(scene, x, y, label, {
    fontFamily: 'Arial, sans-serif',
    fontSize: '32px',
    fontStyle: 'bold',
    color: '#f5f7fb',
    backgroundColor: background,
    padding: { x: 32, y: 14 },
  });
  scene.add.existing(button);
  button.setOrigin(0.5).setInteractive({ useHandCursor: true });
  const hover = variant === 'primary' ? '#ce2940' : '#394b64';
  button.on('pointerover', () => button.setBackgroundColor(hover));
  button.on('pointerdown', () => button.setBackgroundColor(background));
  button.on('pointerout', () => button.setBackgroundColor(background));
  button.on('pointerup', () => {
    button.setBackgroundColor(hover);
    onClick();
  });
  return button;
}
