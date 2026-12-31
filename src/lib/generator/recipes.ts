/**
 * Design recipes: hand-tuned combinations of layout, type, surface and finish that are known to
 * work together. Both the offline designer and the AI path build cards from them (design.ts);
 * the AI only says which recipe, colour, tone and words suit the person.
 *
 * Palettes are derived from one or two brand colours with fixed tonal steps and contrast rules.
 */
import type { AnimationId, EffectId, FinishId, LayoutId, TypographyId } from "../catalog";
import type { CardBackground, CardPalette } from "../types";
import { contrast, ensureContrast, hexToHsl, hslToHex, mix } from "./color";

export type Tone = "light" | "dark" | "bold";

export interface Recipe {
  id: string;
  label: string;
  /** One line for the model: the look and who it suits. */
  look: string;
  layouts: LayoutId[];
  typography: TypographyId[];
  effect: EffectId;
  intensity: number;
  finish: FinishId;
  animation: AnimationId;
  /** Rounded wallet-card format instead of a square-cornered business card. */
  soft: boolean;
  tones: Tone[];
  /** Neutral base the light/dark background leans toward (keeps "paper" recipes warm, tech cool). */
  lightBase?: string;
  darkBase?: string;
  /** Keep the dark base free of the brand's tint. */
  metal?: boolean;
}

