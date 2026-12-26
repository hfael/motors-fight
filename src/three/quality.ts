import { TOUCH } from '../ui/touch';

/** Réglages de l'image 3D : complets sur ordinateur, allégés sur téléphone pour rester fluides. */
// `reach` : un objet de décor disparaît à cette distance, comptée en rayons de l'objet. Il ne fait alors plus que quelques pixels. `shortReach` sert quand l'appareil peine encore.
export const QUALITY = TOUCH
  ? { pixels: 1.5, fewestPixels: 0.8, shadowMap: 1024, shadowRange: 520, rivals: 0.25, filmEvery: 8, reach: 100, shortReach: 45 }
  : { pixels: 1.5, fewestPixels: 1.5, shadowMap: 2048, shadowRange: 700, rivals: 0.5, filmEvery: 4, reach: Infinity, shortReach: Infinity };

/** Images mesurées avant chaque décision, et durée au-delà de laquelle l'image est trop lourde (environ 40 par seconde). */
const SAMPLE = 45;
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
