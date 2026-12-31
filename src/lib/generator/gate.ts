/**
 * Queue for AI requests. Free and cheap tiers rate-limit bursts, so requests from all users share
 * a fixed number of slots. A generation may have several models working at once; its additional
 * ("spare") requests wait behind everybody's only request and always leave one slot free, so one
 * person with slow models can't hold up the others. When a spare finds no room its generation is
 * told, and can end a slow request of its own (see race.ts). A slot is held for one HTTP request and
 * nobody waits for a second slot while holding one, so the queue can't deadlock.
 */
interface Waiter {
  limit: number;
  /** Asked again each time a slot frees: a spare request stops being one when its siblings fail. */
  spare: () => boolean;
  go: () => void;
  /** Called for a spare request each time it is left waiting. */
  blocked: () => void;
}

const g = globalThis as typeof globalThis & { __pcLlmGate?: { active: number; waiting: Waiter[] } };
const gate = (g.__pcLlmGate ??= { active: 0, waiting: [] });

const hasRoom = (w: Waiter) => gate.active < (w.spare() ? w.limit - 1 : w.limit);

/** Lets waiting requests in while there is room. */
function admitWaiting(): void {
  for (;;) {
    const next = gate.waiting.find((w) => !w.spare()) ?? gate.waiting[0];
    if (!next) return;
    if (!hasRoom(next)) break;
    gate.waiting = gate.waiting.filter((w) => w !== next);
    gate.active++;
    next.go();
  }
  for (const w of gate.waiting) if (w.spare()) w.blocked();
}

/** Waits for a slot and returns the function that gives it back. Leaves the queue when `signal` aborts. */
export async function acquire(signal: AbortSignal, limit: number, { spare, blocked }: Pick<Waiter, "spare" | "blocked">): Promise<() => void> {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const waiter: Waiter = { limit, spare, blocked, go: () => { signal.removeEventListener("abort", stop); resolve(); } };
    const stop = () => { gate.waiting = gate.waiting.filter((w) => w !== waiter); reject(signal.reason); };
    signal.addEventListener("abort", stop, { once: true });
    gate.waiting.push(waiter);
    admitWaiting();
  });
  let released = false;
  return () => {
    if (released) return;
    released = true;
    gate.active--;
    admitWaiting();
  };
}
