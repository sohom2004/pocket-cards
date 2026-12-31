/** The idea of a screen background, moving or still, in flat inks. */
import { contrast } from "./client/color";
import { disc, MIN_LINE, r2, type PrintShape } from "./print-model";
import type { Rect } from "./print-shape";
import type { CardSpec } from "./types";

export type Scene = "none" | "bands" | "folds" | "lines" | "streams" | "swirl" | "grid" | "dots" | "rings" | "traces" | "photo";

/** What the moving part of a background looks like at rest, or null when nothing moves. */
export function movingScene(spec: CardSpec): Scene | null {
  const { effect, motion } = spec.background;
  const moving: Partial<Record<string, Scene>> = { ribbons: "folds", strokes: "swirl", streams: "streams", blend: "bands", blobs: "bands", particles: "dots", waves: "lines", pan: effect === "grid" ? "grid" : effect === "dot-matrix" ? "dots" : "bands" };
  return (motion && !motion.off && moving[motion.family]) || null;
}

export function sceneOf(spec: CardSpec): Scene {
  const { effect, imageUrl } = spec.background;
  if (effect === "image") return imageUrl ? "photo" : "none";
  const moving = movingScene(spec);
  if (moving) return moving;
  const flat: Partial<Record<string, Scene>> = { mesh: "bands", aurora: "bands", holographic: "bands", prism: "bands", "liquid-metal": "bands", silk: "folds", waves: "lines", topographic: "lines", marble: "lines", grid: "grid", "dot-matrix": "dots", starfield: "dots", bokeh: "dots", ripple: "rings", halo: "rings", circuit: "traces" };
  return flat[effect] ?? "none";
}

/** The background's idea in flat inks, inside one box. Drawn past the card's edge, so it also fills the bleed. */
export function drawScene(kind: Scene, box: Rect, inks: string[], on: string, card: { w: number; h: number }): PrintShape[] {
  const out: PrintShape[] = [];
  const over = 3.5;
  const x0 = box.x <= 0 ? -over : box.x, y0 = box.y <= 0 ? -over : box.y;
  const f: Rect = { x: x0, y: y0, w: (box.x + box.w >= card.w - 0.01 ? card.w + over : box.x + box.w) - x0, h: (box.y + box.h >= card.h - 0.01 ? card.h + over : box.y + box.h) - y0 };
  const at = (u: number, v: number) => `${r2(f.x + u * f.w)} ${r2(f.y + v * f.h)}`;
  const ink = (i: number) => inks[i % inks.length];
  const line = (d: string, color: string, width = 0.25) => out.push({ d, stroke: color, width: Math.max(MIN_LINE, width), clip: box });
  const size = Math.min(f.w, f.h);
  if (kind === "bands" || kind === "folds") {
    const n = Math.min(4, Math.max(3, inks.length));
    for (let i = 0; i < n; i++) {
      const s = 0.14 + (i / n) * 0.86, e = kind === "folds" ? 0.78 + 0.22 * (i / n) : s * 0.72 + 0.2;
      out.push({ d: `M${at(s, 0)}C${at(s + 0.16, 0.3)} ${at(s - 0.28 + 0.12 * i, 0.62)} ${at(e, 1)}L${at(1.02, 1)}L${at(1.02, 0)}Z`, fill: ink(i), clip: box });
    }
  } else if (kind === "lines") {
    for (let i = 0; i < 9; i++) {
      const y = 0.08 + i * 0.105;
      line(`M${at(0, y)}C${at(0.3, y - 0.16 + i * 0.012)} ${at(0.55, y + 0.2 - i * 0.015)} ${at(1, y - 0.04)}`, ink(i % 3 === 0 ? 0 : 1), i % 3 === 0 ? 0.35 : 0.22);
    }
  } else if (kind === "streams") {
    for (let i = 0; i < 12; i++) {
      const v = i < 3 ? 0.2 + i * 0.1 : 0.66 + (i - 3) * 0.075;
      line(`M${at(0, v)}C${at(0.35, v)} ${at(0.45, 0.5)} ${at(0.8, 0.5)}`, ink(1), 0.2);
    }
    line(`M${at(0, 0.5)}L${at(1, 0.5)}`, ink(0), 0.4);
    for (let i = 0; i < 5; i++) line(`M${at(0.2 + i * 0.17, 0.5)}l${r2(size * 0.09)} 0`, ink(0), 0.9);
  } else if (kind === "swirl") {
    const mx = f.x + f.w * 0.62, my = f.y + f.h * 0.27, r = size * 0.15;
    const arc = (x: number, y: number, rad: number, a: number, b: number) => `M${r2(x + rad * Math.cos(a))} ${r2(y + rad * Math.sin(a))}A${r2(rad)} ${r2(rad)} 0 ${b - a > Math.PI ? 1 : 0} 1 ${r2(x + rad * Math.cos(b))} ${r2(y + rad * Math.sin(b))}`;
    out.push({ d: disc(mx, my, r), fill: ink(0), clip: box });
    for (let ring = 1; ring < 4; ring++) for (let k = 0; k < 6 + ring * 3; k++) { const a = (k / (6 + ring * 3)) * 2 * Math.PI + ring; line(arc(mx, my, r * (1.1 + ring * 0.36), a, a + 0.32), ink(ring === 1 ? 0 : 1), 0.45); }
    const sx = f.x + f.w * 0.42, sy = f.y + f.h * 0.76;
    for (let k = 0; k < 8; k++) line(arc(sx, sy, size * (0.05 + k * 0.05), k * 1.9, k * 1.9 + 3.6), ink(1 + (k % 2)), 0.45);
  } else if (kind === "grid") {
    const step = Math.max(3.5, size / 7);
    for (let x = f.x + step; x < f.x + f.w; x += step) line(`M${r2(x)} ${r2(f.y)}v${r2(f.h)}`, ink(1), 0.2);
    for (let y = f.y + step; y < f.y + f.h; y += step) line(`M${r2(f.x)} ${r2(y)}h${r2(f.w)}`, ink(1), 0.2);
  } else if (kind === "dots") {
    const step = Math.max(2.6, size / 9);
    let d = "";
    for (let y = f.y + step; y < f.y + f.h; y += step) for (let x = f.x + step / 2; x < f.x + f.w; x += step) d += disc(x, y, 0.16 + 0.5 * ((x - f.x) / f.w));
    out.push({ d, fill: ink(0), clip: box });
  } else if (kind === "rings") {
    for (let k = 1; k < 7; k++) line(disc(f.x + f.w, f.y + f.h, size * k * 0.17), ink(k % 2), 0.3);
  } else if (kind === "traces") {
    for (let i = 0; i < 5; i++) {
      const y = f.y + f.h * (0.18 + i * 0.16), x = f.x + f.w * (0.2 + ((i * 37) % 40) / 100), k = f.h * 0.07 * (i % 2 ? -1 : 1);
      line(`M${r2(f.x + f.w)} ${r2(y)}H${r2(x + Math.abs(k))}L${r2(x)} ${r2(y + k)}`, ink(1), 0.3);
      out.push({ d: disc(x, y + k, 0.65), fill: ink(0), clip: box });
    }
  }
  // A colour that would vanish on what it is printed on is left out.
  return out.filter((s) => contrast(s.fill ?? s.stroke ?? on, on) > 1.06);
}

