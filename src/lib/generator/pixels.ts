/**
 * Looks at downloaded images (logo, page backdrop): dominant colours, tone, own box, how busy.
 */
import { withRaster } from "./raster";
import { drawSvg } from "./svg-pixels";
import { deltaE, hexOf, labDistance, parseCssColor, toOklab, type Rgba } from "./css-color";

export interface Pixels { data: Uint8Array; w: number; h: number }

export async function readPixels(image: Buffer, size: number): Promise<Pixels | null> {
  try {
    // Text, so an SVG: even asking the library for its size can take minutes.
    if (/^\s*</.test(image.toString("utf8", 0, 200))) return await drawSvg(image, size);
    const { data, info } = await withRaster(image, (p) => p.image
      .resize(size, size, { fit: "inside" })
      .toColourspace("srgb")
      .ensureAlpha()
      .timeout({ seconds: 2 })
      .raw()
      .toBuffer({ resolveWithObject: true }));
    return info.channels === 4 ? { data, w: info.width, h: info.height } : null;
  } catch {
    return null;
  }
}

const at = (p: Pixels, x: number, y: number): Rgba => {
  const i = (y * p.w + x) * 4;
  return { r: p.data[i], g: p.data[i + 1], b: p.data[i + 2], a: p.data[i + 3] / 255 };
};

const chroma = (c: Rgba) => {
  const [, a, b] = toOklab(c);
  return Math.hypot(a, b);
};

/** Groups similar visible pixels. Share is the part of the visible pixels, most common first. */
export function dominant(p: Pixels, skip?: Rgba): Array<{ color: Rgba; share: number }> {
  const bins = new Map<number, { r: number; g: number; b: number; n: number }>();
  let total = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const c = at(p, x, y);
    if (c.a < 0.6 || (skip && deltaE(c, skip) < 0.08)) continue;
    const key = ((c.r >> 4) << 8) | ((c.g >> 4) << 4) | (c.b >> 4);
    const b = bins.get(key) ?? { r: 0, g: 0, b: 0, n: 0 };
    b.r += c.r; b.g += c.g; b.b += c.b; b.n++;
    bins.set(key, b);
    total++;
  }
  const groups: Array<{ color: Rgba; lab: ReturnType<typeof toOklab>; n: number }> = [];
  for (const b of [...bins.values()].sort((m, n) => n.n - m.n)) {
    const color = { r: b.r / b.n, g: b.g / b.n, b: b.b / b.n, a: 1 };
    const lab = toOklab(color);
    const near = groups.find((g) => labDistance(g.lab, lab) < 0.07);
    if (near) near.n += b.n;
    else groups.push({ color, lab, n: b.n });
  }
  return groups.map((g) => ({ color: g.color, share: g.n / Math.max(1, total) })).sort((m, n) => n.share - m.share);
}

export interface LogoLook {
  tone?: "dark" | "light" | "color";
  opaque?: boolean;
  /** Saturated colours of the mark (hex), most used first. */
  colors: string[];
}

export function logoLook(p: Pixels): LogoLook {
  // Its own box: the whole edge is painted in one flat colour.
  let solid = 0;
  let edge = 0;
  let visible = 0;
  const first = at(p, 0, 0);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const c = at(p, x, y);
    if (c.a > 0.6) visible++;
    if (x && y && x < p.w - 1 && y < p.h - 1) continue;
    edge++;
    if (c.a > 0.9) solid++;
  }
  const opaque = solid / edge > 0.95 && visible / (p.w * p.h) > 0.95;
  // Tone of the mark itself, without the box it sits on.
  let light = 0;
  let dark = 0;
  let n = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const c = at(p, x, y);
    if (c.a < 0.6 || (opaque && deltaE(c, first) < 0.1)) continue;
    n++;
    const l = toOklab(c)[0];
    if (chroma(c) > 0.07 && l > 0.3 && l < 0.93) continue;
    if (l > 0.72) light++;
    else if (l < 0.5) dark++;
  }
  const colors = dominant(p, opaque ? first : undefined)
    .filter((g) => g.share > 0.05 && chroma(g.color) > 0.06)
    .map((g) => hexOf(g.color));
  // A coloured box is the brand colour as much as the mark on it.
  if (opaque && chroma(first) > 0.06) colors.unshift(hexOf(first));
  if (n < 12) return { opaque, colors };
  const vivid = n - light - dark;
  // White with a dark outline or lettering of its own holds up on white; plain white does not.
  const tone = vivid / n > 0.5 ? "color" : light / n >= 0.35 && dark / n < 0.12 ? "light" : dark / n >= 0.3 ? "dark" : vivid / n > 0.25 ? "color" : light > dark ? "light" : "dark";
  return { tone, opaque, colors };
}

