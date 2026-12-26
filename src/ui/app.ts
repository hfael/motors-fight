import type Phaser from 'phaser';

/** Ce que l'application Android offre au jeu. Absent dans un navigateur. Voir android/…/GameActivity.java. */
interface MotorsApp {
  /** Dit une phrase et rend faux si le téléphone n'a pas de voix française. */
  say(id: number, text: string, rate: number, pitch: number): boolean;
  hush(): void;
  share(text: string): void;
}

declare global {
  interface Window {
    MotorsApp?: MotorsApp;
    /** Appelés par l'application : bouton retour, et voix qui commence ou s'arrête. */
    motorsBack?: () => boolean;
    motorsVoice?: (id: number, talking: boolean) => void;
  }
}

export const APP: MotorsApp | null = (typeof window !== 'undefined' && window.MotorsApp) || null;

/** Bouton retour d'Android. Rend faux au menu principal, où il quitte le jeu. */
export function setUpBack(game: Phaser.Game): void {
  window.motorsBack = () => {
    if (game.scene.isActive('menu')) return false;
    // Pendant une course, comme la touche Échap. Ailleurs, le bouton de retour de l'écran.
    const scene = game.scene.getScenes(true)[0];
    scene?.events.emit('back');
    return true;
  };
}
