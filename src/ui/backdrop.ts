import type Phaser from 'phaser';

/** Fond CSS sous l'interface et sur toute la fenêtre. Il disparaît avec la scène, ou en appelant la fonction rendue. */
export function setBackdrop(scene: Phaser.Scene, background: string): () => void {
  const page = scene.game.canvas.parentElement!;
  const clear = () => {
    scene.events.off('shutdown', clear);
    page.style.background = '';
  };
  page.style.background = background;
  scene.events.once('shutdown', clear);
  return clear;
}
