/**
 * Moving card backgrounds: the list of families, validation, and the helpers that keep text
 * readable on top of them. Pure functions, shared by the extractor (server), the card renderer
 * and the tests. The drawing itself lives in src/components/card/motion/.
 */
import { getTypography } from "./catalog";
import { contrast, hexToRgb, luminance, mix, toneOf } from "./client/color";
import { contactLines, isMeasured, logoMark, textWidth } from "@/components/card/fit";
import { placeFront } from "@/components/card/place";
import type { BackgroundMotion, CardBackground, CardPalette, CardSpec, MotionFamily, SiteBackdrop } from "./types";

/** Website backgrounds the extractor is less sure about than this are ignored. */
export const MIN_BACKDROP_CONFIDENCE = 0.5;

export interface MotionFamilyDef {
  id: MotionFamily;
  label: string;
  /** Seconds for one seamless loop at speed 1. */
  loop: number;
  /** Paints its own ground. The others are drawn over the card's normal background. */
  opaque: boolean;
  /** Drawn on a canvas; the others are CSS animations. */
  canvas: boolean;
}

export const MOTION_FAMILIES: Record<MotionFamily, MotionFamilyDef> = {
  /** Colours melting into each other, like a fluid gradient shader. */
  blend: { id: "blend", label: "Flowing colour", loop: 36, opaque: true, canvas: true },
  /** A folded sheet of silk turning slowly at one side of the card. */
  ribbons: { id: "ribbons", label: "Silk ribbons", loop: 32, opaque: true, canvas: true },
  /** Brush strokes following a swirling field, with lights that turn and twinkle. */
  strokes: { id: "strokes", label: "Brush strokes", loop: 60, opaque: true, canvas: true },
  /** Hairlines gathering into one line, with short dashes travelling along them. */
  streams: { id: "streams", label: "Streams", loop: 60, opaque: false, canvas: true },
  /** Soft separate glows drifting over a plain ground. */
  blobs: { id: "blobs", label: "Drifting glows", loop: 44, opaque: true, canvas: true },
  /** Points of light that drift and twinkle. */
  particles: { id: "particles", label: "Particles", loop: 60, opaque: false, canvas: true },
  /** Layered wave lines. */
  waves: { id: "waves", label: "Waves", loop: 30, opaque: false, canvas: true },
  /** A gradient or pattern sliding across. */
  pan: { id: "pan", label: "Sliding gradient", loop: 24, opaque: true, canvas: false },
  /** A picture slowly growing and drifting. */
  zoom: { id: "zoom", label: "Slow zoom", loop: 40, opaque: true, canvas: false },
  /** Film grain that flickers. */
  grain: { id: "grain", label: "Film grain", loop: 1.2, opaque: false, canvas: false },
};

const FAMILY_IDS = Object.keys(MOTION_FAMILIES) as MotionFamily[];
const HEX = /^#[0-9a-f]{6}$/i;

const within = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v)) * 1000) / 1000 : fallback;

/** Repairs a motion description from storage, a request or a model. Undefined when it names no known family. */
export function cleanMotion(value: unknown): BackgroundMotion | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  if (typeof v.family !== "string" || !FAMILY_IDS.includes(v.family as MotionFamily)) return undefined;
  const direction = within(v.direction, -3600, 3600, 90);
  const colors = Array.isArray(v.colors) ? v.colors.filter((c): c is string => typeof c === "string" && HEX.test(c)).slice(0, 9).map((c) => c.toLowerCase()) : [];
  return {
    family: v.family as MotionFamily,
    speed: within(v.speed, 0.25, 2, 1),
    density: within(v.density, 0, 1, 0.5),
    scale: within(v.scale, 0.5, 2, 1),
    direction: ((direction % 360) + 360) % 360,
    seed: Math.floor(within(v.seed, 0, 2147483647, 1)),
    ...(v.off === true ? { off: true } : {}),
    ...(colors.length ? { colors } : {}),
  };
}

/** Same text, same number: used to give a site its own, repeatable composition. */
export function seedFrom(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) % 2147483647;
}

/** Colours the moving parts are painted with. */
export function motionColors(bg: CardBackground, palette: CardPalette): string[] {
  const m = bg.motion;
  if (m?.colors?.length) return m.colors;
  const line = m && !MOTION_FAMILIES[m.family].opaque;
  if (line) return [palette.accent];
  const own = (bg.colors ?? []).filter((c) => HEX.test(c));
  return own.length > 1 ? own : [...own, palette.accent, palette.accent2 ?? mix(palette.accent, palette.background, 0.45), palette.surface];
}