export const RECIPES: Recipe[] = [
  { id: "editorial", label: "Editorial", look: "elegant high-contrast serif name, airy, cotton paper; writers, consultants, photographers, architects", layouts: ["stacked", "headline", "ledger", "centered", "classic"], typography: ["editorial", "classic-serif", "swiss"], effect: "paper", intensity: 0.3, finish: "matte", animation: "tilt", soft: false, tones: ["light", "dark"], lightBase: "#f4efe6", darkBase: "#141210" },
  { id: "swiss", label: "Swiss", look: "big confident grotesk name, strict alignment, flat colour, nothing extra; tech, product, finance, corporate", layouts: ["stacked", "ledger", "headline", "marquee", "band", "classic", "centered", "sidebar"], typography: ["swiss", "geometric", "modern-humanist"], effect: "solid", intensity: 0.3, finish: "matte", animation: "tilt", soft: false, tones: ["light", "dark", "bold"], lightBase: "#f5f5f3", darkBase: "#111214" },
  { id: "engineer", label: "Blueprint Mono", look: "monospaced details, strict columns; developers, data, security, engineering", layouts: ["ledger", "classic", "band", "sidebar", "stacked"], typography: ["technical", "engineer"], effect: "solid", intensity: 0.3, finish: "matte", animation: "tilt", soft: false, tones: ["dark", "light"], lightBase: "#f2f3f1", darkBase: "#0f1214" },
  { id: "blueprint", label: "Drawing Board", look: "fine drafting grid at the edge of the sheet, clean geometric type; architects, interiors, makers of spaces", layouts: ["stacked", "ledger", "classic"], typography: ["geometric", "classic-serif"], effect: "grid", intensity: 0.45, finish: "matte", animation: "tilt", soft: false, tones: ["bold", "light", "dark"], lightBase: "#f3f2ee", darkBase: "#131517" },
  { id: "noir-luxe", label: "Noir", look: "Didone name in metallic foil on near-black; luxury property, jewellery, fine dining, private clients", layouts: ["frame", "centered", "stacked", "monogram"], typography: ["luxe"], effect: "soft-gradient", intensity: 0.35, finish: "foil", animation: "parallax", soft: true, tones: ["dark"], darkBase: "#0c0c0e" },
  { id: "heritage", label: "Letterpress", look: "traditional book serif pressed into cotton paper; law, accounting, banking, academia, established firms", layouts: ["frame", "centered", "ledger", "classic", "stacked"], typography: ["classic-serif"], effect: "paper", intensity: 0.25, finish: "emboss", animation: "tilt", soft: false, tones: ["light", "dark"], lightBase: "#f3efe6", darkBase: "#121417" },
  { id: "craft", label: "Workshop", look: "warm characterful soft serif, colour panel, light grain; food, coffee, bakeries, makers", layouts: ["split", "stacked", "marquee", "band", "frame", "centered"], typography: ["soft-serif"], effect: "grain", intensity: 0.25, finish: "matte", animation: "tilt", soft: false, tones: ["light", "bold"], lightBase: "#f3ece1" },
  { id: "calm", label: "Daylight", look: "rounded humanist sans, lots of air, a breath of colour; healthcare, dentists, therapy, wellness, families", layouts: ["centered", "band", "classic", "split", "stacked"], typography: ["modern-humanist"], effect: "soft-gradient", intensity: 0.3, finish: "matte", animation: "float", soft: true, tones: ["light"], lightBase: "#f7f7f4" },
  { id: "badge", label: "Name Badge", look: "initials in a friendly ring above the name; healthcare, children, community, personal services", layouts: ["badge", "centered"], typography: ["modern-humanist", "soft-serif"], effect: "soft-gradient", intensity: 0.3, finish: "matte", animation: "float", soft: true, tones: ["light", "bold"], lightBase: "#f7f5f1" },
  { id: "poster", label: "Poster", look: "oversized expressive name on one bold flat colour; creative studios, events, music, loud personal brands", layouts: ["headline", "marquee", "stacked", "split"], typography: ["avant", "geometric", "futurist", "soft-serif"], effect: "solid", intensity: 0.3, finish: "matte", animation: "tilt", soft: false, tones: ["bold", "dark"], darkBase: "#101010" },
  { id: "monogram", label: "Monogram", look: "large initials as the artwork, quiet details beside them; advisors, artists, founders, personal brands", layouts: ["monogram", "split"], typography: ["luxe", "geometric", "swiss", "classic-serif"], effect: "soft-gradient", intensity: 0.3, finish: "foil", animation: "tilt", soft: true, tones: ["dark", "light", "bold"], lightBase: "#f3f0ea", darkBase: "#101012" },
  { id: "titanium", label: "Titanium", look: "brushed dark metal, crisp grotesk; executives, premium tech, automotive, engineering", layouts: ["ledger", "classic", "stacked", "centered"], typography: ["swiss", "technical"], effect: "titanium", intensity: 0.3, finish: "matte", animation: "tilt", soft: true, tones: ["dark"], darkBase: "#16171a", metal: true },
  { id: "pearl", label: "Pearl", look: "barely-there pearl sheen, delicate serif, centred; beauty, weddings, florists, fashion", layouts: ["frame", "centered", "stacked"], typography: ["editorial", "luxe"], effect: "pearl", intensity: 0.3, finish: "matte", animation: "float", soft: true, tones: ["light"], lightBase: "#f8f3ef" },
  { id: "glow", label: "Glow", look: "soft blended colour light, modern geometric sans; startups, apps, marketing, creators, events", layouts: ["headline", "stacked", "centered", "classic"], typography: ["geometric", "modern-humanist"], effect: "mesh", intensity: 0.7, finish: "matte", animation: "tilt", soft: true, tones: ["dark", "bold", "light"], darkBase: "#0d0b14", lightBase: "#f6f4f8" },
  { id: "aurora", label: "Aurora", look: "slow drifting light over near-black, wide display type; music, gaming, nightlife, motion and film", layouts: ["headline", "stacked", "centered"], typography: ["futurist", "avant"], effect: "aurora", intensity: 0.5, finish: "matte", animation: "tilt", soft: true, tones: ["dark"], darkBase: "#0a0a12" },
  { id: "studio", label: "Colour Panel", look: "solid colour panel with the logo or initials, clean sans details; agencies, real estate, small businesses, trades", layouts: ["split", "band", "sidebar"], typography: ["geometric", "swiss", "modern-humanist"], effect: "solid", intensity: 0.3, finish: "matte", animation: "tilt", soft: false, tones: ["light", "dark"], lightBase: "#f6f5f2", darkBase: "#121314" },
  { id: "marble", label: "Marble", look: "soft veined stone at the edges, classic serif; law, interiors, luxury property, galleries", layouts: ["frame", "centered", "stacked"], typography: ["classic-serif", "luxe"], effect: "marble", intensity: 0.3, finish: "matte", animation: "tilt", soft: false, tones: ["light", "dark"], lightBase: "#f2f0ec", darkBase: "#131313" },
  { id: "contour", label: "Contour", look: "map contour lines fading away from the text; outdoors, travel, landscape, surveying", layouts: ["stacked", "classic", "centered"], typography: ["soft-serif", "geometric"], effect: "topographic", intensity: 0.3, finish: "matte", animation: "tilt", soft: false, tones: ["bold", "light", "dark"], lightBase: "#f2f1ea", darkBase: "#111512" },
];

