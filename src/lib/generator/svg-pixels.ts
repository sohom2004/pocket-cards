import { AsyncLocalStorage } from "node:async_hooks";
import { spawn, type ChildProcess } from "node:child_process";
import type { Pixels } from "./pixels";
import { done, newQueue, turn, type Queue } from "./turns";

/**
 * Draws SVG files in a helper process. A drawing of a few hundred bytes can keep the SVG library busy
 * for minutes; it cannot be interrupted inside this process, where it also holds one of the few worker
 * threads that all file reads and image work share. The helper can simply be stopped. It draws one
 * picture at a time, stays for the next ones and ends when nothing has come for a while. Users take
 * turns, so that nobody's slow drawings hold up the others for longer than one of them takes.
 */
const DRAW_MS = 2000;
const START_MS = 5000;
const IDLE_MS = 30_000;
/** More than this in the queue means that something is wrong: refuse at once. And somebody waits for the answer: rather none than a late one. */
const LIMITS = { waiting: 40, perUser: 2, ms: 4000 };

/** It is told which program the server runs: the image library is found next to that when the server was started from another folder. */
const HELPER = `
const paths = [process.cwd()];
try { paths.push(require("path").dirname(require("fs").realpathSync(process.argv[1]))); } catch {}
const sharp = require(require.resolve("sharp", { paths }));
sharp.concurrency(1); sharp.cache(false);
process.on("message", async ({ image, size }) => {
  try {
    const { data, info } = await sharp(Buffer.from(image), { limitInputPixels: 50000000, failOn: "none" })
      .resize(size, size, { fit: "inside" }).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    process.send(info.channels === 4 ? { data, w: info.width, h: info.height } : null);
  } catch { process.send(null); }
});
process.on("disconnect", () => process.kill(process.pid, "SIGKILL")); // a plain exit would wait for the drawing
process.send("ready");`;

/** Whose drawings and pictures these are, and whether one of them got no answer: "not tried" at all, or "stopped" on the way (too slow, or the helper died). */
export interface DrawingRequest { who: string; missed?: "not tried" | "stopped" }
interface Helper { child: ChildProcess; ready: Promise<boolean>; idle?: ReturnType<typeof setTimeout> }
// One for the whole server, also when a bundle holds this module twice.
const g = globalThis as typeof globalThis & { __pcSvg?: Queue & { helper: Helper | null; requests: AsyncLocalStorage<DrawingRequest> } };
const state: NonNullable<typeof g.__pcSvg> = (g.__pcSvg ??= { ...newQueue(), helper: null, requests: new AsyncLocalStorage() });

function stop(): void {
  const h = state.helper;
  state.helper = null;
  clearTimeout(h?.idle);
  h?.child.kill("SIGKILL");
}

/** The helper's next message, or undefined when it ends or stays silent. */
function answer(child: ChildProcess, ms: number): Promise<unknown> {
  return new Promise((resolve) => {
    const done = (v: unknown) => {
      clearTimeout(timer);
      child.off("message", done).off("exit", gone).off("error", gone);
      resolve(v);
    };
    const gone = () => done(undefined);
    const timer = setTimeout(gone, ms);
    child.on("message", done).on("exit", gone).on("error", gone);
  });
}

function start(): Helper {
  // Only what is needed to run: a drawing from outside gets none of the server's secrets.
  const env = Object.fromEntries(["PATH", "HOME", "SystemRoot", "LD_LIBRARY_PATH", "FONTCONFIG_PATH", "FONTCONFIG_FILE"].flatMap((k) => (process.env[k] ? [[k, process.env[k]]] : [])));
  const child = spawn(process.execPath, ["--max-old-space-size=128", "-e", HELPER, process.argv[1] ?? ""], { env: env as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "advanced", windowsHide: true });
  child.on("error", () => {}); // reported by draw() as a missing answer
  // It must not keep a script or a stopping server alive.
  child.unref();
  child.channel?.unref();
  return { child, ready: answer(child, START_MS).then((m) => m === "ready") };
}

async function draw(image: Buffer, size: number, request?: DrawingRequest): Promise<Pixels | null> {
  if (!state.helper || state.helper.child.exitCode !== null || state.helper.child.signalCode || !state.helper.child.connected) state.helper = start();
  const h = state.helper;
  clearTimeout(h.idle);
  if (!(await h.ready)) {
    stop();
    if (request) request.missed = "not tried";
    console.warn("[svg] the helper that draws SVG files did not start");
    return null;
  }
  const reply = answer(h.child, DRAW_MS);
  h.child.send({ image, size }, () => {}); // a helper that is gone shows as a missing answer
  const p = (await reply) as Pixels | null | undefined;
  if (p === undefined) {
    stop();
    if (request) request.missed = "stopped";
    console.warn(`[svg] a drawing of ${image.length} bytes was stopped: no answer from the helper within ${DRAW_MS} ms`);
    return null;
  }
  h.idle = setTimeout(stop, IDLE_MS);
  h.idle.unref();
  return p;
}

/** Runs `job` with every drawing and picture in it counted as one of this user's. The request tells afterwards whether one got no answer. */
export const drawingFor = <T>(request: DrawingRequest, job: () => Promise<T>): Promise<T> => state.requests.run(request, job);
export const currentRequest = (): DrawingRequest | undefined => state.requests.getStore();
export const currentDrawer = (): string | undefined => currentRequest()?.who;

/** The drawing as pixels, fitted into size × size; null when it cannot be drawn in time. */
export async function drawSvg(image: Buffer, size: number): Promise<Pixels | null> {
  const request = state.requests.getStore();
  if (!(await turn(state, request?.who ?? "", LIMITS))) {
    if (request) request.missed = "not tried";
    console.warn("[svg] too many drawings are waiting; one was not looked at");
    return null;
  }
  try {
    return await draw(image, size, request);
  } finally {
    done(state);
  }
}
