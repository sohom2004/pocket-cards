/**
 * Turns what was read from a website into card surfaces that belong to the same brand:
 * the site itself, the same brand turned down or inside out, and the brand at full volume.
 */
import { TYPOGRAPHY, getFont, type AnimationId, type EffectId, type FinishId, type LayoutId, type TypographyId } from "../catalog";
import { toneOf } from "../client/color";
import type { CardBackground, CardPalette, SiteBackdrop } from "../types";
import { backdropToBackground, MAX_WASH, MIN_BACKDROP_CONFIDENCE, pictureIntensity, quietStrength } from "../motion";
import { contrast, distance, ensureContrast, hexToHsl, isNeutral, luminance, mix, parseColor } from "./color";
import type { SiteContext } from "./context";
import { fieldColor, strengthen, type Tone } from "./recipes";
import { showsColours, siteLabel } from "./normalize";
import type { Brief } from "./rules";

export interface SiteTheme {
  name: string;
  /** Nothing about the look could be read from a site. */
  silent: boolean;
  /** Its logo sits in a black or white box, which only disappears on flat stock of that colour. */
  boxed: boolean;
  /** Page colour and text colour. */
  base: string;
  ink: string;
  dark: boolean;
  /** Main brand colour, or null for a black-and-white brand. */
  primary: string | null;
  /** Second brand colour, only when the site gave real evidence for one. */
  secondary: string | null;
  /** Colours that may fill a card or panel: the main one and a proven second. Anything else on the site is only an accent. */
  fields: string[];
  /** Only set when the extractor is confident visitors see it. */
  backdrop: SiteBackdrop | null;
  typography: TypographyId[];
  corners?: "sharp" | "soft" | "round";
}

export { MIN_BACKDROP_CONFIDENCE };

const hexes = (list: Array<string | undefined | null> | undefined) => (list ?? []).map((c) => parseColor(c)).filter((c): c is string => !!c);

/** Typography sets that resemble the website's fonts (exact family first, then by style). */
export function typographyForFonts(fonts: string[], allowMono: boolean): TypographyId[] {
  const out: TypographyId[] = [];
  const add = (...ids: TypographyId[]) => ids.forEach((id) => !out.includes(id) && out.push(id));
  for (const [idx, raw] of fonts.entries()) {
    const ft = raw.toLowerCase().replace(/ fallback$/, "");
    // Code fonts are for snippets; only technical people want one on their card.
    if (/mono|code|courier|consol|menlo|monaco/.test(ft)) {
      if (idx === 0 && allowMono) add("technical", "engineer");
      continue;
    }
    const exact = TYPOGRAPHY.filter((t) => getFont(t.display).category !== "mono" && getFont(t.body).category !== "mono" && getFont(t.display).family.toLowerCase() === ft);
    if (exact.length) add(...exact.map((t) => t.id));
    else if (/playfair|didot|bodoni|vogue|abril/.test(ft)) add("luxe", "editorial");
    else if (/garamond|caslon|baskerville|times|cormorant|libre|crimson/.test(ft)) add("classic-serif", "editorial");
    else if (/georgia|merriweather|lora|serif|tiempos|canela|newsreader|spectral|source serif/.test(ft) && !/sans/.test(ft)) add("editorial", "classic-serif");
    else if (/fraunces|recoleta|cooper|gelasio/.test(ft)) add("soft-serif", "editorial");
    else if (/syne|clash|druk|monument|archivo black|anton|bebas/.test(ft)) add("avant", "geometric");
    else if (/unbounded|orbitron|michroma/.test(ft)) add("futurist", "geometric");
    else if (/space grotesk|sora|urbanist|jost|futura|outfit|poppins|montserrat|lexend/.test(ft)) add("geometric", "modern-humanist");
    else if (/manrope|nunito|rubik|quicksand|dm sans|plus jakarta|figtree|hanken|mulish/.test(ft)) add("modern-humanist", "geometric");
    // A neutral grotesk is the safest stand-in for system stacks and unknown house faces.
    else if (idx === 0) add("swiss", "modern-humanist");
  }
  // The display face carries the brand: a serif site does not get a sans-only second choice.
  return out.slice(0, 3);
}

/** What else is known of a brand where its site is silent. */
export interface BrandHints {
  /** Hues of its logo, and any the brief asks for. */
  logo: string[];
  asked: string[];
  tone?: "dark" | "light" | "color";
  boxed?: boolean;
  /** There is a logo, whatever could be measured of it. */
  mark?: boolean;
  /** Set for a brand known by its logo alone. */
  name?: string;
}

