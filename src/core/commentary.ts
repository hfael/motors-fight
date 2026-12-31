import { capital, FIXED, ME, SAY } from './phrases';

/** Ce que le commentateur voit d'une voiture. La première de la liste est celle du joueur. */
export interface Seen {
  name: string;
  /** Tours parcourus, avec la fraction du tour en cours. */
  total: number;
  finished: boolean;
  /** Changement de pneus : 0 avant ou sans arrêt, 1 quand il est fini. */
  tires: number;
}

/** Une phrase à dire. Une phrase urgente coupe la précédente. */
export interface Line {
  text: string;
  urgent: boolean;
}

interface Idea extends Line {
  /** Plus c'est grand, plus c'est important. */
  weight: number;
  /** Trop tard pour le dire après cette heure. */
  until: number;
}

/** Silence minimal entre deux phrases, selon leur longueur. */
const PAUSE_MS = 1100;
const MS_PER_LETTER = 62;
/** Un dépassement ne compte que si l'ordre tient ce temps : deux voitures côte à côte s'échangent sans cesse. */
const SETTLED_MS = 900;
/** Au départ tout le monde se double : on laisse passer. */
const QUIET_START_MS = 6000;
/** Remplissage quand il ne se passe rien. */
const LULL_MS = 11000;
/** Deux voitures à moins de cette part de tour se battent. */
const DUEL = 0.006;

/** Suit la course et choisit quoi dire, sans rien savoir du son ni de l'écran. */
export class Commentator {
  /** Ordre annoncé au public, et ordre en attente de confirmation. */
  private order: number[] | null = null;
  private pending: { key: string; since: number } = { key: '', since: 0 };
  private before: Seen[] = [];
  private ideas: Idea[] = [];
  private busyUntil = -Infinity;
  private lastSaid = 0;
  private lastLines: string[] = [];
  private over = false;

  /** `laps` : tours de la course. `random` : de 0 à 1, à remplacer dans les tests. */
  constructor(private readonly circuit: string, private readonly laps: number, private readonly random: () => number = Math.random) {}

  /** À appeler à chaque image. `order` : indices des voitures, de la première à la dernière. Renvoie la phrase à dire maintenant. */
  update(now: number, cars: Seen[], order: number[]): Line | null {
    if (this.over) return null;
    const was = this.before;
    this.before = cars.map((car) => ({ ...car }));
    if (was.length !== cars.length) {
      this.think(now, 9, 3000, false, [
        `${SAY.welcome(this.circuit)} ${SAY.grid(cars.length, this.laps)}`,
        `${SAY.warm(this.circuit)} ${SAY.only(cars.length, this.laps)}`,
      ]);
      return this.speak(now);
    }
    if (now < 0) return this.speak(now);
    if (this.order === null) {
      this.order = [...order];
      this.think(now, 10, 1500, true, [...FIXED.start]);
      return this.speak(now);
    }
    this.watchLaps(now, was, cars, order);
    this.watchPits(now, was, cars);
    this.watchOrder(now, cars, order);
    if (now - this.lastSaid > LULL_MS && now > QUIET_START_MS) this.fill(now, cars, order);
    return this.speak(now);
  }

  /** Arrivée du joueur : la dernière phrase de la course. */
  finish(position: number, penalty: boolean): Line {
    this.over = true;
    const [v, again] = [FIXED.victory, FIXED.again];
    const line = position === 1
      ? this.pick([`${v[0]} ${v[1]}`, `${v[2]} ${v[3]}`, `${v[4]} ${v[5]}`])
      : position <= 3
        ? this.pick([SAY.podium(position), `${FIXED.flag} ${SAY.podium(position)}`])
        : this.pick([`${SAY.ends(position)} ${again[0]}`, `${FIXED.flag} ${SAY.ends(position)} ${again[1]}`]);
    return { text: penalty ? `${line} ${FIXED.penalty}` : line, urgent: true };
  }

  private name(cars: Seen[], i: number): string {
    return i === 0 ? ME : cars[i].name;
  }

  private watchLaps(now: number, was: Seen[], cars: Seen[], order: number[]): void {
    const leader = order[0];
    const [old, lap] = [Math.floor(was[leader].total), Math.floor(cars[leader].total)];
    const name = this.name(cars, leader);
    if (lap > old && lap >= 1) {
      if (lap === this.laps - 1) this.think(now, 9, 5000, true, [`${FIXED.last[0]} ${SAY.ahead(name)}`, `${FIXED.last[1]} ${SAY.leads(name)}`]);
      else if (lap < this.laps) {
        const left = this.laps - lap;
        this.think(now, 5, 5000, false, [`${SAY.lapLed(name)} ${SAY.left(left)}`, `${SAY.lap(lap + 1, this.laps)} ${SAY.leading(name)}`]);
      }
    }
    cars.forEach((car, i) => {
      if (i !== 0 && car.finished && !was[i].finished && order[0] === i) this.think(now, 9, 5000, true, [SAY.wins(car.name)]);
    });
    const mine = Math.floor(cars[0].total);
    if (leader !== 0 && mine > Math.floor(was[0].total) && mine >= 1 && mine < this.laps) {
      this.think(now, 6, 4000, false, [SAY.crosses(order.indexOf(0) + 1)]);
    }
  }

