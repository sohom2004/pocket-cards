/**
 * Custom-shape helpers shared by the generator (server) and the card renderer (client).
 *
 * A custom outline and its artwork are drawn by the model in one coordinate box (the custom format
 * in the orientation it was generated for). The card itself can later be switched to portrait or
 * another size, so both are scaled to whatever box the card has now instead of being clipped.
 */
import { cardViewBox } from "./catalog";
import type { CardPalette, CustomShape } from "./types";

const NUM = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;

/** The box a custom shape was drawn in (stored since this was added; inferred for older cards). */
export function customShapeBox(shape: CustomShape): { w: number; h: number } {
  if (shape.viewBox && shape.viewBox.w > 0 && shape.viewBox.h > 0) return shape.viewBox;
  const nums = (shape.path.match(NUM) ?? []).map(Number);
  let maxX = 0, maxY = 0;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    maxX = Math.max(maxX, nums[i]);
    maxY = Math.max(maxY, nums[i + 1]);
  }
  return cardViewBox("custom", maxY > maxX * 1.1 ? "portrait" : "landscape");
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Scale every coordinate of a path by (sx, sy). Exact for lines and curves; arcs get their radii
 * scaled per axis (exact for unrotated arcs, which is what card outlines use).
 */
export function scalePath(d: string, sx: number, sy: number): string {
  if (sx === 1 && sy === 1) return d;
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const ARGS: Record<string, number> = { m: 2, l: 2, t: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 };
  const out: string[] = [];
  let cmd = "";
  let i = 0;
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) {
      cmd = tokens[i++];
      out.push(cmd);
      if (cmd.toLowerCase() === "z") continue;
    }
    const lc = cmd.toLowerCase();
    const n = ARGS[lc];
    if (!n) return d; // unknown command: leave the path untouched
    const a = tokens.slice(i, i + n).map(Number);
    if (a.length < n || a.some((v) => !Number.isFinite(v))) return d;
    i += n;
    let s: number[];
    if (lc === "h") s = [a[0] * sx];
    else if (lc === "v") s = [a[0] * sy];
    else if (lc === "a") s = [a[0] * sx, a[1] * sy, a[2], a[3], a[4], a[5] * sx, a[6] * sy];
    else s = a.map((v, k) => (k % 2 === 0 ? v * sx : v * sy));
    out.push(s.map(r2).join(" "));
  }
  return out.join(" ");
}

/* ------------------------------ artwork ------------------------------ */

const ROLES: Array<[keyof CardPalette, string]> = [
  ["background", "--c-bg"], ["surface", "--c-surface"], ["ink", "--c-ink"],
  ["muted", "--c-muted"], ["accent", "--c-accent"], ["accent2", "--c-accent2"],
];

function hexRgb(h: string): [number, number, number] {
  const x = h.length === 4 ? h.slice(1).split("").map((c) => c + c).join("") : h.slice(1);
  return [0, 2, 4].map((k) => parseInt(x.slice(k, k + 2), 16)) as [number, number, number];
}

/**
 * Point the artwork's colours at the card's palette (var(--c-accent) …), each hex to its nearest
 * palette role, so changing the palette in the editor recolours the artwork too.
 */
export function artworkToPalette(art: string, palette: CardPalette): string {
  return art.replace(/(?<![(\w&-])#([0-9a-f]{6}|[0-9a-f]{3})\b/gi, (hex) => {
    const [r, g, b] = hexRgb(hex);
    let best = "--c-accent", bestD = Infinity;
    for (const [role, v] of ROLES) {
      const c = palette[role];
      if (!c) continue;
      const [R, G, B] = hexRgb(c);
      const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2;
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return `var(${best})`;
  });
}

/**
 * Big solid shapes are what make artwork look like clutter behind the text: any filled element
 * covering more than 15% of the card is turned into a faint wash (strokes are left alone).
 */
export function tameArtwork(art: string, box: { w: number; h: number }): string {
  const area = box.w * box.h;
  return art.replace(/<(rect|circle|ellipse|path|polygon)\b([^>]*?)(\/?)>/gi, (whole, tag: string, attrs: string, selfClose: string) => {
    const get = (n: string) => attrs.match(new RegExp(`\\s${n}\\s*=\\s*"([^"]*)"`, "i"))?.[1];
    const fill = get("fill");
    if (fill === "none" || fill === "transparent") return whole;
    let w = 0, h = 0;
    const t = tag.toLowerCase();
    if (t === "rect") {
      w = Number(get("width")) || 0;
      h = Number(get("height")) || 0;
    } else if (t === "circle") {
      w = h = 2 * (Number(get("r")) || 0);
    } else if (t === "ellipse") {
      w = 2 * (Number(get("rx")) || 0);
      h = 2 * (Number(get("ry")) || 0);
    } else {
      const nums = ((t === "path" ? get("d") : get("points")) ?? "").match(NUM)?.map(Number) ?? [];
      const xs = nums.filter((_, k) => k % 2 === 0), ys = nums.filter((_, k) => k % 2 === 1);
      if (xs.length && ys.length) {
        w = Math.max(...xs) - Math.min(...xs);
        h = Math.max(...ys) - Math.min(...ys);
      }
    }
    // Circles/ellipses cover ~79% of their box.
    const covered = w * h * (t === "circle" || t === "ellipse" ? 0.785 : 1);
    if (covered <= area * 0.15) return whole;
    const current = Number(get("fill-opacity"));
    const op = Number.isFinite(current) && get("fill-opacity") !== undefined ? Math.min(current, 0.16) : 0.16;
    const cleaned = attrs.replace(/\sfill-opacity\s*=\s*"[^"]*"/i, "");
    return `<${tag}${cleaned} fill-opacity="${op}"${selfClose}>`;
  });
}
