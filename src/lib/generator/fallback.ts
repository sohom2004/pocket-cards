/**
 * Deterministic offline generator. Used when no LLM is configured or it fails.
 * keywords → mood → palette / typography / effect / layout / animation / finish,
 * with N distinct variants produced by rotating combos within the mood.
 */
import { PALETTES, TYPOGRAPHY, getEffect, getFont, getPalette, type AnimationId, type EffectId, type FinishId, type LayoutId, type TypographyId } from "../catalog";
import type { CardPalette, GenerateRequest, Orientation } from "../types";
import { contrast, hexToHsl, hslToHex, isDark, isNeutral, mix, parseColor } from "./color";
import type { SiteContext } from "./context";
import { staticEffect } from "./normalize";
import { BUILTIN_SHAPES, buildBuiltinShape, matchBuiltinShapes, type BuiltinShape } from "./custom";

interface Mood {
  id: string;
  label: string;
  keywords: string[];
  dark: boolean;
  /** Catalog PALETTES ids or EXTRA_PALETTES ids. */
  palettes: string[];
  typography: TypographyId[];
  effects: EffectId[];
  layouts: LayoutId[];
  animations: AnimationId[];
  finishes: FinishId[];
}

export const MOODS: Mood[] = [
  {
    id: "tech", label: "precise tech", dark: true,
    keywords: ["software", "saas", " ai ", "a.i", "machine learning", "developer", "engineer", "data", "cloud", "startup", "app", "digital", "platform", "api", "product", "fintech", "web3", "crypto", "robot", "devops", "tech", "code", "cyber", "security", "hardware", "chip", "semiconductor"],
    palettes: ["graphite-pearl", "cobalt", "paper-white", "electric-lime", "slate-frost", "pastel-sky"],
    typography: ["geometric", "technical", "swiss", "engineer"],
    effects: ["titanium", "anodized", "ceramic", "frosted-layers", "spotlight", "sapphire", "circuit", "liquid-glass"],
    layouts: ["classic", "split", "corner", "sidebar"],
    animations: ["parallax", "tilt", "magnetic", "unveil"],
    finishes: ["chamfer", "glass-edge", "soft-touch", "spot-gloss"],
  },
  {
    id: "luxury", label: "quiet luxury", dark: true,
    keywords: ["luxury", "jewel", "watch", "private", "wealth", "bank", "law", "legal", "attorney", "lawyer", "real estate", "realty", "property", "hotel", "hospitality", "boutique", "couture", "perfume", "fragrance", "concierge", "yacht", "estate", "premium", "bespoke"],
    palettes: ["obsidian-champagne", "ivory-ink", "emerald-night", "deep-teal-brass", "oxblood"],
    typography: ["luxe", "classic-serif", "editorial", "luxe"],
    effects: ["pearl", "silk", "ceramic", "marble", "halo", "brushed-metal"],
    layouts: ["centered", "monogram", "classic", "corner"],
    animations: ["unveil", "tilt", "shine", "parallax"],
    finishes: ["foil", "spot-gloss", "emboss", "chamfer"],
  },
  {
    id: "creative", label: "expressive studio", dark: true,
    keywords: ["design", "studio", "agency", "art", "artist", "music", "musician", "dj", "producer", "film", "video", "motion", "fashion", "creative", "brand", "illustrat", "animation", "gallery", "event", "nightlife", "gaming", "tattoo", "photograph"],
    palettes: ["ultraviolet", "tangerine", "electric-lime", "coral-pop", "midnight-mauve", "sunflower"],
    typography: ["avant", "editorial", "futurist", "geometric"],
    effects: ["prism", "liquid-metal", "spotlight", "holographic", "aurora", "grain"],
    layouts: ["stacked", "monogram", "corner", "split"],
    animations: ["parallax", "magnetic", "unveil", "tilt"],
    finishes: ["glass-edge", "spot-gloss", "foil", "chamfer"],
  },
  {
    id: "calm", label: "calm natural", dark: false,
    keywords: ["wellness", "yoga", "spa", "health", "therapy", "therapist", "clinic", "physio", "garden", "plant", "organic", "eco", "sustainab", "interior", "architect", "landscape", "nature", "mindful", "retreat", "pilates", "dental", "doctor", "nurse", "care"],
    palettes: ["sage-stone", "mint-fresh", "pastel-sky", "bone-graphite", "ivory-ink"],
    typography: ["modern-humanist", "soft-serif", "editorial", "classic-serif"],
    effects: ["paper", "silk", "frosted-layers", "grain", "topographic", "ceramic"],
    layouts: ["centered", "classic", "corner", "badge"],
    animations: ["float", "reveal", "tilt", "breathe"],
    finishes: ["soft-touch", "emboss", "matte", "spot-gloss"],
  },
  {
    id: "craft", label: "warm crafted", dark: false,
    keywords: ["food", "restaurant", "cafe", "café", "bakery", "coffee", "wine", "winery", "chef", "kitchen", "ceramic", "pottery", "craft", "handmade", "artisan", "brewery", "florist", "farm", "bar", "deli", "catering", "tea"],
    palettes: ["terracotta-clay", "sunflower", "tangerine", "ivory-ink", "oxblood"],
    typography: ["soft-serif", "editorial", "classic-serif", "modern-humanist"],
    effects: ["paper", "grain", "ceramic", "silk", "marble"],
    layouts: ["centered", "classic", "monogram", "stacked"],
    animations: ["tilt", "reveal", "float", "unveil"],
    finishes: ["emboss", "foil", "soft-touch", "matte"],
  },
  {
    id: "industrial", label: "engineered", dark: true,
    keywords: ["engineering", "construction", "automotive", "car", "motor", "aviation", "aerospace", "manufactur", "mechanic", "industrial", "logistics", "energy", "drone", "marine", "maritime", "surveyor", "electrical", "plumb", "build"],
    palettes: ["slate-frost", "signal-red", "noir-silver", "paper-white", "sunflower"],
    typography: ["technical", "swiss", "engineer", "geometric"],
    effects: ["titanium", "carbon", "anodized", "brushed-metal", "grid", "topographic"],
    layouts: ["sidebar", "classic", "split", "corner"],
    animations: ["tilt", "parallax", "unveil", "magnetic"],
    finishes: ["chamfer", "matte", "glass-edge", "soft-touch"],
  },
  {
    id: "beauty", label: "soft glamour", dark: false,
    keywords: ["beauty", "salon", "makeup", "make-up", "hair", "nail", "lash", "skincare", "cosmetic", "wedding", "bridal", "planner", "stylist", "boutique", "lingerie", "model"],
    palettes: ["rose-quartz", "blush-pink", "coral-pop", "midnight-mauve", "ivory-ink"],
    typography: ["luxe", "editorial", "soft-serif", "avant"],
    effects: ["pearl", "silk", "halo", "bokeh", "frosted-layers"],
    layouts: ["centered", "monogram", "badge", "stacked"],
    animations: ["unveil", "float", "tilt", "breathe"],
    finishes: ["foil", "spot-gloss", "soft-touch", "glass-edge"],
  },
  {
    id: "professional", label: "modern professional", dark: true,
    keywords: ["consult", "advis", "finance", "accounting", "accountant", "coach", "marketing", "sales", "recruit", "hr", "strategy", "manager", "founder", "ceo", "director", "partner", "analyst", "insurance", "broker", "agent"],
    palettes: ["graphite-pearl", "paper-white", "cobalt", "ivory-ink", "deep-teal-brass"],
    typography: ["swiss", "editorial", "classic-serif", "geometric"],
    effects: ["ceramic", "anodized", "liquid-glass", "pearl", "soft-gradient", "titanium"],
    layouts: ["classic", "split", "corner", "centered"],
    animations: ["tilt", "parallax", "unveil", "reveal"],
    finishes: ["spot-gloss", "soft-touch", "chamfer", "glass-edge"],
  },
];