/**
 * `many`: the logo has many colours and none that leads, so the site has no brand colour to paint a card with.
 * A brand never gets a hue that is not its own: with none in the site, the logo or the brief it stays black and white.
 * Without a logo or any colour on the site there is no brand to contradict: null, and the trade picks the colours.
 */
export function siteTheme(site: SiteContext | null, brief: Brief, many = false, hints: BrandHints = { logo: [], asked: [] }): SiteTheme | null {
  if (!site && !hints.name) return null;
  const b = site?.brand;
  const raw = b?.backdrop;
  const bd = raw && raw.confidence >= MIN_BACKDROP_CONFIDENCE && parseColor(raw.base) ? raw : null;
  const colors = many ? [] : [...new Set(hexes([b?.primary, b?.secondary, ...(site?.colors ?? [])]))].filter((c) => !isNeutral(c));
  const silent = !b?.background && !b?.primary && !bd && !colors.length && !many;
  if (silent && !showsColours(site) && !hints.mark && !hints.asked.length) return null;
  // A page nobody could see has the ground its logo was drawn for.
  const night = silent && hints.tone && hints.tone !== "color" ? hints.tone === "light" : site?.scheme === "dark";
  const base = (bd && parseColor(bd.base)) ?? parseColor(b?.background) ?? (night ? "#0d0d0f" : "#ffffff");
  const dark = luminance(base) < 0.18;
  const text = parseColor(b?.text);
  // Grey body text is right for a dark page, but a large grey name looks switched off.
  const ink = text && contrast(text, base) >= (dark ? 11 : 6) ? text : dark ? "#f4f4f2" : "#17171a";
  const primaryRaw = many ? ink : parseColor(b?.primary);
  const found = primaryRaw && !isNeutral(primaryRaw) ? primaryRaw : primaryRaw ? null : colors[0] ?? null;
  const lent = found ? [] : [...(primaryRaw ? [] : hints.logo), ...hints.asked];
  const primary = found ?? lent[0] ?? null;
  const secondary = hexes(many ? [] : [b?.secondary, ...lent]).find((c) => !isNeutral(c) && (!primary || distance(c, primary) >= 40)) ?? null;
  return {
    name: (site && siteLabel(site)) ?? hints.name ?? "Brand",
    silent,
    boxed: silent && !primary && !!hints.boxed,
    base, ink, dark, primary,
    secondary,
    fields: [primary, secondary].filter((c): c is string => !!c),
    backdrop: bd ? { ...bd, base, colors: hexes(bd.colors).slice(0, 5) } : null,
    typography: typographyForFonts([...new Set([b?.headingFont, ...(site?.fonts ?? [])].filter((x): x is string => !!x))], brief.field.id === "tech"),
    corners: b?.corners,
  };
}

/* -------------------------------- surfaces -------------------------------- */

/** One way to colour a card: everything except layout, type and format. */
export interface Surface {
  id: "site" | `site-${number}` | "calm" | "inverted" | "bold" | "statement";
  label: string;
  why: string;
  tone: Tone;
  palette: CardPalette;
  background: CardBackground;
  finish: FinishId;
  animation: AnimationId;
  layouts: LayoutId[];
}

/** Text colour that reads on every colour of a backdrop, preferring the brand's own. */
function inkFor(colors: string[], prefer: string[]): string {
  const worst = (ink: string) => Math.min(...colors.map((c) => contrast(ink, c)));
  const own = prefer.find((c) => worst(c) >= 6);
  if (own) return own;
  return worst("#ffffff") > worst("#121214") ? "#ffffff" : "#121214";
}

/** Adjust gradient colours only as far as the text on them needs. */
export function quietColors(colors: string[], base: string, ink: string, min = 4.5): string[] {
  return colors.map((c) => {
    // Lighten or deepen the colour itself: mixing it into the card colour would lose the hue.
    const pole = luminance(ink) > luminance(base) ? "#000000" : "#ffffff";
    let out = c;
    for (let t = 0.05; t <= 0.9 && contrast(ink, out) < min; t += 0.05) out = mix(c, pole, t);
    return out;
  });
}

function paletteOn(background: string, ink: string, accent: string, second: string | undefined): CardPalette {
  const solid = strengthen(ink, background, 4.5);
  return {
    background,
    surface: mix(background, accent, 0.1),
    ink: solid,
    muted: strengthen(mix(solid, background, 0.3), background, 5),
    accent: contrast(accent, background) >= 3 ? accent : ensureContrast(accent, background, 3),
    accent2: second ?? mix(accent, background, 0.45),
  };
}