/** Without an image decoder an SVG can still be judged by the colours written in it. */
export function svgLook(svg: string): LogoLook {
  const colors: Rgba[] = [];
  for (const m of svg.slice(0, 300_000).matchAll(/(?:fill|stroke|stop-color)\s*[=:]\s*["']?\s*(#[0-9a-f]{3,8}\b|rgba?\([^)"']{1,60}\)|[a-z]{3,20}\b)/gi)) {
    const c = parseCssColor(m[1]);
    if (c && c.a > 0.5) colors.push(c);
    if (colors.length > 200) break;
  }
  if (!colors.length) return { colors: [] };
  const vivid = colors.filter((c) => chroma(c) > 0.07);
  const light = colors.filter((c) => chroma(c) <= 0.07 && toOklab(c)[0] > 0.72).length;
  const tone = light / colors.length >= 0.4 ? "light" : vivid.length / colors.length > 0.3 ? "color" : "dark";
  return { tone, colors: [...new Set(vivid.map(hexOf))].slice(0, 4) };
}

/**
 * 0 for a flat or softly blended picture, higher the more fine detail it has.
 * Compares every pixel with the average of its neighbourhood.
 */
export function busyness(p: Pixels): number {
  let sum = 0;
  let n = 0;
  for (let y = 2; y < p.h - 2; y += 1) for (let x = 2; x < p.w - 2; x += 1) {
    const c = at(p, x, y);
    if (c.a < 0.1) continue;
    const m = { r: 0, g: 0, b: 0, a: 1 };
    for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) {
      const q = at(p, x + dx, y + dy);
      m.r += q.r / 4; m.g += q.g / 4; m.b += q.b / 4;
    }
    sum += deltaE(c, m);
    n++;
  }
  return n ? sum / n : 0;
}

/** Up to `max` clearly different colours that together describe a blended picture. */
export function blendColors(p: Pixels, base: Rgba, max = 5): string[] {
  const groups = dominant(p).filter((g) => g.share > 0.015);
  const picked: Rgba[] = [];
  while (picked.length < max && groups.length) {
    let best = -1;
    let score = 0;
    groups.forEach((g, i) => {
      const gap = Math.min(...[base, ...picked].map((c) => deltaE(c, g.color)));
      // Far from what is picked already, vivid, and not a speck.
      const s = gap * (0.5 + chroma(g.color) * 4) * Math.min(1, 0.35 + g.share * 6);
      if (gap > 0.05 && s > score) { score = s; best = i; }
    });
    if (best < 0) break;
    picked.push(groups.splice(best, 1)[0].color);
  }
  return picked.map(hexOf);
}

/** Average colour of the whole picture over `base`. */
export function average(p: Pixels, base: Rgba): Rgba {
  const m = { r: 0, g: 0, b: 0, a: 1 };
  const n = p.w * p.h;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const c = at(p, x, y);
    m.r += (c.r * c.a + base.r * (1 - c.a)) / n;
    m.g += (c.g * c.a + base.g * (1 - c.a)) / n;
    m.b += (c.b * c.a + base.b * (1 - c.a)) / n;
  }
  return m;
}