/**
 * How strongly the ground has to cover a moving colour behind text so that text stays readable
 * whichever colour drifts under it. 0 = not at all, 1 = completely.
 */
export function quietStrength(inks: string[], ground: string, colors: string[], target = 4.6): number {
  let need = 0;
  for (const ink of inks) {
    // Text that is weak on the plain card cannot be asked to do better than there.
    const goal = Math.min(target, contrast(ink, ground) * 0.96);
    for (const c of colors) {
      let lo = 0, hi = 1;
      if (contrast(ink, c) >= goal) continue;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (contrast(ink, mix(c, ground, mid)) >= goal) hi = mid;
        else lo = mid;
      }
      need = Math.max(need, hi);
    }
  }
  return Math.round(need * 1000) / 1000;
}

/** Colours that have to be told from the scene: the words, and a one-colour logo that keeps its own. */
export function inksOn(spec: CardSpec): string[] {
  const { ink, muted, background } = spec.palette, mark = logoMark(spec.content), mono = mark?.flat ? undefined : mark?.mono;
  return [ink, muted, ...(mono && contrast(mono, background) >= 3 ? [mono] : [])];
}

type Zone = [x: number, y: number, w: number, h: number];

/**
 * Where a card's text really sits, in % of the card. Movement calms down inside, and only there,
 * so a short name leaves more of the moving picture visible.
 */
export function quietZones(spec: CardSpec, layout: string, size: { wMm: number; hMm: number }, side: "front" | "back"): Zone[] {
  if (side === "back") return [[20, 10, 60, 80]];
  if (isMeasured(spec)) return wordZones(spec, size);
  const { wMm, hMm } = size;
  const s = Math.max(0.6, Math.min(1.08, Math.min(wMm, hMm) / 54)), em = 2.35 * s;
  const type = getTypography(spec.typography), c = spec.content;
  const pct = (mm: number) => Math.min(100, (mm / wMm) * 100);
  const wide = (text: string | undefined, em1: number, font: string = type.body, extra = {}) => (text ? textWidth(text, { font, size: em * em1, ...extra }) : 0);
  const lines = contactLines(c).slice(0, 4);
  const label = { tracking: type.uppercaseLabels ? 0.14 : 0.02, upper: type.uppercaseLabels };
  const name = (em1: number) => Math.min(wide(c.name, em1, type.display, { tracking: type.displayTracking }), wMm * 0.86);
  const role = Math.min(wMm * 0.86, wide([c.title, c.company].filter(Boolean).join(" · "), type.uppercaseLabels ? 0.88 : 0.98, type.body, label));
  const contact = Math.max(0, ...lines.map((l) => Math.min(wMm * 0.86, wide(l, 0.92))));
  const pad = 5.6 * s;
  const bottomRight: Zone[] = contact ? [[100 - pct(pad + contact + 1), 72, pct(pad + contact + 1), 28]] : [];
  const topRight: Zone[] = contact ? [[100 - pct(pad + contact + 1), 0, pct(pad + contact + 1), 36]] : [];
  const left = (em1: number, start = 0): Zone => [pct(start), 0, pct(pad + Math.max(name(em1), role, contact) + 1), 100];
  const portrait = hMm > wMm * 1.1;
  if (portrait && !["centered", "badge"].includes(layout)) return [[0, 22, 100, 78], [0, 0, 60, 22]];
  switch (layout) {
    case "classic": return [c.tagline ? [0, 0, 100, 100] : left(1.9)];
    case "monogram": return [left(1.5)];
    case "sidebar": return [left(1.75, 10.5 * s)];
    case "split": return [[36, 8, Math.min(64, pct(pad + Math.max(name(1.7), role, contact) + 1)), 84]];
    case "corner": return [[0, 0, pct(pad + Math.max(name(1.55), role) + 1), 38], ...bottomRight];
    case "stacked": return [[0, 58, pct(pad + Math.max(name(3), role) + 1), 42], ...topRight, [0, 0, 36, 24]];
    default: {
      const w = Math.min(92, pct(Math.max(name(2.15), role, Math.min(wMm * 0.8, lines.reduce((a, l) => a + wide(l, 0.92) + 2, 0))) + 5));
      return [[50 - w / 2, layout === "badge" ? 6 : 16, w, layout === "badge" ? 88 : 68]];
    }
  }
}