const PATTERN: Record<NonNullable<SiteBackdrop["pattern"]>, { effect: EffectId; intensity: number }> = {
  grid: { effect: "grid", intensity: 0.5 },
  lines: { effect: "grid", intensity: 0.4 },
  dots: { effect: "dot-matrix", intensity: 0.3 },
  grain: { effect: "grain", intensity: 0.35 },
  waves: { effect: "waves", intensity: 0.3 },
};

/** The page itself is already the brand colour. */
const paintedInBrand = (t: SiteTheme) => !!t.primary && distance(t.primary, t.base) < 45;

function siteSurface(t: SiteTheme): Surface {
  const bd = t.backdrop;
  // A page painted in the brand colour is its own accent: details then take the text colour.
  const accent = t.primary && !paintedInBrand(t) ? t.primary : t.secondary ?? t.ink;
  let background: CardBackground = { effect: "solid", intensity: 0.3 };
  let ink = t.ink;
  let field = t.base;
  const kind = bd?.kind;
  if (bd && kind === "image" && bd.imageUrl) {
    background = { effect: "image", intensity: bd.soft ? 1 : 0.7, imageUrl: bd.imageUrl, imageTone: toneOf(t.base), colors: [t.base], ...(bd.soft ? { soft: bd.soft } : {}) };
  } else if (bd && kind === "linear" && bd.colors.length >= 2) {
    ink = inkFor(bd.colors, [t.ink, t.base]);
    // The colour under most of the text stands for the card in every contrast check.
    field = bd.colors.reduce((a, c) => (contrast(ink, c) < contrast(ink, a) ? a : c), bd.colors[0]);
    background = { effect: "soft-gradient", intensity: 0.6, colors: quietColors(bd.colors, field, ink), angle: bd.angle ?? 135 };
  } else if (bd && kind === "mesh" && bd.colors.length) {
    background = { effect: "mesh", intensity: 0.85, colors: quietColors(bd.colors, t.base, ink) };
  } else if (bd?.pattern) {
    const p = PATTERN[bd.pattern];
    // The site's own line colour if it was found; a faint ink otherwise.
    const line = bd.colors.find((c) => distance(c, t.base) > 12) ?? mix(t.ink, t.base, 0.4);
    // Grain is the stock itself; the others are lines drawn on it.
    background = { ...p, colors: [p.effect === "grain" ? t.base : contrast(line, t.base) < 1.6 ? mix(line, t.ink, 0.35) : line] };
  }
  if (bd?.pattern && (background.effect === "soft-gradient" || background.effect === "mesh")) background.texture = bd.pattern;
  // A page that moves: the card keeps the page's own colour, and calms the scene only behind its words.
  const still = paletteOn(t.base, t.ink, accent, t.secondary ?? undefined);
  const moving = backdropToBackground(bd ?? undefined, still, t.name);
  if (moving?.motion) {
    return {
      id: "site", label: "Signature", why: `${t.name}'s own page, with the movement behind its headline carried onto the card.`,
      tone: t.dark ? "dark" : "light", palette: still, background: moving, finish: "matte", animation: "tilt",
      layouts: ["figure", "classic", "stacked", "centered", "ledger"],
    };
  }
  const palette = paletteOn(field, ink, accent, t.secondary ?? undefined);
  // Secondary text on a colourful backdrop stays close to the ink, so the colours can stay strong.
  if (background.effect === "mesh" || background.effect === "soft-gradient") {
    for (let k = 0.3; k > 0 && background.colors!.some((c) => contrast(palette.muted, c) < 4.6); k -= 0.06) palette.muted = mix(palette.ink, field, Math.max(0, k));
  }
  return {
    id: "site", label: "Signature", why: `${t.name}'s own page: its ${bd && kind !== "solid" ? "backdrop, " : ""}colours and type carried straight onto the card.`,
    tone: luminance(field) < 0.18 ? "dark" : "light",
    palette, background, finish: "matte", animation: "tilt",
    layouts: ["stacked", "headline", "ledger", "classic", "centered", "split", "band", "sidebar"],
  };
}

/**
 * The site's own surface, when the page has more to show than a plain colour. `anywhere`: readable
 * wherever a layout puts its words, not only in the site card's own layouts.
 */
export function ownSurface(t: SiteTheme | null, anywhere = false): Surface | null {
  const own = t && siteSurface(t);
  if (!own || (own.background.effect === "solid" && !own.background.motion)) return null;
  return anywhere && own.background.effect === "image" && !own.background.motion && !own.background.soft ? evenlyShaded(own, t.backdrop!.colors) : own;
}

