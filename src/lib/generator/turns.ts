/**
 * Work that is done one piece at a time for the whole server (drawing an SVG, opening a picture). Users take
 * turns, so that one with twenty slow pieces does not hold up the others for longer than one of them takes.
 * Who waits too long, or behind too many, is told no instead of being kept waiting. When all places are taken,
 * the one with the most of them gives one up, so a few busy accounts cannot shut out everybody else.
 */
interface Waiting { who: string; go: (yes: boolean) => void }
/** Kept by its owner on `globalThis`: a bundle may hold a module twice, the queue must be one. */
export interface Queue { busy: boolean; waiting: Waiting[]; turn: number; turns: Map<string, number> }
export interface Limits { waiting: number; perUser: number; ms: number }

export const newQueue = (): Queue => ({ busy: false, waiting: [], turn: 0, turns: new Map() });

/** Starts the next piece: the one of the user whose last turn is the longest ago. */
function next(q: Queue): void {
  if (q.busy || !q.waiting.length) return;
  const last = (w: Waiting) => q.turns.get(w.who) ?? 0;
  const first = q.waiting.reduce((a, b) => (last(b) < last(a) ? b : a));
  q.waiting.splice(q.waiting.indexOf(first), 1);
  q.busy = true;
  q.turn++;
  q.turns.set(first.who, q.turn);
  if (q.turns.size > 1000) q.turns.delete(q.turns.keys().next().value!);
  first.go(true);
}

/** Makes a place in a full queue: the newest piece of the user with the most waiting goes, if that is fairer than sending `mine` + 1 away. */
function makePlace(q: Queue, mine: number): boolean {
  const count = new Map<string, number>();
  for (const w of q.waiting) count.set(w.who, (count.get(w.who) ?? 0) + 1);
  const [who, most] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a));
  if (most < mine + 2) return false;
  const [gone] = q.waiting.splice(q.waiting.findLastIndex((w) => w.who === who), 1);
  gone.go(false);
  return true;
}

/** Resolves to true when it is this piece's turn, to false when that takes too long or too many wait already. After true, call `done`. */
export function turn(q: Queue, who: string, limits: Limits): Promise<boolean> {
  const mine = q.waiting.filter((w) => w.who === who).length;
  if (mine >= limits.perUser || (q.waiting.length >= limits.waiting && !makePlace(q, mine))) return Promise.resolve(false);
  return new Promise((resolve) => {
    const me: Waiting = { who, go: (yes) => { clearTimeout(timer); resolve(yes); } };
    const timer = setTimeout(() => {
      q.waiting.splice(q.waiting.indexOf(me), 1);
      me.go(false);
    }, limits.ms);
    q.waiting.push(me);
    next(q);
  });
}

export function done(q: Queue): void {
  q.busy = false;
  next(q);
}
