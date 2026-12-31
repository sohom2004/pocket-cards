/**
 * Reads the scripts of an app page in a thread of its own. The reader counts what it does and stops by itself; this
 * is for the script that finds a way around the counting: the thread has little memory and is stopped after a while,
 * and the server goes on. One script at a time, users take turns (turns.ts).
 */
import { Worker } from "node:worker_threads";
import { APP_MS, type ReadScript } from "./app-shell";
import type { Answer, Job } from "./app-script";
import type { Budget } from "./budget";
import { currentDrawer } from "./svg-pixels";
import { done, newQueue, turn, type Queue } from "./turns";

/** The largest scripts accepted (2.5 MB) take under half of it. */
const MEMORY = { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16 };
/** Real time, with starting the thread; its own limit is APP_MS of work. */
const STOP_MS = 3000;
const LIMITS = { waiting: 40, perUser: 4, ms: 6000 };

const g = globalThis as typeof globalThis & { __pcAppScripts?: Queue };
const queue = (g.__pcAppScripts ??= newQueue());

function inThread(job: Job): Promise<Answer> {
  return new Promise<Answer>((resolve, reject) => {
    const worker = new Worker(new URL("./app-script.ts", import.meta.url), { resourceLimits: MEMORY });
    const end = (settle: () => void) => { clearTimeout(timer); settle(); void worker.terminate(); };
    const timer = setTimeout(() => end(() => reject(new Error(`stopped after ${STOP_MS} ms`))), STOP_MS);
    worker.once("message", (a: Answer) => end(() => resolve(a)));
    worker.once("error", (e) => end(() => reject(e)));
    worker.once("exit", () => end(() => reject(new Error("the thread ended without an answer"))));
    worker.postMessage(job);
  });
}

/** For one page: its scripts together get APP_MS, which is taken from the time the page itself may be read for. */
export function readApart(page: Budget): ReadScript {
  let left = APP_MS;
  return async (js, part) => {
    if (!(await turn(queue, currentDrawer() ?? "", LIMITS))) throw new Error("too many scripts are waiting to be read");
    try {
      const { html, ms } = await inThread({ js, part, ms: left });
      left -= ms;
      page.usedMs += ms;
      return html;
    } finally {
      done(queue);
    }
  };
}