/** Colours and strength with which the words read on a site's picture under an even shade, for a picture whose own strength is not known (`soft`). */
function evenlyShaded(own: Surface, colors: string[]): Surface {
  const pole = luminance(own.palette.ink) > luminance(own.palette.background) ? "#000000" : "#ffffff";
  let palette = own.palette, need = 1;
  // On a weak ground quietStrength() asks for less, so the ground has to be a good one first.
  const weak = () => Math.min(contrast(palette.ink, palette.background), contrast(palette.muted, palette.background)) < 4.8;
  // Secondary text moves towards the ink first; then the ground moves away from both.
  for (let step = 0; step <= 12 && (need > MAX_WASH || weak()); step++) {
    const background = mix(own.palette.background, pole, Math.max(0, step - 1) * 0.08);
    // As close to the ink as the two may be: polishPalette() pulls apart what looks the same.
    let muted = own.palette.muted;
    for (let k = 0.3; step > 0 && k > 0; k -= 0.02) {
      const closer = mix(palette.ink, background, k);
      if (contrast(closer, palette.ink) < 1.2) break;
      muted = closer;
    }
    palette = { ...own.palette, background, muted };
    need = quietStrength([palette.ink, palette.muted], background, colors);
  }
  return { ...own, palette, background: { ...own.background, colors: [], intensity: pictureIntensity(need) } };
}

/** The same background on a later card of the set: what changes is the arrangement, so there is more to choose from. */
function repeated(own: Surface, t: SiteTheme, slot: number): Surface {
  return {
    ...own, id: `site-${slot}`, label: ["Signature", "Encore", "Panorama", "Reprise"][slot] ?? "Signature",
    why: `${t.name}'s own background again, in another arrangement.`,
    layouts: [...new Set<LayoutId>([...own.layouts, "headline", "band", "split"])],
  };
}

/** The site's own card carries the site's movement. */
export const moves = (t: SiteTheme) => !!siteSurface(t).background.motion;

function lightSurface(t: SiteTheme, id: "calm" | "inverted"): Surface {
  // A dark brand's own text colour is usually its paper colour. Without any colour a second white card would be the first one again, so it takes a stone grey.
  const paper = t.silent && !t.primary && !t.dark && !t.boxed ? "#e4e2dd" : t.dark ? (luminance(t.ink) > 0.7 ? t.ink : "#f6f5f2") : mix(t.base, "#ffffff", luminance(t.base) > 0.9 ? 0 : paintedInBrand(t) ? 0.9 : 0.45);
  const accent = t.primary ?? (t.dark ? t.base : t.ink);
  const flat = t.boxed && !t.dark;
  const bg = t.primary && !t.dark && distance(paper, "#ffffff") < 12 ? mix(paper, t.primary, 0.045) : paper;
  return {
    id, label: t.dark ? "Daylight" : "Quiet", why: t.dark ? `The ${t.name} palette turned to daylight: brand colour on the site's own pale tone.` : `${t.name} at its calmest: plain paper, brand colour used once.`,
    tone: "light", palette: paletteOn(bg, t.dark ? t.base : t.ink, accent, t.secondary ?? undefined),
    background: flat ? { effect: "solid", intensity: 0.3 } : { effect: "paper", intensity: 0.2, colors: [bg] }, finish: "matte", animation: "tilt",
    layouts: ["centered", "split", "ledger", "band", "classic", "stacked"],
  };
}

function darkSurface(t: SiteTheme, id: "calm" | "inverted"): Surface {
  const accent = t.primary ?? "#e9e7e2";
  // A deep second brand colour (a navy beside an orange) is the brand's own night.
  const own = !t.dark && t.secondary && luminance(t.secondary) < 0.07 ? t.secondary : null;
  const night = own ?? (t.dark ? t.base : luminance(t.ink) < 0.05 ? t.ink : "#141417");
  let bg = own ? night : t.primary ? mix(night, t.primary, 0.1) : night;
  while (!own && luminance(bg) > 0.03) bg = mix(bg, "#000000", 0.15);
  return {
    id, label: "After Dark", why: own ? `${t.name}'s deep second colour becomes the card, with the main one as the accent.` : `${t.name} after dark: the site's text colour becomes the card, the brand colour glows on it.`,
    tone: "dark", palette: paletteOn(bg, luminance(t.base) > 0.7 ? t.base : "#f5f4f1", accent, t.secondary ?? undefined),
    background: { effect: "soft-gradient", intensity: 0.4, angle: 128, colors: [own ? mix(bg, "#ffffff", 0.07) : mix(bg, accent, t.primary ? 0.16 : 0.09), bg, mix(bg, "#000000", 0.16)] },
    finish: "matte", animation: "tilt",
    layouts: ["centered", "split", "ledger", "classic", "stacked", "sidebar"],
  };
}

