import type Phaser from 'phaser';

let cover: HTMLElement | null = null;

/** Lance une course derrière un écran d'attente : construire le circuit prend une à quelques secondes. */
export function startRace(scenes: Phaser.Scenes.ScenePlugin | Phaser.Scenes.SceneManager, data: { trackId: string; duo?: boolean }): void {
  if (cover) return;
  cover = document.createElement('div');
  cover.textContent = 'Préparation du circuit…';
  cover.style.cssText = 'position:fixed;inset:0;z-index:2;display:flex;align-items:center;justify-content:center;background:#14171c;color:#fff;font:24px sans-serif';
  document.body.append(cover);
  // Deux images de délai : le navigateur affiche l'écran d'attente avant le calcul.
  requestAnimationFrame(() => requestAnimationFrame(() => scenes.start('race', data)));
}

/** La course s'affiche : retire l'écran d'attente. */
export function raceShown(): void {
  cover?.remove();
  cover = null;
}
