/**
 * Premium custom shapes: prompt section for the LLM, validation of model output,
 * and built-in parametric fallback shapes matched by keyword.
 *
 * Contents (line):
 *    24  Prompt
 *    44  Does a path cover the card? cleanCustomShape
 *   152  Built-in shapes
 *   434  Matching a text to a built-in shape
 */
import { cardViewBox } from "../catalog";
import type { CardPalette, CustomShape, Orientation } from "../types";
import { artworkToPalette, tameArtwork } from "../custom-shape";
import { hexToHsl, hslToHex, mix } from "./color";
import { sanitizeSvg, validatePath } from "./sanitize";

export { sanitizeSvg, validatePath } from "./sanitize";

/** Custom-shape cards use the "custom" format's base size (88.9 × 50.8 mm). */
export function customViewBox(orientation: Orientation) {
  return cardViewBox("custom", orientation);
}

/* ------------------------------ prompt ----------------------------- */

export function customPromptSection(customPrompt: string, orientation: Orientation): string {
  const { w, h } = customViewBox(orientation);
  return [
    `CUSTOM SHAPE (premium). The user wants: "${customPrompt.slice(0, 400)}".`,
    `Set spec.format = "custom" and spec.orientation = "${orientation}". Add spec.customShape = { "path", "artwork", "description" }:`,
    `- path: ONE closed SVG path "d" outlining the card silhouette inside viewBox "0 0 ${w} ${h}" (x 0..${w}, y 0..${h}). Use absolute commands M L C Q A Z only, end with Z. Fill most of the box; keep a calm central area ≥ 55% wide for text. Max 2000 chars.`,
    `- artwork: optional decorative SVG elements (no <svg> wrapper) in the same coordinates, drawn under the text. Allowed: g path rect circle ellipse line polyline polygon defs linearGradient radialGradient stop clipPath. Use palette hex colours. No text, no images, no scripts, no external links.`,
    `  ARTWORK RULES: the card text (name, title, contacts) is placed by the layout and always wins. Keep artwork to the edges, corners and the outline — never a big shape in the middle. ONE focal motif, drawn ONCE: never repeat the same icon, and never redraw the logo (it is already shown). No fake interface (no progress bars, control buttons, skeleton boxes, window chrome). Max ~25 elements; restraint looks premium.`,
    `  Each variant must be a DIFFERENT idea (different silhouette and motif), not the same picture recoloured.`,
    `  If the user names a background effect or colours (e.g. ripples, waves, marble, "my brand colours as gradients"), every variant must clearly show it: pick that background effect id and put the brand colours in palette.accent and palette.accent2.`,
    `- description: ≤ 8 words, e.g. "Microchip with gold pins".`,
  ].join("\n");
}

/**
 * Outline of a path as polygons (curve end points only — plenty for a coverage estimate).
 * Handles absolute and relative M L H V C S Q T A Z.
 */
function pathPolygons(d: string): Array<Array<[number, number]>> {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const polys: Array<Array<[number, number]>> = [];
  let cur: Array<[number, number]> = [];
  let x = 0, y = 0, sx = 0, sy = 0, cmd = "", i = 0;
  const num = () => parseFloat(tokens[i++] ?? "0");
  const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const lc = cmd.toLowerCase();
    const rel = cmd !== cmd.toUpperCase();
    if (!(lc in ARGS)) return polys;
    if (lc === "z") {
      if (cur.length) polys.push(cur);
      cur = [];
      x = sx; y = sy;
      continue;
    }
    const a = Array.from({ length: ARGS[lc] }, num);
    if (a.some((n) => !Number.isFinite(n))) return polys;
    const x0 = x, y0 = y;
    if (lc === "h") x = rel ? x + a[0] : a[0];
    else if (lc === "v") y = rel ? y + a[0] : a[0];
    else {
      // Curve control points approximate the bulge of the curve.
      if (lc === "c" || lc === "s" || lc === "q") {
        for (let k = 0; k + 2 < a.length; k += 2) cur.push([rel ? x0 + a[k] : a[k], rel ? y0 + a[k + 1] : a[k + 1]]);
      }
      const ex = a[a.length - 2], ey = a[a.length - 1];
      x = rel ? x + ex : ex;
      y = rel ? y + ey : ey;
    }
    if (lc === "m") {
      if (cur.length) polys.push(cur);
      cur = [];
      sx = x; sy = y;
      cmd = rel ? "l" : "L"; // implicit lineto after moveto
    }
    if (lc === "a") {
      // Bulge the arc outward: a point off the chord midpoint by up to the radius.
      const r = Math.min(Math.abs(a[0]), Math.abs(a[1]));
      const mx = (x0 + x) / 2, my = (y0 + y) / 2, dx = x - x0, dy = y - y0, len = Math.hypot(dx, dy) || 1;
      const side = a[4] ? 1 : -1;
      const bulge = Math.min(r, len / 2);
      cur.push([mx - (dy / len) * bulge * side, my + (dx / len) * bulge * side]);
    }
    cur.push([x, y]);
  }
  if (cur.length) polys.push(cur);
  return polys;
}

