import { isDeepStrictEqual } from "node:util";
import { measureLogo } from "../generator/logo";
import { currentDrawer, drawingFor, type DrawingRequest } from "../generator/svg-pixels";
import type { CardSpec, LogoMark } from "../types";
import { mutate, type UploadRecord } from "./db";
import { getUploadMeta, readUpload } from "./uploads";

/**
 * What was measured is kept with the upload; null means that it cannot be measured. `logoTrimmed` is the same picture
 * without the white around it, which a generated card may use instead (null: no such white). `logoStopped` is when
 * measuring was cut short: that can be the picture's fault or that of a busy machine, so it gets a second chance.
 */
type Measured = UploadRecord & { logoMark?: LogoMark | null; logoTrimmed?: LogoMark | null; logoStopped?: number };
const SECOND_CHANCE_MS = 60_000;
/** An upload or a save goes on without the measurements after this; they are still kept when they arrive. */
const ANSWER_MS = 5000;

const g = globalThis as typeof globalThis & { __pcMeasuring?: Map<string, Promise<LogoMark | null>> };
const measuring = (g.__pcMeasuring ??= new Map());

async function measure(url: string, record: Measured, who: string): Promise<LogoMark | null> {
  // A file that could not be fetched just now says nothing about the picture.
  const file = await readUpload(record.id);
  if (!file) {
    console.warn(`[uploads] ${url} could not be read, so it is measured another time`);
    return null;
  }
  const request: DrawingRequest = { who };
  const facts = await drawingFor(request, () => measureLogo(url, file.data));
  const mark = facts?.mark ?? null;
  if (!mark) console.warn(`[uploads] ${url} could not be measured${request.missed ? ` (${request.missed})` : ""}; as a logo it is drawn in a plain box`);
  if (!mark && request.missed === "not tried") return null;
  const again = !mark && request.missed === "stopped" && !record.logoStopped;
  await mutate((db) => {
    const kept = db.uploads.find((u) => u.id === record.id) as Measured | undefined;
    if (!kept) return;
    if (again) kept.logoStopped = Date.now();
    else {
      kept.logoMark = mark;
      kept.logoTrimmed = facts?.trimmed ?? null;
    }
  });
  return mark;
}

/**
 * The measurements of an uploaded picture. Each picture is measured once: right after its upload, or here
 * when it is older. `who` is the user it is done for, by default the one who uploaded it.
 */
export async function logoMarkOf(url: string, who?: string): Promise<LogoMark | null> {
  const record = await recordOf(url);
  if (!record) return null;
  if (record.logoMark !== undefined) return record.logoMark;
  if (record.logoStopped && Date.now() - record.logoStopped < SECOND_CHANCE_MS) return null;
  return measureOnce(url, record, who);
}

async function recordOf(url: string): Promise<Measured | null> {
  const id = url.match(/^\/api\/files\/([A-Za-z0-9_-]+)$/)?.[1];
  return id ? ((await getUploadMeta(id)) as Measured | null) : null;
}

/** Everybody who asks while it is being measured shares one job, and nobody waits for it longer than ANSWER_MS. */
function measureOnce(url: string, record: Measured, who?: string): Promise<LogoMark | null> {
  let job = measuring.get(record.id);
  if (!job) {
    job = measure(url, record, who ?? currentDrawer() ?? record.ownerId).finally(() => measuring.delete(record.id));
    measuring.set(record.id, job);
    job.catch((e: unknown) => console.warn(`[uploads] measurements of ${url} could not be kept:`, e)); // maybe nobody waits for it any more
  }
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((resolve) => { timer = setTimeout(resolve, ANSWER_MS, null); });
  return Promise.race([job, late]).finally(() => clearTimeout(timer));
}

/**
 * The spec with the measurements of the logo it shows. They are always this server's own: a client could send any
 * numbers. Of its measurements only two choices of the generator count: the colour of a logo drawn in one colour,
 * and whether the white around the logo is left out. A logo that cannot be measured is kept without.
 */
export async function withLogoMark(spec: CardSpec, who?: string): Promise<CardSpec> {
  const { logoMark: sent, ...content } = spec.content;
  if (!content.logoUrl) return sent ? { ...spec, content } : spec;
  const mark = await logoMarkOf(content.logoUrl, who);
  if (!mark) return sent ? { ...spec, content } : spec;
  const { flat, ...claimed } = sent?.url === mark.url ? sent : mark;
  const trimmed = isDeepStrictEqual(claimed, mark) ? null : await trimmedOf(mark.url, who);
  const own = trimmed && isDeepStrictEqual(claimed, trimmed) ? trimmed : mark;
  const logoMark: LogoMark = flat ? { ...own, flat } : own;
  return isDeepStrictEqual(sent, logoMark) ? spec : { ...spec, content: { ...content, logoMark } };
}

/** The measurements without the white around the logo. A picture measured before those were kept is measured again. */
async function trimmedOf(url: string, who?: string): Promise<LogoMark | null> {
  const record = await recordOf(url);
  if (!record || record.logoTrimmed !== undefined) return record?.logoTrimmed ?? null;
  await measureOnce(url, record, who);
  return (await recordOf(url))?.logoTrimmed ?? null;
}