  private watchPits(now: number, was: Seen[], cars: Seen[]): void {
    cars.forEach((car, i) => {
      const name = this.name(cars, i);
      const weight = i === 0 ? 8 : 4;
      if (was[i].tires === 0 && car.tires > 0 && car.tires < 1) {
        this.think(now, weight, 2500, false, [`${SAY.stops(name)} ${FIXED.crew}`, SAY.tires(name)]);
      }
      if (i === 0 && was[i].tires < 1 && car.tires === 1) this.think(now, 8, 3000, false, [...FIXED.out]);
    });
  }

  private watchOrder(now: number, cars: Seen[], order: number[]): void {
    const key = order.join();
    if (key !== this.pending.key) this.pending = { key, since: now };
    if (now - this.pending.since < SETTLED_MS || key === this.order!.join()) return;
    const old = this.order!;
    this.order = [...order];
    if (now < QUIET_START_MS) return;
    const [from, to] = [old.indexOf(0) + 1, order.indexOf(0) + 1];
    const calm = (i: number) => cars[i].tires === 0 || cars[i].tires === 1;
    if (to < from) {
      const passed = old[to - 1];
      const rival = this.name(cars, passed);
      if (to === 1) this.think(now, 9, 3000, true, [FIXED.lead, `${FIXED.did} ${SAY.passes(rival)} ${FIXED.front}`]);
      else if (from - to > 1) this.think(now, 8, 3000, true, [`${SAY.jump(from - to)} ${SAY.at(to)}`]);
      else this.think(now, 8, 2500, true, [`${SAY.passes(rival)} ${SAY.place(to)}`, `${SAY.move(rival)} ${SAY.at(to)}`, SAY.through(rival)]);
    } else if (to > from) {
      const rival = this.name(cars, order[from - 1]);
      if (!calm(0)) return;
      this.think(now, 7, 2500, false, [`${SAY.lost(rival)} ${SAY.back(to)}`, `${SAY.ouch(rival)} ${FIXED.react}`]);
    } else if (order[0] !== old[0]) {
      this.think(now, 6, 3000, false, [`${FIXED.change} ${SAY.leads(this.name(cars, order[0]))}`, SAY.first(this.name(cars, order[0]))]);
    } else {
      const at = order.findIndex((i, rank) => i !== old[rank]);
      const [up, down] = [order[at], order[at + 1]];
      if (up && down && calm(down)) this.think(now, 3, 2000, false, [SAY.pair(this.name(cars, up), this.name(cars, down)), SAY.nice(this.name(cars, up)), SAY.fooled(this.name(cars, down))]);
    }
  }

  /** Quand la course est calme : l'écart le plus serré, ou la situation du joueur. */
  private fill(now: number, cars: Seen[], order: number[]): void {
    const at = order.indexOf(0);
    const gap = (rank: number) => Math.abs(cars[order[rank]].total - cars[order[rank + 1]].total);
    const lines: string[] = [];
    if (at > 0 && gap(at - 1) < DUEL) lines.push(SAY.close(this.name(cars, order[at - 1])), SAY.reach(this.name(cars, order[at - 1])));
    if (at + 1 < order.length && gap(at) < DUEL) lines.push(SAY.chased(this.name(cars, order[at + 1])), SAY.pressed(this.name(cars, order[at + 1])));
    const duel = order.findIndex((_, rank) => rank + 1 < order.length && rank !== at && rank + 1 !== at && gap(rank) < DUEL);
    if (duel >= 0) lines.push(SAY.duel(this.name(cars, order[duel])));
    if (at === 0) lines.push(...FIXED.mine);
    else lines.push(SAY.still(at + 1), SAY.pace(this.name(cars, order[0])));
    if (cars[0].tires === 0 && cars[0].total > 0.6) lines.push(FIXED.pit.join(' '));
    lines.push(...FIXED.mood);
    this.think(now, 1, 500, false, lines);
  }

  /** Retient une idée, avec plusieurs façons de la dire. */
  private think(now: number, weight: number, lasts: number, urgent: boolean, choices: string[]): void {
    this.ideas.push({ text: this.pick(choices.map(capital)), weight, urgent, until: now + lasts });
  }

  /** Une phrase au hasard, si possible pas entendue récemment. */
  private pick(choices: string[]): string {
    const fresh = choices.filter((text) => !this.lastLines.includes(text));
    const from = fresh.length ? fresh : choices;
    return from[Math.min(from.length - 1, Math.floor(this.random() * from.length))];
  }

  /** La meilleure idée encore d'actualité, quand le commentateur a fini de parler ou que c'est urgent. */
  private speak(now: number): Line | null {
    this.ideas = this.ideas.filter((idea) => idea.until >= now).sort((a, b) => b.weight - a.weight);
    const best = this.ideas[0];
    if (!best || (now < this.busyUntil && !best.urgent)) return null;
    // Une phrase chasse les autres, sauf les plus importantes qui attendent leur tour.
    this.ideas = this.ideas.slice(1).filter((idea) => idea.weight >= 7);
    this.busyUntil = now + PAUSE_MS + best.text.length * MS_PER_LETTER;
    this.lastSaid = this.busyUntil;
    this.lastLines = [...this.lastLines.slice(-7), best.text];
    return { text: best.text, urgent: best.urgent };
  }
}
