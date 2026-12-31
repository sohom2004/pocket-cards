/**
 * Measures the stored picture behind a logo, whether it came from a website or was uploaded: how
 * much of it is empty margin, its proportions, its tone, whether the mark has one colour (then it
 * may be repainted to stay readable), and which part is the symbol and which the lettering. Null
 * when the picture cannot be read.
 */
import { readUpload } from "../server/uploads";
import type { LogoMark } from "../types";
import { distance, hexToHsl } from "./color";
import { deltaE, hexOf, type Rgba } from "./css-color";
import { dominant, logoLook, readPixels, type LogoLook, type Pixels } from "./pixels";
import { rasterKind, withRaster } from "./raster";

export interface LogoFacts {
  mark: LogoMark;
  /** The same without the white around it, for a logo in its own white box: on a white card that margin is empty space. */
  trimmed?: LogoMark;
  /** A coloured tile with a light mark on it: on a card of its own colour the mark still reads. */
  tile: boolean;
  look: LogoLook;
  /** Several colours in similar amounts: none of them is "the" brand colour. */
  many: boolean;
  /** A coloured logo with parts in black, which need a pale ground. */
  darkPart: boolean;
  /** Its outline alone is still the logo, so it may be drawn in one colour. A filled tile is not. */
  outline: boolean;
}

/** Where the renderer cuts a large symbol (GiantMark), as shares of its width and height: one-colour marks, coloured marks. */
const CUT = { mono: [0.74, 0.79], colour: [0.86, 0.84] } as const;

const at = (p: Pixels, x: number, y: number): Rgba => {
  const [r, g, b, a] = p.data.subarray((y * p.w + x) * 4);
  return { r, g, b, a: a / 255 };
};

/** Is there a good stretch of ink on both cutting lines? If not the cut would leave a gap beside the edge. */
function cutsWell(inked: Inked, b: Bounds, [across, down]: readonly [number, number]): boolean {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, x = Math.round(b.x0 + w * across), y = Math.round(b.y0 + h * down);
  let right = 0, foot = 0;
  for (let j = b.y0; j <= y; j++) if (inked(x, j)) right++;
  for (let i = b.x0; i <= x; i++) if (inked(i, y)) foot++;
  return right > h * 0.18 && foot > w * 0.18;
}

/** A soft grey shadow drawn into the picture: see-through grey wider than the edge of a shape. */
function hasShadow(p: Pixels): boolean {
  const veil = (x: number, y: number) => { const i = (y * p.w + x) * 4, [r, g, b, a] = p.data.subarray(i, i + 4); return a > 10 && a < 140 && Math.max(r, g, b) - Math.min(r, g, b) < 34; };
  let inside = 0, all = 0;
  for (let y = 2; y < p.h - 2; y++) for (let x = 2; x < p.w - 2; x++) {
    if (p.data[(y * p.w + x) * 4 + 3] > 10) all++;
    if (veil(x, y) && veil(x - 2, y) && veil(x + 2, y) && veil(x, y - 2) && veil(x, y + 2)) inside++;
  }
  return inside > all * 0.006;
}

/** Inclusive pixel bounds. */
interface Bounds { x0: number; y0: number; x1: number; y1: number }
type Inked = (x: number, y: number) => boolean;

const share = (b: Bounds, p: { w: number; h: number }): [number, number, number, number] => [b.x0 / p.w, b.y0 / p.h, (b.x1 - b.x0 + 1) / p.w, (b.y1 - b.y0 + 1) / p.h];

function inkBox(inked: Inked, within: Bounds): Bounds | null {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = within.y0; y <= within.y1; y++) for (let x = within.x0; x <= within.x1; x++) if (inked(x, y)) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** Runs of empty columns (or rows) inside the bounds, as [start, length]. */
function gaps(inked: Inked, b: Bounds, across: "x" | "y"): Array<[number, number]> {
  const [from, to, lo, hi] = across === "x" ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
  const out: Array<[number, number]> = [];
  let run = 0;
  for (let i = from; i <= to; i++) {
    let empty = true;
    for (let j = lo; j <= hi && empty; j++) empty = across === "x" ? !inked(i, j) : !inked(j, i);
    if (empty) run++;
    else { if (run) out.push([i - run, run]); run = 0; }
  }
  return out;
}

/** Tells a symbol from the lettering beside or under it. Unsure means neither. */
function lockup(inked: Inked, b: Bounds): { emblem?: Bounds; lettering?: number } {
  const size = (r: Bounds) => ({ w: r.x1 - r.x0 + 1, h: r.y1 - r.y0 + 1 });
  const all = size(b);
  const symbolLike = (r: Bounds) => { const { w, h } = size(r); return w / h >= 0.6 && w / h <= 1.7; };
  // Under each other: one clear break, a compact shape above it and a low line of several letters below (one
  // or two pieces are part of the drawing).
  const row = gaps(inked, b, "y").sort((x, y) => y[1] - x[1])[0];
  if (row && row[1] >= all.h * 0.015) {
    const top = inkBox(inked, { ...b, y1: row[0] - 1 }), foot = inkBox(inked, { ...b, y0: row[0] + row[1] });
    if (top && foot && symbolLike(top) && size(top).h >= all.h * 0.5 && size(foot).h <= all.h * 0.4 && gaps(inked, foot, "x").length >= 3) return { emblem: top, lettering: size(foot).h / all.h };
  }
  // Side by side: the first break is much wider than those between letters, and the symbol stands taller than the word.
  const columns = gaps(inked, b, "x");
  const usual = columns.map((g) => g[1]).sort((x, y) => x - y)[Math.floor(columns.length / 2)];
  const first = columns.find((g) => g[1] >= Math.max(usual * 1.8, all.h * 0.08));
  if (first && columns.length > 2) {
    const left = inkBox(inked, { ...b, x1: first[0] - 1 }), rest = inkBox(inked, { ...b, x0: first[0] + first[1] });
    if (left && rest && symbolLike(left) && size(left).h >= size(rest).h * 1.1 && size(rest).w > size(left).w) return { emblem: left };
  }
  return {};
}

