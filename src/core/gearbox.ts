import type { EngineProfile } from './engines';

/** On rétrograde sous cette fraction de la vitesse maximale du rapport inférieur. */
const DOWNSHIFT_AT = 0.75;
/**
 * Le moteur suit la vitesse avec un léger retard, pour que tous les rapports s'entendent :
 * environ 5 s pour les monter tous (climbRate), 2 s pour redescendre.
 */
const FALL_RATE = 0.5;
const MIN_SHIFT_GAP = 0.4;
/** Durée du coup de gaz donné en rétrogradant. */
const BLIP_TIME = 0.16;

/** Ramène une valeur entre 0 et 1. Une valeur invalide (NaN) devient 0. */
export function clamp01(value: number): number {
  return value > 0 ? Math.min(value, 1) : 0;
}

/** Boîte automatique : rapport engagé et régime du moteur. La même règle sert au son et au compteur. */
export class Gearbox {
  /** Rapport engagé, 0 pour la première. */
  gear = 0;
  rpm: number;
  /** Vitesse suivie par le moteur, de 0 à 1, en retard sur la vraie. */
  speed = 0;
  private sinceShift = Infinity;
  /** Le dernier changement était une descente. */
  downshift = false;

  constructor(readonly profile: EngineProfile) {
    this.rpm = profile.idleRpm;
  }

  /** Allumage coupé, le temps de monter un rapport. */
  get shifting(): boolean {
    return !this.downshift && this.sinceShift < this.profile.shiftTime;
  }

  /** Coup de gaz, juste après avoir rétrogradé. */
  get blip(): boolean {
    return this.downshift && this.sinceShift < BLIP_TIME;
  }

  /** Avance de dt secondes. Rend le changement de rapport qui vient d'avoir lieu. */
  update(speedRatio: number, throttle: number, dt: number): 'up' | 'down' | null {
    const { gears, climbRate, idleRpm, launchRpm, maxRpm } = this.profile;
    const climb = climbRate * (1 - 0.5 * this.speed) * dt;
    this.speed += Math.min(climb, Math.max(-FALL_RATE * dt, clamp01(speedRatio) - this.speed));
    this.sinceShift += dt;
    const shift = this.change();

    // En première, l'embrayage patine : le régime monte avec les gaz avant la vitesse.
    const slip = this.gear === 0 ? idleRpm + (launchRpm - idleRpm) * clamp01(throttle) : idleRpm;
    this.rpm = Math.min(maxRpm, Math.max(slip, (this.speed / gears[this.gear]) * maxRpm * (this.blip ? 1.06 : 1)));
    return shift;
  }

  /** Un rapport à la fois, avec un écart minimal pour ne pas hésiter. */
  private change(): 'up' | 'down' | null {
    if (this.sinceShift < MIN_SHIFT_GAP) return null;
    const { gears } = this.profile;
    this.downshift = this.gear > 0 && this.speed < gears[this.gear - 1] * DOWNSHIFT_AT;
    const up = this.gear < gears.length - 1 && this.speed > gears[this.gear] * 0.97;
    if (!up && !this.downshift) return null;
    this.gear += up ? 1 : -1;
    this.sinceShift = 0;
    return up ? 'up' : 'down';
  }
}