function inside(px: number, py: number, polys: Array<Array<[number, number]>>): boolean {
  let hit = false; // even-odd across all subpaths
  for (const poly of polys) {
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const [xa, ya] = poly[a], [xb, yb] = poly[b];
      if (ya > py !== yb > py && px < ((xb - xa) * (py - ya)) / (yb - ya) + xa) hit = !hit;
    }
  }
  return hit;
}

/**
 * A card outline must actually be a card: cover most of the box and the whole middle, where the
 * text goes. Rejects slivers, crescents and tiny shapes that leave the card mostly invisible.
 */
export function shapeCoversCard(path: string, orientation: Orientation): boolean {
  const { w, h } = customViewBox(orientation);
  const polys = pathPolygons(path).filter((p) => p.length >= 3);
  if (!polys.length) return false;
  let all = 0, hits = 0, mid = 0, midHits = 0;
  for (let gx = 0; gx < 24; gx++) {
    for (let gy = 0; gy < 16; gy++) {
      const u = (gx + 0.5) / 24, v = (gy + 0.5) / 16;
      const isIn = inside(u * w, v * h, polys);
      all++;
      if (isIn) hits++;
      if (u > 0.18 && u < 0.82 && v > 0.2 && v < 0.8) {
        mid++;
        if (isIn) midHits++;
      }
    }
  }
  return hits / all >= 0.5 && midHits / mid >= 0.85;
}

/** Validate & sanitise a model-produced customShape; returns null if unusable. */
export function cleanCustomShape(raw: unknown, orientation: Orientation = "landscape", palette?: CardPalette): CustomShape | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const path = typeof r.path === "string" ? r.path.replace(/\s+/g, " ").trim() : "";
  if (!validatePath(path) || !shapeCoversCard(path, orientation)) return null;
  const box = customViewBox(orientation);
  const shape: CustomShape = { path, viewBox: { w: box.w, h: box.h } };
  if (typeof r.artwork === "string" && r.artwork.trim()) {
    // Drawings only: a card prints no words that a model wrote.
    let art = sanitizeSvg(r.artwork, { maxLength: 12000, maxElements: 60, box: { w: box.w, h: box.h } }).replace(/<text\b[\s\S]*?<\/text>/gi, "");
    if (art) art = tameArtwork(art, box);
    if (art && palette) art = artworkToPalette(art, palette);
    if (art) shape.artwork = art;
  }
  if (typeof r.description === "string" && r.description.trim()) {
    shape.description = r.description.trim().slice(0, 120);
  }
  return shape;
}

/* -------------------------- built-in shapes ------------------------- */

interface ShapeCtx {
  w: number;
  h: number;
  p: CardPalette;
  /** id suffix so multiple cards on one page don't share gradient ids. */
  uid: string;
}