function boldSurface(t: SiteTheme, pick?: string | null): Surface {
  const primary = pick ?? t.primary;
  if (!primary) {
    // Black-and-white brands speak up with scale and contrast instead of colour.
    const flat = t.boxed && t.dark;
    const bg = flat ? t.base : t.dark ? mix(t.base, "#ffffff", 0.16) : luminance(t.ink) < 0.05 ? t.ink : "#111113";
    return {
      id: "statement", label: "Statement", why: `No borrowed colour: ${t.name} in black, white and one very large gesture.`,
      tone: "dark", palette: paletteOn(bg, "#f6f6f4", "#f6f6f4", mix(bg, "#ffffff", 0.3)),
      background: flat ? { effect: "solid", intensity: 0.3 } : { effect: "soft-gradient", intensity: 0.5, angle: 118, colors: [mix(bg, "#ffffff", 0.1), bg, mix(bg, "#000000", 0.18)] },
      finish: "matte", animation: "parallax", layouts: ["monogram", "marquee", "headline", "stacked", "classic", "centered", "split"],
    };
  }
  // When the site's own card already is this colour, the bold one goes to its deepest shade.
  const twin = !pick && paintedInBrand(t) ? t.secondary ?? mix(primary, "#000000", 0.55) : primary;
  const { background: field, ink } = fieldColor(twin);
  const extra = t.fields.find((c) => c !== primary && contrast(c, field) >= 4);
  const bd = t.backdrop;
  // Only the site's colours that are neighbours of the main one: opposites mix to mud.
  const hue = hexToHsl(field).h;
  const apart = (c: string) => Math.min(Math.abs(hexToHsl(c).h - hue), 360 - Math.abs(hexToHsl(c).h - hue));
  const colourful = bd && bd.kind !== "solid" ? bd.colors.filter((c) => hexToHsl(c).s > 0.35 && apart(c) < 75) : [];
  const background: CardBackground = colourful.length >= 2
    ? { effect: "mesh", intensity: 0.75, colors: quietColors([...colourful.slice(0, 3).map((c) => mix(field, c, 0.62)), mix(field, "#000000", 0.12)], field, ink) }
    : { effect: "soft-gradient", intensity: 0.5, angle: 128, colors: [mix(field, "#ffffff", 0.05), field, field] };
  return {
    id: "bold", label: "Full Colour", why: `${t.name}'s main colour takes over the whole card.`,
    tone: "bold", palette: { ...paletteOn(field, ink, extra ?? ink, t.secondary ?? undefined), muted: strengthen(mix(ink, field, 0.1), field, 4.5) },
    background, finish: "matte", animation: "parallax",
    layouts: ["stacked", "marquee", "monogram", "headline", "split", "centered", "classic"],
  };
}

/** Surfaces for the first, second, third (and fourth) card of a website set, best first. `everywhere`: the site's background is on all of them. */
export function themeSurfaces(t: SiteTheme, slot: number, brand?: string | null, everywhere = false): Surface[] {
  const own = everywhere ? ownSurface(t, true) : null;
  if (own) return [slot ? repeated(own, t, slot) : own];
  const list = surfacesFor(t, slot, brand);
  // The reasons speak of a page; here nobody saw one.
  return t.silent ? list.map((s) => ({ ...s, why: `${t.name} in ${t.primary ? "its own colour" : "black and white"}: no colour is borrowed.` })) : list;
}

function surfacesFor(t: SiteTheme, slot: number, brand?: string | null): Surface[] {
  const rich = !!t.backdrop && t.backdrop.kind !== "solid";
  const calm = t.dark ? darkSurface(t, "calm") : lightSurface(t, "calm");
  const inverted = t.dark ? lightSurface(t, "inverted") : darkSurface(t, "inverted");
  switch (slot) {
    case 0: return [siteSurface(t)];
    // Without a brand colour the third card is already the dark one, so the second stays light.
    case 1: return !t.primary && !t.dark ? [calm] : rich ? [inverted, calm] : [inverted];
    case 2: return [boldSurface(t, brand)];
    default: return [calm, inverted];
  }
}