export const RECIPE_BY_ID = new Map(RECIPES.map((r) => [r.id, r]));

/** Recipes that would look frivolous on a lawyer's or accountant's card. */
export const PLAYFUL_RECIPES = new Set(["poster", "glow", "aurora", "craft", "badge", "contour", "pearl", "calm"]);

/* --------------------------------- palette -------------------------------- */

/** Move `fg` toward white or black, whichever it already leans to against `bg`, until it reads. */
export function strengthen(fg: string, bg: string, min: number): string {
  if (contrast(fg, bg) >= min) return fg;
  const lighter = contrast("#ffffff", bg) >= contrast(fg, "#ffffff") && contrast("#ffffff", bg) >= Math.min(min, 4.5);
  const pole = lighter ? "#ffffff" : "#0b0b0c";
  for (let t = 0.1; t <= 1; t += 0.1) {
    const c = mix(fg, pole, t);
    if (contrast(c, bg) >= min) return c;
  }
  return contrast(pole, bg) >= 4.5 ? pole : contrast("#ffffff", bg) > contrast("#0b0b0c", bg) ? "#ffffff" : "#0b0b0c";
}

/**
 * A brand colour as a full card field. Mid-tone colours are deepened slightly so white type
 * reaches 4.5:1, because white on a brand colour looks intended and black on orange rarely does.
 */
export function fieldColor(brand: string): { background: string; ink: string } {
  const { h, s } = hexToHsl(brand);
  if (contrast("#ffffff", brand) >= 3) {
    let bg = brand;
    // Shaded with black: less lightness alone would make a soft coral a hard red.
    for (let d = 0; d <= 0.24 && contrast("#ffffff", bg) < 4.7; d += 0.01) bg = mix(brand, "#000000", d);
    if (contrast("#ffffff", bg) >= 4.5) return { background: bg, ink: "#ffffff" };
  }
  return { background: brand, ink: strengthen(hslToHex({ h, s: Math.min(s, 0.5), l: 0.1 }), brand, 7) };
}

/**
 * Build a full palette from one brand colour (plus an optional second) and a tone.
 * Backgrounds are tinted neutrals leaning toward the recipe's base, so a brand colour reads as an
 * accent on a calm field; "bold" puts the brand colour itself on the whole card.
 */