export interface BuiltinShape {
  id: string;
  label: string;
  keywords: string[];
  orientation: Orientation;
  build: (ctx: ShapeCtx) => { path: string; artwork: string; description: string };
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();

/** Scale an absolute M/L/C/Q/S/T path written in unit (0..1) coordinates. */
function unitPath(d: string, w: number, h: number): string {
  let i = 0;
  return d.replace(/-?\d*\.?\d+/g, (n) => f(parseFloat(n) * (i++ % 2 === 0 ? w : h)));
}

/** Uniformly scale a path about the box centre (for inner outlines). */
function insetPath(unit: string, w: number, h: number, k: number): string {
  let i = 0;
  return unit.replace(/-?\d*\.?\d+/g, (n) => {
    const v = parseFloat(n);
    const isX = i++ % 2 === 0;
    const scaled = 0.5 + (v - 0.5) * k;
    return f(scaled * (isX ? w : h));
  });
}

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  r = Math.min(r, w / 2, h / 2);
  return `M${f(x + r)} ${f(y)} L${f(x + w - r)} ${f(y)} Q${f(x + w)} ${f(y)} ${f(x + w)} ${f(y + r)} L${f(x + w)} ${f(y + h - r)} Q${f(x + w)} ${f(y + h)} ${f(x + w - r)} ${f(y + h)} L${f(x + r)} ${f(y + h)} Q${f(x)} ${f(y + h)} ${f(x)} ${f(y + h - r)} L${f(x)} ${f(y + r)} Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)} Z`;
}

const rectPath = (x: number, y: number, w: number, h: number) => `M${f(x)} ${f(y)} H${f(x + w)} V${f(y + h)} H${f(x)} Z`;

/** Polygon with rounded corners (quadratic fillets). */
function roundedPolygon(pts: Array<[number, number]>, r: number): string {
  const n = pts.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[(i - 1 + n) % n];
    const [cx, cy] = pts[i];
    const [nx, ny] = pts[(i + 1) % n];
    const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy);
    const r1 = Math.min(r, l1 / 2), r2 = Math.min(r, l2 / 2);
    const a = [cx + ((px - cx) / l1) * r1, cy + ((py - cy) / l1) * r1];
    const b = [cx + ((nx - cx) / l2) * r2, cy + ((ny - cy) / l2) * r2];
    d += `${i === 0 ? "M" : "L"}${f(a[0])} ${f(a[1])} Q${f(cx)} ${f(cy)} ${f(b[0])} ${f(b[1])} `;
  }
  return d + "Z";
}