const DEFAULT_MOOD = MOODS.find((m) => m.id === "professional")!;

export function hashString(s: string): number {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  return x >>> 0;
}

/** Score moods by keyword hits; returns best first (always at least one). */
export function detectMoods(text: string): Mood[] {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  const scored = MOODS.map((m) => ({ m, score: m.keywords.reduce((a, k) => a + (t.includes(k) ? 1 : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.m);
  return scored.length ? scored : [DEFAULT_MOOD];
}

export type BrandMode = "bold" | "light" | "dark";

/** Build a palette around a brand colour. The brand hue is used as-is (no desaturation). */
export function paletteFromColor(color: string, mode: BrandMode): CardPalette {
  const { h, s } = hexToHsl(color);
  if (mode === "bold") {
    const darkBg = isDark(color);
    const ink = contrast("#ffffff", color) >= contrast("#111111", color) ? "#ffffff" : "#111111";
    return {
      background: color,
      surface: mix(color, darkBg ? "#ffffff" : "#000000", 0.1),
      ink,
      muted: mix(ink, color, 0.3),
      accent: mix(ink, color, 0.12),
      accent2: mix(color, "#000000", 0.3),
    };
  }
  if (mode === "dark") {
    return {
      background: hslToHex({ h, s: Math.min(s, 0.35), l: 0.07 }),
      surface: hslToHex({ h, s: Math.min(s, 0.3), l: 0.13 }),
      ink: hslToHex({ h, s: Math.min(s, 0.15), l: 0.96 }),
      muted: hslToHex({ h, s: Math.min(s, 0.12), l: 0.68 }),
      accent: color,
      accent2: hslToHex({ h, s, l: 0.3 }),
    };
  }
  return {
    background: hslToHex({ h, s: Math.min(s, 0.4), l: 0.96 }),
    surface: hslToHex({ h, s: Math.min(s, 0.4), l: 0.9 }),
    ink: hslToHex({ h, s: Math.min(s, 0.3), l: 0.1 }),
    muted: hslToHex({ h, s: Math.min(s, 0.15), l: 0.4 }),
    accent: color,
    accent2: hslToHex({ h, s, l: 0.8 }),
  };
}

/** Extra fallback palettes (vivid, pastel, light) alongside the catalog ones — cards can be any colour. */
const EXTRA_PALETTES: Array<{ id: string; label: string } & CardPalette> = [
  { id: "cobalt", label: "Cobalt", background: "#1f4fd8", surface: "#2a5ce6", ink: "#ffffff", muted: "#d6e0ff", accent: "#ffd166", accent2: "#0f2f8f" },
  { id: "tangerine", label: "Tangerine", background: "#ff7a1a", surface: "#ff8f3d", ink: "#1a0f05", muted: "#4a2a10", accent: "#ffffff", accent2: "#c24d00" },
  { id: "electric-lime", label: "Electric Lime", background: "#0c0d0a", surface: "#17190f", ink: "#f4ffe0", muted: "#a9b58f", accent: "#c6ff3d", accent2: "#6f8f1a" },
  { id: "pastel-sky", label: "Pastel Sky", background: "#dcebff", surface: "#c8deff", ink: "#10223d", muted: "#4a5d7a", accent: "#3a6df0", accent2: "#9cc2ff" },
  { id: "coral-pop", label: "Coral Pop", background: "#ff6f61", surface: "#ff8478", ink: "#2b0f0c", muted: "#5a2620", accent: "#fff4e8", accent2: "#c9483d" },
  { id: "mint-fresh", label: "Mint", background: "#c9f2e3", surface: "#b2ead6", ink: "#0e2b22", muted: "#3f6b5c", accent: "#0f9d74", accent2: "#7fd8b9" },
  { id: "sunflower", label: "Sunflower", background: "#ffd23f", surface: "#ffdc66", ink: "#1c1606", muted: "#5a4a12", accent: "#1c1606", accent2: "#e0a800" },
  { id: "ultraviolet", label: "Ultraviolet", background: "#2a0b5e", surface: "#3a1580", ink: "#f4eeff", muted: "#b9a6e6", accent: "#ff4fd8", accent2: "#7b3fe4" },
  { id: "signal-red", label: "Signal Red", background: "#d62839", surface: "#e03a4a", ink: "#ffffff", muted: "#ffd9dc", accent: "#1d1d1f", accent2: "#9e1424" },
  { id: "emerald-night", label: "Emerald Night", background: "#0f3d2e", surface: "#164d3a", ink: "#eafff5", muted: "#9cc7b5", accent: "#3dffa8", accent2: "#1f7a57" },
  { id: "blush-pink", label: "Blush", background: "#ffd6e0", surface: "#ffc2d1", ink: "#3a0f1d", muted: "#7a3a4f", accent: "#e0336b", accent2: "#ff8fab" },
  { id: "paper-white", label: "Paper & Signal", background: "#fafaf7", surface: "#efefea", ink: "#111111", muted: "#5c5c5c", accent: "#ff4d00", accent2: "#d9d9d2" },
];

function paletteById(id: string): { label: string; palette: CardPalette } {
  const extra = EXTRA_PALETTES.find((p) => p.id === id);
  if (extra) {
    const { id: _id, label, ...palette } = extra;
    void _id;
    return { label, palette };
  }
  const p = getPalette(id) ?? PALETTES[0];
  return {
    label: p.label.replace(/^Deep /, ""),
    palette: { background: p.background, surface: p.surface, ink: p.ink, muted: p.muted, accent: p.accent, accent2: p.accent2 },
  };
}

export interface FallbackVariant {
  name: string;
  rationale: string;
  /** Raw spec; run through normalizeSpec before use. */
  spec: Record<string, unknown>;
  basePalette: CardPalette;
}

const titleCase = (s: string) => s.replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

/** Typography sets that resemble the website's fonts (exact family match first, then by style). */
function typographyForFonts(fonts: string[]): TypographyId[] {
  const out: TypographyId[] = [];
  const add = (...ids: TypographyId[]) => ids.forEach((id) => !out.includes(id) && out.push(id));
  for (const [idx, raw] of fonts.entries()) {
    const f = raw.toLowerCase();
    const mono = /mono|code|courier|consol/.test(f);
    // A code font further down the list is for snippets, not the brand voice.
    if (mono && idx > 0) continue;
    const exact = TYPOGRAPHY.filter((t) => [getFont(t.display).family, getFont(t.body).family].some((fam) => fam.toLowerCase() === f));
    if (exact.length) add(...exact.map((t) => t.id));
    else if (mono) add("engineer", "technical");
    else if (/playfair|didot|bodoni|vogue/.test(f)) add("luxe", "editorial");
    else if (/garamond|caslon|baskerville|times|georgia|merriweather|lora|crimson|serif|cormorant|libre/.test(f)) add("classic-serif", "editorial");
    else if (/fraunces|recoleta|cooper|soft/.test(f)) add("soft-serif");
    else if (/syne|clash|unbounded|druk|monument|archivo black|anton|bebas/.test(f)) add("avant", "futurist");
    else if (/space grotesk|grotesk|neue|geist|satoshi|general sans|inter tight|sohne|söhne|graphik|circular|cereal|aeonik/.test(f)) add("swiss", "geometric");
    else if (/manrope|nunito|rubik|poppins|montserrat|quicksand|dm sans|outfit|plus jakarta/.test(f)) add("modern-humanist", "geometric");
    else if (/inter|sf pro|open sans|lato|source sans|ibm plex sans|work sans/.test(f)) add("swiss");
    // Unknown proprietary face as the main font: a neutral grotesk is the safest match.
    else if (idx === 0) add("swiss");
  }
  return out.slice(0, 3);
}

/** Generate N raw variants. */
export function fallbackVariants(req: GenerateRequest, site: SiteContext | null, n: number, custom: boolean): FallbackVariant[] {
  const text = [req.description, req.customPrompt, req.content?.title, req.content?.company, site?.title, site?.description, site?.text?.slice(0, 600)]
    .filter(Boolean)
    .join(" ");
  const moods = detectMoods(text);
  const mood = moods[0];
  const alt = moods[1];
  const seed = hashString(`${text}|${req.website ?? ""}|${req.content?.name ?? ""}|${req.seed ?? ""}`);

  // Brand colours: user's reference colours win, then site theme / CSS colours.
  const brand = [...(req.referenceColors ?? []), ...(site?.colors ?? [])]
    .map((c) => parseColor(c))
    .filter((c): c is string => !!c && !isNeutral(c));

  // Custom shapes
  let shapes: BuiltinShape[] = [];
  if (custom) {
    const matched = matchBuiltinShapes(`${req.customPrompt ?? ""} ${req.description ?? ""}`);
    shapes = matched.length ? [matched[0]] : rotate(BUILTIN_SHAPES, seed % BUILTIN_SHAPES.length);
  }

  // Designs already shown to the user (from "More variations") are skipped.
  const siteTypography = typographyForFonts(site?.fonts ?? []);
  const used = new Set<string>(req.avoid ?? []);
  const out: FallbackVariant[] = [];
  for (let i = 0; out.length < n && i < n * 24; i++) {
    const m = i % 3 === 2 && alt ? alt : mood;
    const k = (seed + i) >>> 0;
    // Each list rotates by one per variant from a seed-dependent offset → distinct combos.
    const pick = <T,>(arr: readonly T[], salt: number) => arr[(((seed >>> salt) % 97) + i) % arr.length];

    // Palette: alternate variants use the brand colour (bold background / light / dark).
    let basePalette: CardPalette;
    let paletteName: string;
    // A website with a known brand colour keeps every variant on-brand; otherwise alternate with mood palettes.
    const allBrand = !!site?.brand?.primary;
    if (brand.length && (allBrand || i % 2 === 0)) {
      // Lead with the website's own look when we know it.
      const modes: BrandMode[] = site?.scheme === "dark" ? ["dark", "bold", "light"] : site?.scheme === "light" ? ["light", "bold", "dark"] : ["bold", "light", "dark"];
      const mode = modes[allBrand ? i % 3 : (i / 2) % 3];
      basePalette = paletteFromColor(brand[Math.floor(i / (allBrand ? 3 : 6)) % brand.length], mode);
      paletteName = mode === "bold" ? "Brand Bold" : mode === "light" ? "Brand Light" : "Brand Noir";
    } else {
      const found = paletteById(m.palettes[(i + (seed % 3)) % m.palettes.length]);
      basePalette = found.palette;
      paletteName = found.label;
    }

    let effect = pick(m.effects, 0);
    const typography = siteTypography.length && i < 2 ? siteTypography[i % siteTypography.length] : pick(m.typography, 3);
    let layout = pick(m.layouts, 7);
    let animation = pick(m.animations, 11);
    const finish = pick(m.finishes, 13);
    if (req.preferences?.animated === true && animation === "none") animation = "tilt";
    if (req.preferences?.animated === false) animation = "none";

    let format: string = "credit";
    let orientation: Orientation = req.preferences?.orientation ?? "landscape";
    let customShape: unknown;
    if (custom && shapes.length) {
      const shape = shapes[out.length % shapes.length];
      if (!req.preferences?.orientation) orientation = shape.orientation;
      format = "custom";
      customShape = buildBuiltinShape(shape, basePalette, orientation);
      layout = orientation === "portrait" ? (["centered", "badge", "stacked"] as const)[out.length % 3] : (["centered", "corner", "classic"] as const)[out.length % 3];
    } else {
      // Premium-feeling formats; credit card is the default canvas.
      format = (["credit", "credit", "eu-standard", "slim", "square", "notched"] as const)[(k + i) % 6];
      if (format === "square" && layout === "sidebar") layout = "centered";
    }
    if (req.logoUrl && i === 0 && !custom) layout = m.dark ? "split" : "classic";
    if (req.preferences?.effect) effect = req.preferences.effect;
    if (req.preferences?.animated === false) effect = staticEffect(effect);

    const key = `${layout}|${effect}|${typography}`;
    if (used.has(key)) continue;
    used.add(key);

    const fx = getEffect(effect);
    const spec: Record<string, unknown> = {
      format,
      orientation,
      layout,
      typography,
      animation,
      finish,
      palette: basePalette,
      background: { effect, intensity: fx.animated ? 0.55 : 0.65 },
      content: {},
      back: { enabled: true, style: req.logoUrl ? (i % 2 ? "logo" : "qr") : i % 3 === 2 ? "pattern" : "qr" },
    };
    if (customShape) spec.customShape = customShape;

    const shapeLabel = custom && customShape ? (customShape as { description?: string }).description : undefined;
    out.push({
      name: titleCase(`${paletteName.split(" ").slice(0, 2).join(" ").replace(/ &$/, "")} ${fx.label}`).slice(0, 48),
      rationale: shapeLabel
        ? `${shapeLabel} in ${paletteName.toLowerCase()} tones with ${fx.label.toLowerCase()} — ${m.label} mood.`
        : `${fx.label} on ${paletteName.toLowerCase()} with ${typography.replace(/-/g, " ")} type — a ${m.label} feel.`,
      spec,
      basePalette,
    });
  }
  return out;
}

function rotate<T>(arr: readonly T[], by: number): T[] {
  return [...arr.slice(by), ...arr.slice(0, by)];
}

/** Palette taken straight from the website's colour roles (page background, text, brand colour). */
export function paletteFromBrand(site: SiteContext): CardPalette | null {
  const b = site.brand;
  if (!b || (!b.background && !b.primary)) return null;
  const dark = site.scheme === "dark" || (!!b.background && isDark(b.background));
  const background = b.background ?? (dark ? "#0b0b0c" : "#ffffff");
  const ink = b.text ?? (dark ? "#f4f4f5" : "#111111");
  const accent = b.primary ?? ink;
  return {
    background,
    surface: mix(background, accent, 0.08),
    ink,
    muted: mix(ink, background, 0.42),
    accent,
    accent2: b.secondary ?? mix(accent, background, 0.4),
  };
}

/**
 * The closest the catalog gets to the website itself: its colours, a typography near its fonts,
 * its logo, calm surface. Offered first whenever a site was analysed.
 */
export function brandMatchVariant(req: GenerateRequest, site: SiteContext, custom: boolean): FallbackVariant | null {
  if (custom) return null;
  const palette = paletteFromBrand(site);
  if (!palette) return null;
  const typography: TypographyId = typographyForFonts(site.fonts)[0] ?? "swiss";
  const hasLogo = !!req.logoUrl;
  const layout: LayoutId = hasLogo ? "classic" : "corner";
  const effect: EffectId = "soft-gradient";
  if (req.avoid?.includes(`${layout}|${effect}|${typography}`)) return null;
  const spec: Record<string, unknown> = {
    format: site.brand?.corners === "sharp" ? "eu-standard" : "credit",
    orientation: req.preferences?.orientation ?? "landscape",
    layout,
    typography,
    animation: req.preferences?.animated === false ? "none" : "tilt",
    finish: isDark(palette.background) ? "soft-touch" : "matte",
    palette,
    background: { effect, intensity: 0.35 },
    content: {},
    back: { enabled: true, style: hasLogo ? "logo" : "qr" },
  };
  return {
    name: `${site.siteName ?? site.title?.split(/\s[|–—-]\s/)[0]?.trim() ?? "Brand"} Match`.slice(0, 48),
    rationale: "Built from the website's own colours, fonts and logo so it reads as part of the same brand.",
    spec,
    basePalette: palette,
  };
}
