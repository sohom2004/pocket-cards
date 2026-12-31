/**
 * Pictures of a website: which file of an <img> to ask for, whether it is a photo, and how it is
 * turned into a raster file (raster.ts makes that one smaller). An SVG from outside is only ever kept as pixels.
 */
import { sanitizeUploadedSvg, sniffImage } from "../server/uploads";
import { deltaE } from "./css-color";
import type { El } from "./dom";
import type { Pixels } from "./pixels";
import { rasterKind, shrinkPicture, UnusablePicture, withRaster } from "./raster";
import { drawSvg } from "./svg-pixels";

export { UnusablePicture };

/** Wide enough for a sharp card, small enough to download in a moment. */
const GOOD_WIDTH = 1200;

/* --------------------------------- Which file --------------------------------- */

/** Site builders put the size into the address, and first send a tiny blurred stand-in: ask for the real thing. */
export function fullRendition(url: string): string {
  const wix = url.match(/^(https?:\/\/static\.wixstatic\.com\/media\/([^/?#]{1,200}))\/v1\/(?:fill|fit|crop)\//);
  if (wix) return `${wix[1]}/v1/fit/w_1400,h_1000,q_80,enc_auto/${wix[2]}`;
  if (/^https?:\/\/images\.squarespace-cdn\.com\//.test(url) && !/[?&]format=/.test(url)) return `${url}${url.includes("?") ? "&" : "?"}format=1500w`;
  return url;
}

/** Characters read of one srcset. Real ones, with twenty long addresses, stay below half of this. */
const MAX_SRCSET = 20_000;

/** The files of a srcset with the width each one states. Commas also stand inside addresses, so an entry is known by the width that ends it. */
export function srcsetFiles(srcset: string): Array<{ url: string; w: number }> {
  const out: Array<{ url: string; w: number }> = [];
  let url = "";
  for (const word of srcset.slice(0, MAX_SRCSET).split(/\s+/)) {
    const width = /^(\d{2,5})w(?:,|$)/.exec(word);
    if (!width) { url = word.length > 2000 ? "" : word.replace(/^,+/, ""); continue; }
    if (url) out.push({ url, w: Number(width[1]) });
    url = word.slice(width[0].length); // "400w,/next.jpg 800w", without a space
  }
  return out;
}

/** Address of the picture an <img> shows on a desktop screen: the smallest file in its srcset that is wide enough. */
export function sourceOf(el: El): string | undefined {
  const real = (v: string | undefined) => (v && !/^data:/i.test(v) ? v : undefined);
  const a = el.attrs;
  const sets = [a.srcset, a["data-srcset"], a["data-lazy-srcset"]].filter((s): s is string => !!s && !/^\s{0,99}data:/i.test(s));
  const files = sets.flatMap(srcsetFiles).sort((x, y) => x.w - y.w);
  const chosen = files.find((f) => f.w >= GOOD_WIDTH) ?? files.at(-1);
  return chosen?.url ?? real(a["data-src"]) ?? real(a["data-lazy-src"]) ?? real(a["data-original"]) ?? real(a["data-image"]) ?? a.src;
}

/* ------------------------------------ Photo ------------------------------------ */

/**
 * Does the picture show things, rather than a blend of colours? Things have edges that stand upright;
 * drawn waves and horizons run across. Measured on 34 hero photos and backdrops: photos 0.085 and up, blends below 0.06.
 * Only for pictures without see-through parts; `busyness` judges the others.
 */
export function showsThings(p: Pixels): boolean {
  const steps: number[] = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const i = (y * p.w + x) * 4;
    if (p.data[i + 3] < 230) return false;
    if (!x) continue;
    const at = (k: number) => ({ r: p.data[k], g: p.data[k + 1], b: p.data[k + 2], a: 1 });
    steps.push(deltaE(at(i), at(i - 4)));
  }
  steps.sort((a, b) => a - b);
  return (steps[Math.floor(steps.length * 0.98)] ?? 0) > 0.072;
}

/** A photograph, not a drawing or a screenshot: those have large parts in exactly one colour (0.26 of the picture and up; photos at most 0.18). */
export function isPhoto(p: Pixels): boolean {
  const same = new Map<number, number>();
  for (let i = 0; i < p.data.length; i += 4) {
    const c = (p.data[i] << 16) | (p.data[i + 1] << 8) | p.data[i + 2];
    same.set(c, (same.get(c) ?? 0) + 1);
  }
  return Math.max(0, ...same.values()) / (p.w * p.h) < 0.22 && showsThings(p);
}

/* ---------------------------------- Files kept ---------------------------------- */

/** The picture as a PNG, JPEG or WebP; null when it is no picture at all. */
export async function asRaster(data: Buffer): Promise<Buffer | null> {
  const kind = rasterKind(data);
  if (kind === "avif") return shrinkPicture(data, "photo");
  if (kind) return data;
  if (sniffImage(data)?.ext !== "svg") return null;
  try {
    const p = await drawSvg(Buffer.from(sanitizeUploadedSvg(data.toString("utf8"))), GOOD_WIDTH);
    if (!p) throw new Error("not drawn");
    const sharp = (await import("sharp")).default;
    return await sharp(p.data, { raw: { width: p.w, height: p.h, channels: 4 } }).png().timeout({ seconds: 4 }).toBuffer();
  } catch (e) {
    throw new UnusablePicture(`picture not readable (${(e as Error).message.slice(0, 60)})`);
  }
}

/** The photo as it is stored. Null: too small to be printed on a card. */
export async function asPhoto(data: Buffer): Promise<Buffer | null> {
  const large = await withRaster(data, async (p) => p.width >= 500 && p.height >= 280);
  return large ? shrinkPicture(data, "photo") : null;
}
