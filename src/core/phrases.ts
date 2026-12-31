/**
 * Tout ce que le commentateur peut dire. Chaque phrase est enregistrée à l'avance (public/voix) :
 * une phrase contient donc un nom de pilote, ou une place, mais pas les deux. Les phrases se suivent dans une même annonce.
 * Après un changement ici, relancer outils/voix.mjs pour enregistrer ce qui manque.
 */
/** Les adversaires de l'ordinateur, du plus rapide au plus lent. */
export const RIVALS = ['Nova', 'Blitz', 'Ombre', 'Turbo', 'Kaze', 'Baron', 'Foudre', 'Comète', 'Diesel', 'Pixel', 'Sergent'] as const;
export const ME = 'notre pilote';
const ORDINALS = ['première', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième', 'neuvième', 'dixième', 'onzième', 'douzième'];
const place = (n: number) => `${ORDINALS[n - 1] ?? `${n}e`} place`;
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `who` : un pilote, le joueur compris. `rival` : un adversaire. `n` : une place. */
export const SAY = {
  welcome: (circuit: string) => `Bienvenue sur le circuit ${circuit} !`,
  grid: (cars: number, laps: number) => `${cars} voitures sur la grille, ${laps} tours à parcourir.`,
  warm: (circuit: string) => `Les moteurs chauffent sur le circuit ${circuit}.`,
  only: (cars: number, laps: number) => `${laps} tours, ${cars} voitures, un seul vainqueur !`,
  ahead: (who: string) => `${capital(who)} est en tête !`,
  leads: (who: string) => `${capital(who)} mène la course !`,
  lapLed: (who: string) => `${capital(who)} boucle ce tour en tête.`,
  left: (laps: number) => `Encore ${laps} tours !`,
  lap: (lap: number, laps: number) => `Tour ${lap} sur ${laps} !`,
  leading: (who: string) => `C’est ${who} qui mène !`,
  wins: (rival: string) => `${rival} passe la ligne et gagne la course !`,
  crosses: (n: number) => `Notre pilote passe la ligne à la ${place(n)}.`,
  stops: (who: string) => `${capital(who)} s’arrête aux stands !`,
  tires: (who: string) => `Arrêt aux stands pour ${who}, quatre pneus neufs !`,
  passes: (rival: string) => `Notre pilote double ${rival} !`,
  move: (rival: string) => `Quel dépassement sur ${rival} !`,
  through: (rival: string) => `Et ça passe devant ${rival} !`,
  jump: (places: number) => `Notre pilote gagne ${places} places d’un coup !`,
  at: (n: number) => `Le voilà à la ${place(n)} !`,
  place: (n: number) => `${capital(place(n))} !`,
  lost: (rival: string) => `${rival} passe devant notre pilote !`,
  back: (n: number) => `Il recule à la ${place(n)}.`,
  ouch: (rival: string) => `Aïe, ${rival} prend l’avantage !`,
  first: (who: string) => `${capital(who)} prend la première place !`,
  pair: (up: string, down: string) => `${up} double ${down} !`,
  nice: (rival: string) => `Derrière, belle manœuvre de ${rival} !`,
  fooled: (rival: string) => `${rival} se fait surprendre !`,
  close: (rival: string) => `Notre pilote est dans les roues de ${rival}, ça va passer !`,
  reach: (rival: string) => `Regardez cet écart, ${rival} est à portée !`,
  chased: (rival: string) => `Attention, ${rival} revient très fort derrière notre pilote !`,
  pressed: (rival: string) => `${rival} met la pression sur notre pilote !`,
  duel: (rival: string) => `Belle bagarre juste derrière ${rival} !`,
  still: (n: number) => `Notre pilote est à la ${place(n)}, la course est encore longue.`,
  pace: (rival: string) => `En tête, ${rival} garde un bon rythme.`,
  podium: (n: number) => `Notre pilote termine à la ${place(n)}, c’est un podium !`,
  ends: (n: number) => `Notre pilote termine à la ${place(n)}.`,
} as const;

export const FIXED = {
  start: ['C’est parti !', 'Et c’est le départ !', 'Les feux sont éteints, c’est parti !'],
  last: ['Dernier tour !', 'La cloche sonne, c’est le dernier tour !'],
  crew: 'Les mécaniciens se jettent sur les roues.',
  out: ['C’est reparti, quel arrêt rapide !', 'Pneus neufs, notre pilote peut attaquer !'],
  lead: 'Notre pilote prend la tête de la course !',
  did: 'Il l’a fait !',
  front: 'Le voilà en tête !',
  react: 'Notre pilote doit réagir.',
  change: 'Changement en tête !',
  mine: ['Notre pilote mène la course, avec un rythme impressionnant.', 'Personne ne semble pouvoir arrêter notre pilote.'],
  pit: ['Notre pilote ne s’est pas encore arrêté aux stands.', 'C’est obligatoire, ne l’oublions pas !'],
  mood: ['Quelle ambiance dans les tribunes !', 'Suivez les images en direct sur les écrans géants !'],
  victory: ['Victoire de notre pilote !', 'Quelle course magnifique !', 'C’est gagné !', 'Notre pilote passe la ligne en tête !', 'Le drapeau à damier, et c’est la victoire !', 'Bravo !'],
  flag: 'Drapeau à damier !',
  again: ['On attend la revanche !', 'Il fera mieux la prochaine fois !'],
  penalty: 'Et une pénalité, faute d’arrêt aux stands.',
} as const;

/** Les phrases d'une annonce, une par une. */
export const sentences = (text: string): string[] => text.split(/(?<=[!.])\s+(?=[\p{Lu}\d])/u);

/** Toutes les phrases à enregistrer pour ces pilotes et ces circuits. */
export function everySentence(rivals: readonly string[], circuits: readonly string[], cars: number, laps: number): string[] {
  const all = new Set<string>(Object.values(FIXED).flat());
  const each = <T>(list: readonly T[], ...says: ((item: T) => string)[]) => list.forEach((item) => says.forEach((say) => all.add(say(item))));
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const s = SAY;
  each(circuits, s.welcome, s.warm);
  all.add(s.grid(cars, laps)).add(s.only(cars, laps));
  each([ME, ...rivals], s.ahead, s.leads, s.lapLed, s.leading, s.stops, s.tires, s.first);
  each(rivals, s.wins, s.passes, s.move, s.through, s.lost, s.ouch, s.nice, s.fooled, s.close, s.reach, s.chased, s.pressed, s.pace, s.duel);
  each(range(2, laps - 1), s.left, (lap) => s.lap(lap, laps));
  each(range(2, cars), s.crosses, s.at, s.place, s.back, s.still);
  each(range(2, cars - 1), s.jump);
  each(range(2, 3), s.podium);
  each(range(4, cars), s.ends);
  for (const a of rivals) for (const b of rivals) if (a !== b) all.add(s.pair(a, b));
  return [...all];
}
