import { TOUCH } from '../ui/touch';

/**
 * Réglages de l'image 3D : complets sur ordinateur, allégés sur téléphone pour rester fluides.
 * `simple` : matériaux mats, ombres des voitures seules et pas de lissage des bords.
 * `puffs` : bouffées de fumée et de poussière visibles à la fois.
 * `reach` : un objet de décor disparaît à cette distance, comptée en rayons de l'objet. Il ne fait alors plus que quelques pixels. `shortReach` sert quand l'appareil peine encore.
 */
export const QUALITY = TOUCH
  ? { simple: true, puffs: 90, pixels: 1.25, fewestPixels: 0.7, shadowMap: 512, shadowRange: 260, player: 0.6, rivals: 0.2, filmEvery: 90, mirrorEvery: 12, reach: 60, shortReach: 35 }
  : { simple: false, puffs: 420, pixels: 1.5, fewestPixels: 0.8, shadowMap: 2048, shadowRange: 700, player: 1, rivals: 0.5, filmEvery: 4, mirrorEvery: 4, reach: Infinity, shortReach: Infinity };

/** Images mesurées avant chaque décision, et durée au-delà de laquelle l'image est trop lourde (environ 40 par seconde). */
const SAMPLE = 30;
const SLOW_MS = 25;
/** Un onglet qui revient ou un chargement ne compte pas. */
const PAUSE_MS = 250;

/** Baisse la finesse de l'image tant que l'appareil ne suit pas. Elle ne remonte pas, pour ne pas osciller. */
export class PixelBudget {
  private total = 0;
  private count = 0;
  private last: number | null = null;
  /** L'appareil peine encore, même avec la finesse la plus basse. */
  strained = false;

  constructor(private pixels: number, private readonly fewest: number) {}

  /** À appeler à chaque image. Rend la nouvelle finesse quand elle change, sinon null. */
  tick(now: number): number | null {
    const spent = this.last === null ? Infinity : now - this.last;
    this.last = now;
    if (spent > PAUSE_MS || this.strained) return null;
    this.total += spent;
    if (++this.count < SAMPLE) return null;
    const slow = this.total / this.count > SLOW_MS;
    this.total = this.count = 0;
    if (!slow) return null;
    if (this.pixels <= this.fewest) {
      this.strained = true;
      return null;
    }
    this.pixels = Math.max(this.fewest, this.pixels * 0.85);
    return this.pixels;
  }
}

/** Effets d'image de l'ordinateur, du plus complet au plus simple. Voir `Effects`. */
export const FULL_EFFECTS = 3;
const forced = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('effets');

/** Quand l'ordinateur peine, on retire d'abord des effets, puis de la finesse. « ?effets=0 » à « ?effets=3 » impose un niveau. */
export class EffectBudget {
  level = forced === null ? FULL_EFFECTS : Math.max(0, Math.min(FULL_EFFECTS, Number(forced) || 0));
  private budget = new PixelBudget(1, 0.5);

  constructor(private readonly finest: number, private readonly fewest: number) {}

  /** À appeler à chaque image. Rend la nouvelle finesse quand elle change, sinon null. */
  tick(now: number): number | null {
    if (forced !== null) return null;
    const next = this.budget.tick(now);
    if (next === null) return null;
    if (this.level > 0) {
      this.level--;
      // Les effets passent d'abord : la finesse n'a pas encore bougé.
      if (this.level === 0) this.budget = new PixelBudget(this.finest, this.fewest);
      return null;
    }
    return next;
  }
}
