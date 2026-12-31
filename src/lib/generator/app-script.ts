/** The thread that app-worker.ts starts: reads one script of a website as text and answers with the page it draws. */
import { parentPort } from "node:worker_threads";
import { APP_WORK, readScript } from "./app-shell";
import { Budget } from "./budget";

export interface Job { js: string; part: boolean; ms: number }
export interface Answer { html: string; ms: number }

parentPort?.once("message", ({ js, part, ms }: Job) => {
  const budget = new Budget(APP_WORK, ms);
  const html = readScript(js, part, budget);
  parentPort!.postMessage({ html, ms: budget.usedMs } satisfies Answer);
});
