/** Suivi d'une voiture dans la course, à partir de son avancement de 0 à 1 dans le tour. */
export interface Progress {
  last: number;
  /** Tours parcourus. Négatif tant que la ligne de départ n'est pas franchie. */
  total: number;
  /** Tours validés. Ne redescend jamais. */
  laps: number;
  lapStartMs: number;
  bestLapMs: number | null;
  finishMs: number | null;
  /** Vrai après un raccourci, tant que la voiture n'est pas revenue là où elle a quitté le parcours. */
  offCourse: boolean;
}

/** Au-delà, la voiture a coupé le circuit : elle doit revenir là où elle l'a quitté. */
const MAX_JUMP = 0.08;

export function startProgress(progress: number): Progress {
  return { last: progress, total: progress > 0.5 ? progress - 1 : progress, laps: 0, lapStartMs: 0, bestLapMs: null, finishMs: null, offCourse: false };
}

export function advance(p: Progress, progress: number, nowMs: number, laps: number): Progress {
  if (p.finishMs !== null) return p;
  let delta = progress - p.last;
  if (delta < -0.5) delta += 1;
  if (delta > 0.5) delta -= 1;
  if (Math.abs(delta) > MAX_JUMP) return { ...p, offCourse: true };

  const next = { ...p, last: progress, total: p.total + delta, offCourse: false };
  // Un tour ne compte qu'une fois, même si la voiture recule sur la ligne.
  if (next.total >= p.laps + 1) {
    next.laps = p.laps + 1;
    const lapMs = nowMs - p.lapStartMs;
    next.lapStartMs = nowMs;
    next.bestLapMs = p.bestLapMs === null ? lapMs : Math.min(p.bestLapMs, lapMs);
    if (next.laps >= laps) next.finishMs = nowMs;
  }
  return next;
}

/** Indices des voitures, de la première à la dernière. */
export function ranking(all: Progress[]): number[] {
  return all
    .map((_, i) => i)
    .sort((a, b) => {
      const fa = all[a].finishMs ?? Infinity;
      const fb = all[b].finishMs ?? Infinity;
      return fa === fb ? all[b].total - all[a].total : fa - fb;
    });
}

export function formatTime(ms: number): string {
  const total = Math.floor(ms / 10);
  const minutes = Math.floor(total / 6000);
  const seconds = Math.floor(total / 100) % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(total % 100).padStart(2, '0')}`;
}

/** Message affiché quand une voiture vient de boucler un tour. null si rien n'est à dire. */
export function lapMessage(before: Progress, after: Progress, laps: number): string | null {
  if (after.laps === before.laps || after.finishMs !== null) return null;
  const best = before.bestLapMs !== null && after.bestLapMs! < before.bestLapMs;
  const lines = [`Tour ${after.laps} bouclé en ${formatTime(after.lapStartMs - before.lapStartMs)}`];
  if (best) lines.push('Votre meilleur tour !');
  if (after.laps === laps - 1) lines.push('Dernier tour');
  return lines.join('\n');
}
