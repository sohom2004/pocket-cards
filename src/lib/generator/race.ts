/**
 * Runs one generation on a list of models and returns the first usable answer. The next model
 * starts when one fails, or when the newest has worked for `switchAfterMs` without an answer. The
 * slow one keeps going beside it, unless the queue is full: then it gives its slot to the next, and
 * gets another go with more time once no other model is left. Whoever loses is cancelled. Models that
 * failed or were slow go to the back of the list for a few minutes, so the next person doesn't wait
 * for them again.
 */
import { LlmError } from "./llm";

/** What an attempt tells the client about its place in the race, and hears back. */
export interface RaceSeat {
  signal: AbortSignal;
  /** Another model is still untried, so a refusal is better answered by switching than by waiting. */
  canSwitch: () => boolean;
  /** Another request of this generation is already working. */
  spare: () => boolean;
  /** A spare request found no free slot. */
  onBlocked: () => void;
  /** A request got a slot and goes out now. Throws when the model turned out bad during the wait. */
  onSend: () => void;
  /** Its slot is about to be given back. */
  onDone: () => void;
}

interface Attempt {
  model: string;
  abort: AbortController;
  /** Has sent a request; before that it waits in the queue. */
  started: boolean;
  /** When the request now holding a slot went out. Queueing is not the model's fault, so only this time counts. */
  since: number | null;
  /** Time its earlier requests took. */
  workedMs: number;
  slow: boolean;
  /** How much working time it has before it counts as slow. */
  patience: number;
  /** The working time at which the next model starts, null when that has happened. */
  switchAt: number | null;
  timer?: ReturnType<typeof setTimeout>;
}

class SkippedError extends LlmError {}

const FORGET_MS = 5 * 60_000;
/** Model, or job and model → when its bad mark ends. Holds only configured models, so it can't grow. */
const g = globalThis as typeof globalThis & { __pcLlmUnwell?: Map<string, number> };
const unwell = (g.__pcLlmUnwell ??= new Map());

/** What is asked for: a few ideas, or whole cards, which take a model several times as long. */
export type Job = "ideas" | "cards";
/** A model that is gone or refuses the key does so for every job; slow or useless for one job, it may be good at the other. */
const goneForAll = (e: unknown) => e instanceof LlmError && ([401, 403, 404, 410].includes(e.status ?? 0) || (e.status ?? 0) >= 500);
const markOf = (job: Job, m: string) => `${job}|${m}`;
const until = (key: string) => unwell.get(key) ?? 0;

/** Refusals of this request or this key (too many, unpaid, a picture it can't read) say nothing about the model for others. */
const NOT_THE_MODEL = new Set([400, 402, 413, 422, 429]);
const isModelsFault = (e: unknown) => !(e instanceof SkippedError) && !(e instanceof LlmError && NOT_THE_MODEL.has(e.status ?? 0));

