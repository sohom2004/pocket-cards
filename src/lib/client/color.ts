/** Small colour helpers shared by the card renderer and the editor. */
import type { PictureTone } from "../types";

export function normalizeHex(input: string | undefined, fallback = "#000000"): string {
  if (!input) return fallback;
  let h = input.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) return fallback;
  return `#${h.toLowerCase()}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex).slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Pick whichever candidate reads best on `bg`. */
export function readableOn(bg: string, ...candidates: string[]): string {
  let best = candidates[0];
  let bestC = 0;
  for (const c of candidates) {
    const k = contrast(bg, c);
    if (k > bestC) {
      bestC = k;
      best = c;
    }
  }
  return best;
}

export const isDark = (hex: string) => luminance(hex) < 0.28;

/** Loads a picture from an address. Browser only. */
export const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const el = new Image();
  el.crossOrigin = "anonymous";
  el.onload = () => resolve(el);
  el.onerror = () => reject(new Error("Could not read image"));
  el.src = url;
});

/** The pixels (RGBA) of a picture drawn on a small square canvas. Browser only. */
async function smallPixels(src: string | Blob): Promise<Uint8ClampedArray> {
  const url = typeof src === "string" ? src : URL.createObjectURL(src);
  try {
    const img = await loadImage(url);
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("No canvas");
    ctx.drawImage(img, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
  } finally {
    if (typeof src !== "string") URL.revokeObjectURL(url);
  }
}

/**
 * Dominant colours of an image, extracted client-side on a small canvas.
 * Coarse histogram quantisation (4 bits per channel), merged by distance.
 */
export async function extractDominantColors(src: string | Blob, count = 5): Promise<string[]> {
  try {
    const data = await smallPixels(src);
    const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
      const b = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      b.n++;
      b.r += data[i];
      b.g += data[i + 1];
      b.b += data[i + 2];
      buckets.set(key, b);
    }
    const sorted = [...buckets.values()].sort((a, b) => b.n - a.n).map((b) => [b.r / b.n, b.g / b.n, b.b / b.n] as const);
    const picked: Array<readonly [number, number, number]> = [];
    for (const c of sorted) {
      if (picked.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 48)) picked.push(c);
      if (picked.length >= count) break;
    }
    return picked.map((c) => rgbToHex(c[0], c[1], c[2]));
  } catch {
    return [];
  }
}

/** Black and white words read alike on a luminance of 0.18, but in between white ones on a dark shade look cleaner. */
export const toneOf = (hex: string): PictureTone => (luminance(hex) > 0.3 ? "light" : "dark");

/** "light" when at least half of the visible pixels (RGBA) are. */
export function pictureTone(data: ArrayLike<number>): PictureTone {
  let light = 0, seen = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    seen++;
    if (toneOf(rgbToHex(data[i], data[i + 1], data[i + 2])) === "light") light++;
  }
  return seen > 0 && light >= seen / 2 ? "light" : "dark";
}

/** The tone of a picture the person just chose; undefined when the browser cannot read it. */
export async function readPictureTone(src: Blob): Promise<PictureTone | undefined> {
  try {
    return pictureTone(await smallPixels(src));
  } catch (e) {
    console.warn("The brightness of the picture is not known:", e);
    return undefined;
  }
}

/** Black, white or grey: a colour without a hue of its own. */
export function isNeutral(hex: string): boolean {
  const rgb = hexToRgb(hex);
  return Math.max(...rgb) - Math.min(...rgb) < 22;
}