const metal = (p: CardPalette, id: string) => {
  const base = p.accent;
  const { h, s } = hexToHsl(base);
  const hi = hslToHex({ h, s: Math.min(s, 0.5), l: 0.82 });
  const lo = hslToHex({ h, s: Math.min(s, 0.5), l: 0.36 });
  return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset="0.45" stop-color="${base}"/><stop offset="1" stop-color="${lo}"/></linearGradient>`;
};

const sheen = (id: string, color = "#ffffff") =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="0.22"/><stop offset="0.4" stop-color="${color}" stop-opacity="0.04"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient>`;

const PICK = "M.04 .5 C.04 .12 .22 .02 .42 .04 C.62 .06 .86 .3 .96 .46 C.98 .49 .98 .51 .96 .54 C.86 .7 .62 .94 .42 .96 C.22 .98 .04 .88 .04 .5 Z";
const LEAF = "M.03 .52 C.16 .1 .62 0 .97 .46 C.99 .49 .99 .51 .97 .54 C.62 1 .16 .92 .03 .52 Z";
const SHIELD = "M.08 .1 Q.3 .02 .5 .03 Q.7 .02 .92 .1 L.92 .46 C.92 .72 .74 .88 .5 .98 C.26 .88 .08 .72 .08 .46 Z";
const CLOUD = "M.15 .9 C.03 .9 .0 .7 .1 .62 C.05 .42 .24 .3 .37 .38 C.42 .14 .7 .1 .77 .33 C.92 .3 1.0 .48 .94 .62 C1.0 .74 .96 .9 .84 .9 Z";

export const BUILTIN_SHAPES: BuiltinShape[] = [
  {
    id: "microchip",
    label: "Microchip",
    keywords: ["chip", "microchip", "cpu", "processor", "semiconductor", "pcb", "silicon", "hardware", "electronic", "embedded", "fpga", "asic", "firmware", "circuit"],
    orientation: "landscape",
    build: ({ w, h, p, uid }) => {
      const pin = Math.round(h * 0.07); // pin length
      const bx = pin, by = pin, bw = w - pin * 2, bh = h - pin * 2;
      const parts: string[] = [roundedRect(bx, by, bw, bh, h * 0.035)];
      const pinW = h * 0.028;
      const pinsX = 14, pinsY = 7;
      const pinRects: string[] = [];
      for (let i = 0; i < pinsX; i++) {
        const x = bx + (bw * (i + 1)) / (pinsX + 1) - pinW / 2;
        parts.push(rectPath(x, 0, pinW, pin + 2), rectPath(x, h - pin - 2, pinW, pin + 2));
        pinRects.push(`<rect x="${f(x)}" y="0" width="${f(pinW)}" height="${f(pin)}" rx="${f(pinW * 0.3)}"/>`, `<rect x="${f(x)}" y="${f(h - pin)}" width="${f(pinW)}" height="${f(pin)}" rx="${f(pinW * 0.3)}"/>`);
      }
      for (let i = 0; i < pinsY; i++) {
        const y = by + (bh * (i + 1)) / (pinsY + 1) - pinW / 2;
        parts.push(rectPath(0, y, pin + 2, pinW), rectPath(w - pin - 2, y, pin + 2, pinW));
        pinRects.push(`<rect x="0" y="${f(y)}" width="${f(pin)}" height="${f(pinW)}" rx="${f(pinW * 0.3)}"/>`, `<rect x="${f(w - pin)}" y="${f(y)}" width="${f(pin)}" height="${f(pinW)}" rx="${f(pinW * 0.3)}"/>`);
      }
      // Die in the right third, traces fanning to pins.
      const dS = bh * 0.34, dX = bx + bw * 0.78 - dS / 2, dY = by + bh / 2 - dS / 2;
      const traces: string[] = [];
      for (let i = 0; i < 5; i++) {
        const t = (i + 1) / 6;
        const sx = dX + dS * t;
        const tx = bx + (bw * (pinsX - 5 + i)) / (pinsX + 1);
        traces.push(`M${f(sx)} ${f(dY)} L${f(sx)} ${f(dY - bh * 0.08)} L${f(tx)} ${f(by + bh * 0.04)} L${f(tx)} ${f(by)}`);
        traces.push(`M${f(sx)} ${f(dY + dS)} L${f(sx)} ${f(dY + dS + bh * 0.08)} L${f(tx)} ${f(by + bh * 0.96)} L${f(tx)} ${f(by + bh)}`);
      }
      for (let i = 0; i < 3; i++) {
        const sy = dY + (dS * (i + 1)) / 4;
        const ty = by + (bh * (i + 3)) / (pinsY + 1);
        traces.push(`M${f(dX + dS)} ${f(sy)} L${f(bx + bw * 0.95)} ${f(sy)} L${f(bx + bw)} ${f(ty)}`);
      }
      const art =
        `<defs>${metal(p, `pin-${uid}`)}${sheen(`sh-${uid}`)}</defs>` +
        `<g fill="url(#pin-${uid})">${pinRects.join("")}</g>` +
        `<rect x="${f(bx + 6)}" y="${f(by + 6)}" width="${f(bw - 12)}" height="${f(bh - 12)}" rx="${f(h * 0.028)}" fill="none" stroke="${p.accent}" stroke-opacity="0.22" stroke-width="1.5"/>` +
        `<g fill="none" stroke="${p.accent}" stroke-opacity="0.35" stroke-width="2" stroke-linejoin="round">${traces.map((d) => `<path d="${d}"/>`).join("")}</g>` +
        `<rect x="${f(dX)}" y="${f(dY)}" width="${f(dS)}" height="${f(dS)}" rx="6" fill="${mix(p.surface, p.accent, 0.12)}" stroke="${p.accent}" stroke-opacity="0.55" stroke-width="2"/>` +
        `<rect x="${f(dX + dS * 0.18)}" y="${f(dY + dS * 0.18)}" width="${f(dS * 0.64)}" height="${f(dS * 0.64)}" rx="3" fill="url(#sh-${uid})" stroke="${p.accent}" stroke-opacity="0.25"/>` +
        `<circle cx="${f(bx + bw * 0.04)}" cy="${f(by + bh * 0.1)}" r="${f(h * 0.012)}" fill="${p.accent}" fill-opacity="0.6"/>`;
      return { path: parts.join(" "), artwork: art, description: "Microchip with metallic pins" };
    },
  },
  {
    id: "guitar-pick",
    label: "Guitar pick",
    keywords: ["guitar", "pick", "plectrum", "musician", "band", "bass", "luthier", "rock", "music"],
    orientation: "landscape",
    build: ({ w, h, p, uid }) => ({
      path: unitPath(PICK, w, h),
      artwork:
        `<defs>${sheen(`sh-${uid}`)}<radialGradient id="g-${uid}" cx="0.3" cy="0.35" r="0.7"><stop offset="0" stop-color="${p.accent}" stop-opacity="0.22"/><stop offset="1" stop-color="${p.accent}" stop-opacity="0"/></radialGradient></defs>` +
        `<path d="${unitPath(PICK, w, h)}" fill="url(#g-${uid})"/>` +
        `<path d="${insetPath(PICK, w, h, 0.9)}" fill="none" stroke="${p.accent}" stroke-opacity="0.3" stroke-width="1.5"/>` +
        `<path d="${unitPath(PICK, w, h)}" fill="url(#sh-${uid})"/>`,
      description: "Celluloid guitar pick",
    }),
  },
  {
    id: "leaf",
    label: "Leaf",
    keywords: ["leaf", "plant", "garden", "botanical", "eco", "organic", "tea", "herbal", "florist", "nature", "forest", "landscap", "sustainab", "vegan", "farm"],
    orientation: "landscape",
    build: ({ w, h, p }) => {
      const veins: string[] = [`M${f(w * 0.05)} ${f(h * 0.52)} C${f(w * 0.35)} ${f(h * 0.5)} ${f(w * 0.65)} ${f(h * 0.49)} ${f(w * 0.95)} ${f(h * 0.5)}`];
      for (let i = 1; i <= 6; i++) {
        const x = w * (0.12 + i * 0.12);
        const up = h * (0.2 + 0.03 * Math.abs(3.5 - i));
        veins.push(`M${f(x)} ${f(h * 0.505)} Q${f(x + w * 0.05)} ${f(h * 0.38)} ${f(x + w * 0.1)} ${f(up)}`);
        veins.push(`M${f(x)} ${f(h * 0.505)} Q${f(x + w * 0.05)} ${f(h * 0.63)} ${f(x + w * 0.1)} ${f(h - up)}`);
      }
      return {
        path: unitPath(LEAF, w, h),
        artwork: `<g fill="none" stroke="${p.accent}" stroke-opacity="0.28" stroke-width="2" stroke-linecap="round">${veins.map((d) => `<path d="${d}"/>`).join("")}</g>`,
        description: "Leaf with fine veins",
      };
    },
  },
  {
    id: "shield",
    label: "Shield",
    keywords: ["shield", "security", "cyber", "guard", "protect", "insurance", "defen", "privacy", "infosec", "crest", "heraldry", "secure"],
    orientation: "portrait",
    build: ({ w, h, p, uid }) => ({
      path: unitPath(SHIELD, w, h),
      artwork:
        `<defs>${sheen(`sh-${uid}`)}</defs>` +
        `<path d="${insetPath(SHIELD, w, h, 0.9)}" fill="none" stroke="${p.accent}" stroke-opacity="0.45" stroke-width="2.5"/>` +
        `<path d="${insetPath(SHIELD, w, h, 0.86)}" fill="none" stroke="${p.accent}" stroke-opacity="0.18" stroke-width="1"/>` +
        `<path d="M${f(w * 0.5)} ${f(h * 0.06)} L${f(w * 0.5)} ${f(h * 0.96)}" stroke="${p.accent}" stroke-opacity="0.08" stroke-width="1"/>` +
        `<path d="${unitPath(SHIELD, w, h)}" fill="url(#sh-${uid})"/>`,
      description: "Heraldic shield with bevelled rim",
    }),
  },
  {
    id: "ticket-stub",
    label: "Ticket stub",
    keywords: ["ticket", "event", "cinema", "film", "concert", "festival", "theatre", "theater", "admit", "gig", "venue", "travel", "boarding"],
    orientation: "landscape",
    build: ({ w, h, p }) => {
      const r = h * 0.05, sx = w * 0.74, br = h * 0.075;
      const path =
        `M${f(r)} 0 L${f(sx - br)} 0 A${f(br)} ${f(br)} 0 0 0 ${f(sx + br)} 0 L${f(w - r)} 0 Q${f(w)} 0 ${f(w)} ${f(r)} ` +
        `L${f(w)} ${f(h - r)} Q${f(w)} ${f(h)} ${f(w - r)} ${f(h)} L${f(sx + br)} ${f(h)} A${f(br)} ${f(br)} 0 0 0 ${f(sx - br)} ${f(h)} ` +
        `L${f(r)} ${f(h)} Q0 ${f(h)} 0 ${f(h - r)} L0 ${f(r)} Q0 0 ${f(r)} 0 Z`;
      const inset = h * 0.06;
      return {
        path,
        artwork:
          `<line x1="${f(sx)}" y1="${f(br + 8)}" x2="${f(sx)}" y2="${f(h - br - 8)}" stroke="${p.muted}" stroke-opacity="0.6" stroke-width="2" stroke-dasharray="2 9" stroke-linecap="round"/>` +
          `<rect x="${f(inset)}" y="${f(inset)}" width="${f(sx - inset * 1.6)}" height="${f(h - inset * 2)}" rx="6" fill="none" stroke="${p.accent}" stroke-opacity="0.22" stroke-width="1.2"/>` +
          `<g fill="${p.accent}" fill-opacity="0.35">${Array.from({ length: 9 }, (_, i) => `<rect x="${f(sx + (w - sx) * 0.2 + i * ((w - sx) * 0.07))}" y="${f(h * 0.72)}" width="${f(i % 3 === 0 ? 4 : 2)}" height="${f(h * 0.14)}"/>`).join("")}</g>`,
        description: "Event ticket with perforated stub",
      };
    },
  },
  {
    id: "hexagon",
    label: "Hexagon",
    keywords: ["hex", "hexagon", "honeycomb", "bee", "honey", "molecule", "chemistr", "chemical", "lab", "blockchain", "crypto", "graphene", "geometry"],
    orientation: "landscape",
    build: ({ w, h, p }) => {
      const pts: Array<[number, number]> = [[w * 0.2, 0], [w * 0.8, 0], [w, h / 2], [w * 0.8, h], [w * 0.2, h], [0, h / 2]];
      const inner = pts.map(([x, y]) => [w / 2 + (x - w / 2) * 0.92, h / 2 + (y - h / 2) * 0.9] as [number, number]);
      const cell = h * 0.07;
      const cells: string[] = [];
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3 - row; col++) {
          const cx = w * 0.8 + col * cell * 1.75 + (row % 2) * cell * 0.87 - cell * 2;
          const cy = h * 0.74 + row * cell * 1.5 - cell * 2.2;
          const hex = Array.from({ length: 6 }, (_, k) => {
            const a = (Math.PI / 3) * k + Math.PI / 6;
            return `${f(cx + cell * Math.cos(a))},${f(cy + cell * Math.sin(a))}`;
          }).join(" ");
          cells.push(`<polygon points="${hex}"/>`);
        }
      }
      return {
        path: roundedPolygon(pts, h * 0.06),
        artwork:
          `<path d="${roundedPolygon(inner, h * 0.05)}" fill="none" stroke="${p.accent}" stroke-opacity="0.35" stroke-width="1.5"/>` +
          `<g fill="none" stroke="${p.accent}" stroke-opacity="0.22" stroke-width="1.5">${cells.join("")}</g>`,
        description: "Hexagon with honeycomb detail",
      };
    },
  },
  {
    id: "speech-bubble",
    label: "Speech bubble",
    keywords: ["speech", "bubble", "chat", "talk", "podcast", "communicat", "comms", "translat", "speaker", "coach", "voice", "conversation", "messag", "copywrit"],
    orientation: "landscape",
    build: ({ w, h, p, uid }) => {
      const bh = h * 0.82, r = h * 0.1;
      const path =
        `M${f(r)} 0 L${f(w - r)} 0 Q${f(w)} 0 ${f(w)} ${f(r)} L${f(w)} ${f(bh - r)} Q${f(w)} ${f(bh)} ${f(w - r)} ${f(bh)} ` +
        `L${f(w * 0.3)} ${f(bh)} L${f(w * 0.17)} ${f(h)} L${f(w * 0.19)} ${f(bh)} L${f(r)} ${f(bh)} Q0 ${f(bh)} 0 ${f(bh - r)} L0 ${f(r)} Q0 0 ${f(r)} 0 Z`;
      return {
        path,
        artwork:
          `<defs>${sheen(`sh-${uid}`)}</defs><rect x="0" y="0" width="${f(w)}" height="${f(bh)}" fill="url(#sh-${uid})"/>` +
          `<g fill="${p.accent}" fill-opacity="0.45">${[0, 1, 2].map((i) => `<circle cx="${f(w * 0.86 + i * h * 0.05)}" cy="${f(bh * 0.18)}" r="${f(h * 0.012)}"/>`).join("")}</g>`,
        description: "Speech bubble",
      };
    },
  },
  {
    id: "polaroid",
    label: "Polaroid",
    keywords: ["polaroid", "photo", "photograph", "camera", "instant", "snapshot", "film photo", "portrait studio"],
    orientation: "portrait",
    build: ({ w, h, p, uid }) => {
      const m = w * 0.07, win = w - m * 2;
      return {
        path: roundedRect(0, 0, w, h, w * 0.02),
        artwork:
          `<defs><linearGradient id="ph-${uid}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(p.surface, p.accent, 0.35)}"/><stop offset="1" stop-color="${mix(p.background, p.accent2 ?? p.accent, 0.25)}"/></linearGradient>${sheen(`sh-${uid}`)}</defs>` +
          `<rect x="${f(m)}" y="${f(m)}" width="${f(win)}" height="${f(win)}" rx="2" fill="url(#ph-${uid})" fill-opacity="0.5"/>` +
          `<rect x="${f(m)}" y="${f(m)}" width="${f(win)}" height="${f(win)}" rx="2" fill="url(#sh-${uid})"/>` +
          `<rect x="${f(m)}" y="${f(m)}" width="${f(win)}" height="${f(win)}" rx="2" fill="none" stroke="${p.ink}" stroke-opacity="0.08"/>`,
        description: "Instant photo with print border",
      };
    },
  },
  {
    id: "cloud",
    label: "Cloud",
    keywords: ["cloud", "saas", "sky", "weather", "hosting", "devops", "dream", "serverless", "aviation", "drone"],
    orientation: "landscape",
    build: ({ w, h, p, uid }) => ({
      path: unitPath(CLOUD, w, h),
      artwork:
        `<defs><radialGradient id="cl-${uid}" cx="0.5" cy="0.2" r="0.8"><stop offset="0" stop-color="#ffffff" stop-opacity="0.18"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>` +
        `<path d="${unitPath(CLOUD, w, h)}" fill="url(#cl-${uid})"/>` +
        `<path d="${insetPath(CLOUD, w, h, 0.92)}" fill="none" stroke="${p.accent}" stroke-opacity="0.25" stroke-width="1.5"/>`,
      description: "Soft cloud silhouette",
    }),
  },
];

function hashId(s: string): string {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  return (x >>> 0).toString(36).slice(0, 6);
}

/** Find built-in shapes whose keywords appear in the text (best first). */
export function matchBuiltinShapes(text: string): BuiltinShape[] {
  const t = ` ${text.toLowerCase()} `;
  return BUILTIN_SHAPES.map((s) => ({
    s,
    score: s.keywords.reduce((acc, k) => acc + (t.includes(k) ? (k === s.id || t.includes(` ${k}`) ? 3 : 1) : 0), 0),
  }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.s);
}

export function buildBuiltinShape(
  shape: BuiltinShape,
  palette: CardPalette,
  orientation: Orientation = shape.orientation,
): CustomShape {
  const { w, h } = customViewBox(orientation);
  const uid = hashId(`${shape.id}${palette.background}${palette.accent}${orientation}`);
  const out = shape.build({ w, h, p: palette, uid });
  const art = sanitizeSvg(out.artwork, { maxLength: 40000, box: { w, h } });
  return { path: out.path, artwork: art ? artworkToPalette(art, palette) : art, description: out.description, viewBox: { w, h } };
}