export function buildPalette(base: { lightBase?: string; darkBase?: string; metal?: boolean }, tone: Tone, brand: string, second?: string | null): CardPalette {
  const { h, s } = hexToHsl(brand);
  const tint = Math.min(s, 0.3);
  if (tone === "bold") {
    const { background, ink } = fieldColor(brand);
    const light = ink === "#ffffff";
    return {
      background,
      surface: mix(background, light ? "#000000" : "#ffffff", 0.12),
      ink,
      muted: strengthen(mix(ink, background, 0.12), background, 4.5),
      accent: second && contrast(second, background) >= 3.5 ? second : mix(ink, background, 0.06),
      accent2: second ?? mix(background, "#000000", 0.25),
    };
  }
  if (tone === "dark") {
    // Metal has the colour of metal: a brown or red tint makes it look like wood grain.
    if (base.metal) return { ...buildPalette({ darkBase: base.darkBase }, tone, brand, second), background: base.darkBase ?? "#16171a", surface: "#24272c", ink: "#f3f4f5", muted: "#b9bdc3" };
    const field = hslToHex({ h, s: Math.min(tint, 0.28), l: 0.08 });
    const background = base.darkBase ? mix(base.darkBase, field, 0.55) : field;
    return {
      background,
      surface: mix(mix(background, "#ffffff", 0.05), brand, 0.1),
      ink: ensureContrast(hslToHex({ h, s: Math.min(tint, 0.12), l: 0.95 }), background, 7),
      muted: ensureContrast(hslToHex({ h, s: Math.min(tint, 0.1), l: 0.72 }), background, 6),
      accent: ensureContrast(second && contrast(second, background) >= 5 && contrast(brand, background) < 3 ? second : brand, background, 4),
      accent2: second ? ensureContrast(second, background, 2) : hslToHex({ h, s, l: 0.28 }),
    };
  }
  const field = hslToHex({ h, s: Math.min(tint, 0.25), l: 0.955 });
  const background = base.lightBase ? mix(base.lightBase, field, 0.35) : field;
  return {
    background,
    surface: mix(background, brand, 0.12),
    ink: ensureContrast(hslToHex({ h, s: Math.min(tint, 0.25), l: 0.11 }), background, 7),
    muted: ensureContrast(hslToHex({ h, s: Math.min(tint, 0.14), l: 0.36 }), background, 5.5),
    accent: ensureContrast(brand, background, 3),
    accent2: second ? ensureContrast(second, background, 1.6) : hslToHex({ h, s: Math.min(s, 0.5), l: 0.82 }),
  };
}

/** The recipe's surface in this palette. Line patterns carry a colour of their own, which also tells the renderer to clear them behind the text. `only`: a company's colour, so its shades instead of its neighbours. */
export function recipeBackground(r: Recipe, tone: Tone, p: CardPalette, brand: string, second?: string | null, only = false): CardBackground {
  const bg: CardBackground = { effect: r.effect, intensity: r.intensity };
  const { h, s, l } = hexToHsl(brand);
  // Neighbouring hues, away from yellow: orange turns brown when it is darkened for white text.
  const turn = only ? 0 : h < 85 || h > 330 ? -1 : 1;
  const near = (dh: number, dl = 0) => hslToHex({ h: h + dh * turn, s: Math.min(1, s * 1.05), l: Math.min(0.78, Math.max(0.22, l + dl)) });
  switch (r.effect) {
    case "soft-gradient":
      bg.angle = 128;
      bg.colors = tone === "light" ? [mix(p.background, "#ffffff", 0.6), p.background, mix(p.background, second ?? brand, 0.16)] : tone === "dark" ? [mix(p.background, brand, 0.16), p.background, mix(p.background, "#000000", 0.18)] : [mix(p.background, "#ffffff", 0.05), p.background, p.background];
      break;
    case "paper":
    case "grain":
      // A colour of its own marks new stock: even, without the long fibres and tinted corner of older cards.
      bg.colors = [p.background];
      break;
    case "mesh": {
      // Blended opposites turn to mud, so only a second colour from the same side of the wheel joins in.
      const apart = second ? Math.abs(((hexToHsl(second).h - h + 540) % 360) - 180) : 180;
      const mate = apart < 45 ? second : null;
      bg.colors = tone === "light" ? [mix(brand, "#ffffff", 0.45), mix(mate ?? near(34), "#ffffff", 0.5), mix(near(-35), "#ffffff", 0.45)] : tone === "bold" ? [near(28, 0.04), near(-14, -0.06), mix(p.background, mate ?? near(38), 0.55), p.background] : [mix(brand, p.background, 0.15), mix(p.background, brand, 0.25), mix(mate ?? near(38), p.background, 0.35)];
      break;
    }
    case "aurora":
      bg.colors = [brand, second ?? near(60)];
      break;
    case "grid":
    case "topographic":
    case "marble":
      bg.colors = [tone === "bold" ? p.ink : p.accent];
      break;
  }
  return bg;
}
