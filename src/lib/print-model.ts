/** What a print face is made of, and the rules every print face keeps: ink on paper, logos on a ground they show on. */
import { contrast, isNeutral, luminance, mix, readableOn } from "./client/color";
import type { LogoInk } from "./logo-ink";
import type { Rect } from "./print-shape";
import type { MotifId } from "./types";

export interface PrintShape {
  d: string;
  fill?: string;
  stroke?: string;
  /** Line width in mm. */
  width?: number;
  /** Only the part inside this box prints. */
  clip?: Rect;
}

export interface PrintText {
  text: string;
  /** `word`: letters cut by the lower edge on purpose. */
  role: "name" | "title" | "contact" | "mark" | "tagline" | "note" | "company" | "word";
  x: number;
  /** Baseline. */
  y: number;
  anchor: "start" | "middle" | "end";
  /** Font size in mm (1 pt = 0.3528 mm). */
  size: number;
  font: "display" | "body";
  weight: number;
  /** Letter-spacing in em. */
  tracking: number;
  color: string;
  /** What it is printed on. */
  on: string;
  /** Estimated box, used to keep decoration away. */
  box: Rect;
}

export interface PrintImage { href: string; kind: "logo" | "photo" | "portrait"; box: Rect; fit: "contain" | "cover"; align: "left" | "center" | "right"; round?: boolean; /** Where the whole picture goes when only a part of it is visible (`box`). */ whole?: Rect; /** Print a one-colour logo in this colour. */ paint?: string; /** A shadow drawn into it prints as dirt and is left out. */ shadow?: boolean; /** Its own width in pixels, when so few that their steps would show: the edge is redrawn. */ pixels?: number; /** The card's colour laid over a photo, 0..1, as on screen. */ wash?: { color: string; opacity: number } }

/** A drawing of the trade (see components/card/motifs.tsx), always flat fills and lines. */
export interface PrintDrawing {
  id: Exclude<MotifId, "logo">;
  /** Where it is drawn, bleed included, and the part of that which is on the card. */
  box: Rect;
  clip: Rect;
  l: boolean;
  t: boolean;
  mirror: boolean;
  a: string;
  b: string;
  g: string;
  d: string;
}

export interface PrintModel {
  w: number;
  h: number;
  /** Outline of the card in mm. */
  outline: string;
  /** Extra white around a straight-edged card is allowed (bleed). */
  straight: boolean;
  paper: string;
  shapes: PrintShape[];
  images: PrintImage[];
  texts: PrintText[];
  drawing?: PrintDrawing;
  /** Always dark modules on white, `box` includes the empty margin scanners need. */
  qr?: { box: Rect; code: Rect };
  /** Drawn artwork of a custom shape, only what stays clear of the words. */
  art?: { markup: string; box: { w: number; h: number } };
  /** End of a text that was too long for the side. */
  cut: string[];
}

export const PT = 0.3528;
/** Smallest print type, 6.5 pt. */
export const MIN_TYPE = 6.5 * PT;
export const MIN_LINE = 0.2;
export const r2 = (n: number) => Math.round(n * 100) / 100;

/** `color` pushed towards black or white until it reads at `min` : 1 on `on`. */
export function inkFor(color: string, on: string, min: number): string {
  if (contrast(color, on) >= min) return color;
  const end = luminance(on) > 0.35 ? "#000000" : "#ffffff";
  for (let t = 0.1; t < 1; t += 0.1) if (contrast(mix(color, end, t), on) >= min) return mix(color, end, t);
  return end;
}

export const rectPath = (r: Rect) => `M${r2(r.x)} ${r2(r.y)}h${r2(r.w)}v${r2(r.h)}h${r2(-r.w)}z`;
export const disc = (x: number, y: number, r: number) => `M${r2(x - r)} ${r2(y)}a${r2(r)} ${r2(r)} 0 1 0 ${r2(2 * r)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-2 * r)} 0z`;

/** Ink of an accent panel. A pale one on a dark card would leave white paper only, so the card's own colour takes it, unless a logo needs the pale one. */
export const panelInk = (accent: string, ground: string, paper: string, logo: LogoInk | null, hasLogo: boolean) =>
  luminance(ground) < 0.6 && contrast(accent, paper) < 1.6 && (!hasLogo || (!!logo?.mono && !logo.opaque)) ? ground : accent;

/** Share of a logo that can be told from `ground` (3:1). */
export const visible = (logo: LogoInk, ground: string) => logo.colors.reduce((n, x) => n + (contrast(x.hex, ground) >= 3 ? x.share : 0), 0);

/** The ground a logo is printed on, starting from the one it had, and a new colour if it needs one. `screen` is the ink it has there on screen. */
export function logoOn(logo: LogoInk | null, grounds: string[], inks: string[], screen?: string): { ground: string; paint?: string } {
  const [ground] = grounds;
  if (!logo || logo.opaque) return { ground };
  if (screen && logo.mono && isNeutral(logo.mono) && contrast(screen, ground) >= 3) return { ground, paint: screen };
  // A black or white mark follows the text, as on screen; a brand colour stays while it can be seen.
  const follow = logo.mono && isNeutral(logo.mono) && contrast(inks[0], ground) > contrast(logo.mono, ground) + 0.5;
  if (logo.mono) return contrast(logo.mono, ground) >= 3 && !follow ? { ground } : { ground, paint: inks.find((x) => contrast(x, ground) >= 4.5) ?? readableOn(ground, "#0b0b0d", "#ffffff") };
  const best = [...new Set(grounds)].map((g) => ({ g, v: visible(logo, g) })).reduce((a, b) => (b.v > a.v + 0.15 ? b : a));
  return { ground: best.g };
}

