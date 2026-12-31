/** Small choices about a card's face that the screen and the print version must make alike. */
import { getFont, getTypography } from "@/lib/catalog";
import { contrast, isDark, isNeutral, mix, readableOn } from "@/lib/client/color";
import type { CardPalette, CardSpec } from "@/lib/types";
import type { Ink } from "./motifs";

/** How a company's name is set. One with a logo needs no ornament of ours beside it. */
export type WordmarkFace = "serif" | "plain" | "bar" | "square" | "ring";
export const wordmarkFace = (typography: string, hasLogo: boolean): WordmarkFace =>
  getFont(getTypography(typography).display).category === "serif" ? "serif" : hasLogo ? "plain" : ({ swiss: "plain", geometric: "bar", technical: "square", engineer: "square", avant: "plain", futurist: "bar" } as Record<string, WordmarkFace>)[typography] ?? "ring";

/** Ink on the accent panel. Initials are large, so white may stay on mid-tones where it looks better than black. */
export const onAccentInk = (p: CardPalette) =>
  contrast("#ffffff", p.accent) >= 3 ? "#ffffff" : contrast(p.background, p.accent) >= 4.5 ? p.background : readableOn(p.accent, p.background, p.ink, "#0b0b0d");

/** Colours for a drawing on `g`, each checked against what lies behind it. */
export function drawingInks(g: string, a: string, second?: string | null): Ink {
  const seen = (c: string) => contrast(c, g) >= 1.4 && contrast(c, a) >= 1.25;
  const b = second && seen(second) ? second : [mix(a, g, 0.45), mix(a, isDark(g) ? "#ffffff" : "#000000", 0.35), a].find(seen) ?? a;
  return { a, b, g, d: contrast(g, a) >= 1.9 ? g : isDark(a) ? "#ffffff" : "#17171a" };
}

/** Colours of a large graphic: accent and second colour. Where the accent is just the text colour again, the second colour leads. */
export function graphicInks(p: CardPalette): Ink {
  if ((contrast(p.accent, p.ink) >= 1.35 || !isNeutral(p.accent)) && contrast(p.accent, p.background) >= 1.5) return drawingInks(p.background, p.accent, p.accent2);
  if (p.accent2 && !isDark(p.background) && contrast(p.accent2, p.background) >= 2) return drawingInks(p.background, p.accent2, mix(p.background, "#ffffff", 0.55));
  return drawingInks(p.background, mix(p.background, p.ink, 0.42), p.accent2);
}

/** Colours of a graphic drawn on the accent panel. */
export const panelInks = (p: CardPalette): Ink => drawingInks(p.accent, contrast(p.background, p.accent) >= 3 ? p.background : onAccentInk(p), p.accent2);

/** Colour of the second line of a two-line headline, or null when it is the same as the first. */
export function secondInk(spec: CardSpec): string | null {
  const { palette: p, background: bg, finish } = spec;
  const grounds = [p.background, ...(["mesh", "soft-gradient"].includes(bg.effect) ? bg.colors ?? [] : [])];
  return finish !== "foil" && grounds.every((q) => contrast(p.accent, q) >= 3) && contrast(p.accent, p.ink) >= 1.25 ? p.accent : null;
}

/** Colour of the marquee's cut-off word. */
export const wordInk = (p: CardPalette) => (contrast(p.accent, p.background) >= 1.6 && contrast(p.accent, p.ink) >= 1.35 ? p.accent : mix(p.background, p.ink, 0.28));

/** The badge's disc: the pure accent, deepened until white initials read on it. */
export function discInk(p: CardPalette): string {
  let disc = p.accent;
  for (let t = 0.06; onAccentInk(p) === "#ffffff" && contrast("#ffffff", disc) < 4.5 && t < 0.6; t += 0.06) disc = mix(p.accent, "#000000", t);
  return disc;
}

/** Colour of a one-colour symbol pressed large into the card. */
export const giantInk = (p: CardPalette) => (contrast(p.accent, p.background) >= 1.6 && (contrast(p.accent, p.ink) >= 1.6 || isDark(p.background)) ? p.accent : mix(p.background, p.ink, 0.2));
