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

const ME = 'notre pilote';
const ORDINALS = ['première', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième', 'onzième', 'douzième'];
const place = (n: number) => `${ORDINALS[n - 1] ?? `${n}e`} place`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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
        `Bienvenue sur le circuit ${this.circuit} ! ${cars.length} voitures sur la grille, ${this.laps} tours à parcourir.`,
        `Les moteurs chauffent sur le circuit ${this.circuit}. ${this.laps} tours, ${cars.length} voitures, un seul vainqueur !`,
      ]);
      return this.speak(now);
    }
    if (now < 0) return this.speak(now);
    if (this.order === null) {
      this.order = [...order];
      this.think(now, 10, 1500, true, ["C'est parti !", 'Et c’est le départ !', 'Les feux sont éteints, c’est parti !']);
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
    const line = position === 1
      ? this.pick(['Victoire de notre pilote ! Quelle course magnifique !', 'C’est gagné ! Notre pilote passe la ligne en tête !', 'Le drapeau à damier, et c’est la victoire ! Bravo !'])
      : position <= 3
        ? this.pick([`Notre pilote termine à la ${place(position)}, c’est un podium !`, `Drapeau à damier ! Un beau podium, ${place(position)} pour notre pilote !`])
        : this.pick([`Notre pilote termine à la ${place(position)}. On attend la revanche !`, `Drapeau à damier, ${place(position)} pour notre pilote. Il fera mieux la prochaine fois !`]);
    return { text: penalty ? `${line} Et une pénalité, faute d’arrêt aux stands.` : line, urgent: true };
  }

  private name(cars: Seen[], i: number): string {
    return i === 0 ? ME : cars[i].name === 'Votre ami' ? 'son ami' : cars[i].name;
  }

  private watchLaps(now: number, was: Seen[], cars: Seen[], order: number[]): void {
    const leader = order[0];
    const [old, lap] = [Math.floor(was[leader].total), Math.floor(cars[leader].total)];
    const name = this.name(cars, leader);
    if (lap > old && lap >= 1) {
      if (lap === this.laps - 1) this.think(now, 9, 5000, true, [`Dernier tour ! ${capital(name)} est en tête !`, `La cloche sonne, c’est le dernier tour ! ${capital(name)} mène la course !`]);
      else if (lap < this.laps) {
        const left = this.laps - lap;
        this.think(now, 5, 5000, false, [`${capital(name)} boucle le tour ${lap} en tête. Encore ${left} tours !`, `Tour ${lap + 1} sur ${this.laps}, et c’est ${name} qui mène.`]);
      }
    }
    cars.forEach((car, i) => {
      if (i !== 0 && car.finished && !was[i].finished && order[0] === i) this.think(now, 9, 5000, true, [`${capital(this.name(cars, i))} passe la ligne et gagne la course !`]);
    });
    const mine = Math.floor(cars[0].total);
    if (leader !== 0 && mine > Math.floor(was[0].total) && mine >= 1 && mine < this.laps) {
      const at = place(order.indexOf(0) + 1);
      this.think(now, 6, 4000, false, [`Notre pilote passe la ligne à la ${at}.`, `${capital(at)} pour notre pilote au passage sur la ligne.`]);
    }
  }

  private watchPits(now: number, was: Seen[], cars: Seen[]): void {
    cars.forEach((car, i) => {
      const name = capital(this.name(cars, i));
      const weight = i === 0 ? 8 : 4;
      if (was[i].tires === 0 && car.tires > 0 && car.tires < 1) {
        this.think(now, weight, 2500, false, [`${name} s’arrête aux stands ! Les mécaniciens se jettent sur les roues.`, `Arrêt aux stands pour ${this.name(cars, i)}, quatre pneus neufs !`]);
      }
      if (i === 0 && was[i].tires < 1 && car.tires === 1) this.think(now, 8, 3000, false, ['C’est reparti, quel arrêt rapide !', 'Pneus neufs, notre pilote peut attaquer !']);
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
      if (to === 1) this.think(now, 9, 3000, true, ['Notre pilote prend la tête de la course !', `Il l’a fait ! Notre pilote double ${rival} et prend la tête !`]);
      else if (from - to > 1) this.think(now, 8, 3000, true, [`Notre pilote gagne ${from - to} places d’un coup ! Le voilà à la ${place(to)} !`]);
      else this.think(now, 8, 2500, true, [`Notre pilote double ${rival} ! ${capital(place(to))} !`, `Quel dépassement sur ${rival} ! Notre pilote est à la ${place(to)} !`, `Et ça passe devant ${rival} !`]);
    } else if (to > from) {
      const rival = capital(this.name(cars, order[from - 1]));
      if (!calm(0)) return;
      this.think(now, 7, 2500, false, [`${rival} passe devant notre pilote, qui recule à la ${place(to)}.`, `Aïe, ${rival} prend l’avantage ! Notre pilote doit réagir.`]);
    } else if (order[0] !== old[0]) {
      this.think(now, 6, 3000, false, [`Changement en tête : ${this.name(cars, order[0])} mène la course !`, `${capital(this.name(cars, order[0]))} prend la première place !`]);
    } else {
      const at = order.findIndex((i, rank) => i !== old[rank]);
      const [up, down] = [order[at], order[at + 1]];
      if (up !== undefined && down !== undefined && calm(down)) this.think(now, 3, 2000, false, [`${this.name(cars, up)} double ${this.name(cars, down)} pour la ${place(at + 1)}.`, `Belle manœuvre de ${this.name(cars, up)} sur ${this.name(cars, down)} !`, `Derrière, ${this.name(cars, up)} prend le meilleur sur ${this.name(cars, down)}.`, `${this.name(cars, down)} se fait surprendre par ${this.name(cars, up)} !`]);
    }
  }

  /** Quand la course est calme : l'écart le plus serré, ou la situation du joueur. */
  private fill(now: number, cars: Seen[], order: number[]): void {
    const at = order.indexOf(0);
    const gap = (rank: number) => Math.abs(cars[order[rank]].total - cars[order[rank + 1]].total);
    const lines: string[] = [];
    if (at > 0 && gap(at - 1) < DUEL) lines.push(`Notre pilote est dans les roues de ${this.name(cars, order[at - 1])}, ça va passer !`, `Regardez cet écart, ${this.name(cars, order[at - 1])} est à portée !`);
    if (at + 1 < order.length && gap(at) < DUEL) lines.push(`Attention, ${this.name(cars, order[at + 1])} revient très fort derrière notre pilote !`, `${this.name(cars, order[at + 1])} met la pression sur notre pilote !`);
    const duel = order.findIndex((_, rank) => rank + 1 < order.length && rank !== at && rank + 1 !== at && gap(rank) < DUEL);
    if (duel >= 0) lines.push(`Belle bagarre entre ${this.name(cars, order[duel])} et ${this.name(cars, order[duel + 1])} pour la ${place(duel + 1)} !`);
    if (at === 0) lines.push('Notre pilote mène la course, avec un rythme impressionnant.', 'Personne ne semble pouvoir arrêter notre pilote.');
    else lines.push(`Notre pilote est à la ${place(at + 1)}, la course est encore longue.`, `En tête, ${this.name(cars, order[0])} garde un bon rythme.`);
    if (cars[0].tires === 0 && cars[0].total > 0.6) lines.push('Notre pilote ne s’est pas encore arrêté aux stands. C’est obligatoire, ne l’oublions pas !');
    lines.push('Quelle ambiance dans les tribunes !', 'Suivez les images en direct sur les écrans géants !');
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