export function raceModels<T>(models: string[], run: (model: string, seat: RaceSeat) => Promise<T>, opts: { signal: AbortSignal; limitMs: number; switchAfterMs: number; job: Job }): Promise<T> {
  /** `limitMs`: when `signal` ends it all, counted from now. */
  const { signal, limitMs, switchAfterMs, job } = opts;
  const endsAt = performance.now() + limitMs;
  const isBad = (m: string) => Math.max(until(m), until(markOf(job, m))) > Date.now();
  const markBad = (key: string) => void unwell.set(key, Date.now() + FORGET_MS);
  const healthyFirst = (list: string[]) => [...list.filter((m) => !isBad(m)), ...list.filter(isBad)];
  let untried = models;
  /** Models ended only to free a slot, and how often that happened to each. */
  let gaveWay: string[] = [];
  const timesGaveWay = new Map<string, number>();
  /** Twice the time on every new go, so a model that needs long gets there and one that hangs still ends. */
  const patienceOf = (m: string) => switchAfterMs * 2 ** (timesGaveWay.get(m) ?? 0);
  const open = new Set<Attempt>();

  return new Promise<T>((resolve, reject) => {
    const close = (a: Attempt, outcome: string) => {
      clearTimeout(a.timer);
      open.delete(a);
      const ms = Math.round(a.workedMs + (a.since === null ? 0 : performance.now() - a.since));
      // No prompt, answer or key here: hosts keep these lines.
      console.info(`[ai] model=${a.model} ms=${ms} outcome=${outcome}`);
    };
    const cancel = (a: Attempt, outcome: string) => {
      close(a, outcome);
      a.abort.abort();
    };
    const closeAll = (outcome: string) => {
      signal.removeEventListener("abort", stop);
      for (const a of [...open]) cancel(a, outcome);
    };
    /** Frees a slot for the next model by ending the slow one that has had the longest. */
    const makeRoom = () => {
      const oldest = [...open].find((a) => a.slow && a.since !== null);
      if (!oldest) return;
      gaveWay.push(oldest.model);
      timesGaveWay.set(oldest.model, (timesGaveWay.get(oldest.model) ?? 0) + 1);
      cancel(oldest, "slow, gave its slot to the next model");
    };
    const nextIsQueued = () => [...open].some((a) => !a.started);
    const stop = () => {
      const late = (signal.reason as Error)?.name === "TimeoutError";
      closeAll(late ? "out of time" : "cancelled, the caller left");
      reject(new LlmError(late ? "no model answered in time" : "the caller left"));
    };

    const startNext = () => {
      if (!untried.length) [untried, gaveWay] = [gaveWay, []];
      const [model, ...rest] = healthyFirst(untried);
      if (model === undefined) return;
      untried = rest;
      const wasBad = isBad(model);
      const patience = patienceOf(model);
      const a: Attempt = { model, abort: new AbortController(), started: false, since: null, workedMs: 0, slow: false, patience, switchAt: patience };
      open.add(a);
      const seat: RaceSeat = {
        signal: a.abort.signal,
        canSwitch: () => untried.length + gaveWay.length > 0,
        spare: () => [...open].some((o) => o !== a && o.since !== null),
        onBlocked: makeRoom,
        onSend: () => {
          if (!open.has(a)) return; // cancelled in the same moment
          // Others found out while this one queued. It goes to the back, as it would have at the start.
          if (!a.started && !wasBad && isBad(model) && untried.some((m) => !isBad(m))) {
            untried = [...untried, model];
            throw new SkippedError("not sent, slow or failing for others");
          }
          a.started = true;
          a.since = performance.now();
          waitForSwitch();
        },
        onDone: () => {
          clearTimeout(a.timer);
          if (a.since !== null) a.workedMs += performance.now() - a.since;
          a.since = null;
        },
      };
      const waitForSwitch = () => {
        if (a.switchAt !== null) a.timer = setTimeout(turnSlow, a.switchAt - a.workedMs - (performance.now() - a.since!));
      };
      const turnSlow = () => {
        const already = a.slow;
        a.slow = true;
        a.switchAt = null;
        markBad(markOf(job, model)); // at once, so people arriving now start elsewhere; an answer clears it
        if (nextIsQueued()) makeRoom();
        else if (!already && !wasBad && !untried.length && gaveWay.length) {
          // Only models that were slow themselves are left: this one is as likely to answer as they are, unless others
          // found it slow too. What it gets on top leaves the next one the time for its new go.
          const toSpare = endsAt - performance.now() - patienceOf(healthyFirst(gaveWay)[0]);
          a.switchAt = a.patience + Math.max(0, Math.min(2 * a.patience, toSpare));
          waitForSwitch();
        }
        else startNext();
      };
      run(model, seat).then(
        (value) => {
          if (!open.has(a)) return;
          close(a, "ok");
          unwell.delete(model);
          unwell.delete(markOf(job, model));
          closeAll("lost, another model answered first");
          resolve(value);
        },
        (e: unknown) => {
          if (!open.has(a)) return;
          // Other errors may quote the prompt or the answer, so only their kind is logged.
          close(a, e instanceof LlmError ? e.message : `unexpected ${(e as Error)?.name}`);
          if (isModelsFault(e)) markBad(goneForAll(e) ? model : markOf(job, model));
          if (nextIsQueued()) return;
          if (untried.length + gaveWay.length) startNext();
          else if (!open.size) {
            signal.removeEventListener("abort", stop);
            reject(e);
          }
        },
      );
    };

    if (signal.aborted) return stop();
    signal.addEventListener("abort", stop, { once: true });
    startNext();
  });
}