/** Height of the stored picture in pixels, or null for a vector file. */
async function pixelHeight(image: Buffer): Promise<number | null> {
  return rasterKind(image) ? withRaster(image, async (p) => p.height) : null;
}

/** The white a logo's own box is made of, or null when the box has another colour or the edge is not all one. */
function whiteBox(p: Pixels): Rgba | null {
  const first = at(p, 0, 0);
  if (distance(hexOf(first), "#ffffff") >= 20) return null;
  for (let x = 0; x < p.w; x++) if (deltaE(at(p, x, 0), first) > 0.05 || deltaE(at(p, x, p.h - 1), first) > 0.05) return null;
  for (let y = 0; y < p.h; y++) if (deltaE(at(p, 0, y), first) > 0.05 || deltaE(at(p, p.w - 1, y), first) > 0.05) return null;
  return first;
}

/** `stored`: the file, when the caller has read it already. */
export async function measureLogo(url: string | undefined, stored?: Buffer): Promise<LogoFacts | null> {
  const id = url?.match(/^\/api\/files\/([A-Za-z0-9_-]+)$/)?.[1];
  if (!url || !id) return null;
  try {
    const image = stored ?? (await readUpload(id))?.data;
    const p = image && (await readPixels(image, 320));
    if (!p) return null;
    const look = logoLook(p);
    const inked = (x: number, y: number) => p.data[(y * p.w + x) * 4 + 3] >= 0.12 * 255;
    // A picture with a solid background is an icon or a photo of the logo: its margin belongs to it.
    const box = look.opaque ? { x0: 0, y0: 0, x1: p.w - 1, y1: p.h - 1 } : inkBox(inked, { x0: 0, y0: 0, x1: p.w - 1, y1: p.h - 1 });
    if (!box) return null;
    const tall = await pixelHeight(image);
    const shape = (b: Bounds, parts: { emblem?: Bounds; lettering?: number }) => {
      const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, main = parts.emblem ?? b;
      const pixels = tall ? Math.max(1, Math.round((tall * (main.y1 - main.y0 + 1)) / p.h)) : undefined;
      return { url, box: share(b, p), ratio: Math.round((w / h) * 100) / 100, ...(parts.emblem ? { emblem: share(parts.emblem, p) } : {}), ...(parts.lettering ? { lettering: Math.round(parts.lettering * 100) / 100 } : {}), ...(pixels ? { pixels } : {}) };
    };
    const parts = look.opaque ? {} : lockup(inked, box);
    const subject = parts.emblem ?? box;
    const white = look.opaque ? whiteBox(p) : null;
    const drawn = (x: number, y: number) => !!white && deltaE(at(p, x, y), white) > 0.08;
    const within = white && inkBox(drawn, box);
    const inks = dominant(p).map((d) => ({ ...d, ...hexToHsl(hexOf(d.color)) }));
    const [main] = inks;
    const hues = inks.filter((d) => d.s > 0.35 && d.l > 0.2 && d.l < 0.85 && d.share > 0.08);
    const apart = hues.filter((d, i) => hues.slice(0, i).every((q) => Math.min(Math.abs(d.h - q.h), 360 - Math.abs(d.h - q.h)) > 18));
    const total = hues.reduce((n, d) => n + d.share, 0);
    const many = apart.length >= 3 && hues[0].share < total * 0.5;
    const darkPart = hues.length > 0 && inks.some((d) => d.l < 0.25 && d.share > 0.08);
    // Edges blend towards transparent, never towards another colour, so a true one-colour mark is nearly all one group.
    const mono = !look.opaque && main && main.share > 0.965 ? hexOf(main.color) : undefined;
    let filled = 0;
    for (let y = subject.y0; y <= subject.y1; y++) for (let x = subject.x0; x <= subject.x1; x++) if (inked(x, y)) filled++;
    const outline = !look.opaque && filled < (subject.x1 - subject.x0 + 1) * (subject.y1 - subject.y0 + 1) * 0.8;
    // Known by the arrangement of its colours: cut, the letter or figure they form is lost.
    const whole = !look.opaque && (many || !cutsWell(inked, subject, mono ? CUT.mono : CUT.colour));
    const tile = !look.opaque && !outline && hues.length > 0 && inks.some((d) => d.l > 0.9 && d.share > 0.08);
    return { look, many, darkPart, tile, outline, ...(within ? { trimmed: shape(within, lockup(drawn, within)) } : {}), mark: { ...shape(box, parts), ...(look.opaque ? { boxed: true } : {}), ...(mono ? { mono } : {}), ...(!look.opaque && hasShadow(p) ? { shadow: true } : {}), ...(whole ? { whole } : {}) } };
  } catch {
    return null;
  }
}