/** The same for cards with measured text: the boxes of the words and the logo, close ones joined into one calm area. */
function wordZones(spec: CardSpec, { wMm, hMm }: { wMm: number; hMm: number }): Zone[] {
  const room = 2.2;
  const zones: Array<[number, number, number, number]> = [];
  for (const { box, panel } of placeFront(spec).parts) {
    if (panel) continue;
    let z: [number, number, number, number] = [box.x - room, box.y - room, box.x + box.w + room, box.y + box.h + room];
    for (let i = zones.length - 1; i >= 0; i--) {
      const o = zones[i];
      if (z[0] > o[2] || o[0] > z[2] || z[1] > o[3] || o[1] > z[3]) continue;
      z = [Math.min(z[0], o[0]), Math.min(z[1], o[1]), Math.max(z[2], o[2]), Math.max(z[3], o[3])];
      zones.splice(i, 1);
      i = zones.length;
    }
    zones.push(z);
  }
  return zones.map(([x0, y0, x1, y1]) => [(x0 / wMm) * 100, (y0 / hMm) * 100, ((x1 - x0) / wMm) * 100, ((y1 - y0) / hMm) * 100]);
}

/** Intensity at which the renderer's even wash covers a picture by `need`: at its thinnest it is 0.72 - 0.4 x intensity strong. */
export const pictureIntensity = (need: number) => Math.min(1, Math.max(0.15, (0.72 - need) / 0.4));
/** The strongest wash there is: no design goes below an intensity of 0.15. */
export const MAX_WASH = 0.66;

/**
 * Turns what the extractor saw behind a site's headline into a card background. The palette's
 * background should be `backdrop.base`; pass the text colours so a picture gets a strong enough
 * wash. Below 0.5 confidence the backdrop is a guess and null is returned.
 */
export function backdropToBackground(backdrop: SiteBackdrop | undefined, text: { ink: string; muted?: string }, seedText = ""): CardBackground | null {
  if (!backdrop || backdrop.confidence < MIN_BACKDROP_CONFIDENCE) return null;
  const colors = backdrop.colors.filter((c) => HEX.test(c)).slice(0, 5);
  let motion = cleanMotion(backdrop.motion);
  // A slow zoom needs its picture, a sliding gradient needs something to slide.
  if (motion?.family === "zoom" && !backdrop.imageUrl) motion = undefined;
  if (motion?.family === "pan" && colors.length < 2 && !backdrop.pattern) motion = undefined;
  if (motion && seedText) motion = { ...motion, seed: seedFrom(seedText) };
  const moving = motion ? { motion } : {};
  const need = quietStrength([text.ink, ...(text.muted ? [text.muted] : [])], backdrop.base, colors);
  switch (backdrop.kind) {
    case "image":
      if (!backdrop.imageUrl) break;
      return { effect: "image", intensity: backdrop.soft ? 1 : Math.max(0.3, pictureIntensity(need)), colors, imageUrl: backdrop.imageUrl, imageTone: toneOf(backdrop.base), ...(backdrop.soft ? { soft: backdrop.soft } : {}), ...moving };
    case "linear":
      return { effect: "soft-gradient", intensity: 0.8, colors, ...(backdrop.angle !== undefined ? { angle: backdrop.angle } : {}), ...moving };
    case "mesh":
      return { effect: "mesh", intensity: 0.7, colors, ...moving };
    case "pattern": {
      const effect = backdrop.pattern === "dots" ? "dot-matrix" : backdrop.pattern === "waves" ? "waves" : backdrop.pattern === "grain" ? "grain" : "grid";
      return { effect, intensity: 0.35, colors, ...moving };
    }
  }
  return { effect: backdrop.pattern === "grain" ? "grain" : "solid", intensity: 0.3, colors, ...moving };
}

/** Lightest and darkest first: painters use it to tell body colours from highlights. */
export const byLight = (colors: string[]) => [...colors].sort((a, b) => luminance(a) - luminance(b));

/** Mix along a list of colours, t in 0..1, as [r, g, b]. */
export function ramp(colors: string[], t: number): [number, number, number] {
  if (colors.length === 1) return hexToRgb(colors[0]);
  const x = Math.min(0.99999, Math.max(0, t)) * (colors.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = hexToRgb(colors[i]), b = hexToRgb(colors[i + 1]);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
