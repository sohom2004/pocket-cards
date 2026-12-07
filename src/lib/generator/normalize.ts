/**
 * Coerce arbitrary (LLM) output into a valid CardSpec.
 * Unknown ids are snapped, colours normalised, contrast enforced, and user
 * content always wins over model content. Invented contact details are dropped.
 */
import {
  ANIMATIONS,
  EFFECTS,
  FINISHES,
  FORMATS,
  LAYOUTS,
  PALETTES,
  TYPOGRAPHY,
  getEffect,
  type AnimationId,
  type EffectId,
  type FinishId,
  type FormatId,
  type LayoutId,
  type TypographyId,
} from "../catalog";
import { DEFAULT_SPEC } from "../defaults";
import type { CardBack, CardContent, CardPalette, CardSpec, CustomShape, GenerateRequest, Orientation, SocialLink } from "../types";
import { contrast, ensureContrast, hexToHsl, hslToHex, isDark, mix, parseColor } from "./color";
import type { SiteContext } from "./context";
import { socialPlatformFor } from "./context";
import { cleanCustomShape } from "./custom";
import { CardSpecSchema, SOCIAL_PLATFORMS } from "./schema";

/* ------------------------------ id snapping ----------------------------- */

const SYNONYMS = {
  effect: {
    gradient: "soft-gradient", "linear-gradient": "soft-gradient", "two-tone": "soft-gradient", flat: "solid", plain: "solid",
    glass: "liquid-glass", frosted: "frosted-layers", glassmorphism: "liquid-glass", translucent: "liquid-glass",
    "frosted-glass": "frosted-layers", layers: "frosted-layers", "glass-layers": "frosted-layers",
    holo: "holographic", iridescent: "pearl", nacre: "pearl", "mother-of-pearl": "pearl", opal: "pearl", opalescent: "pearl",
    metal: "brushed-metal", metallic: "brushed-metal", steel: "brushed-metal", "stainless": "brushed-metal",
    chrome: "liquid-metal", mercury: "liquid-metal", "liquid-chrome": "liquid-metal", "molten": "liquid-metal",
    aluminum: "anodized", aluminium: "anodized", "anodised": "anodized", "brushed-aluminium": "anodized", "bead-blasted": "anodized",
    ti: "titanium", "brushed-titanium": "titanium",
    porcelain: "ceramic", enamel: "ceramic", lacquer: "ceramic", "glossy-ceramic": "ceramic",
    crystal: "sapphire", "glass-slab": "sapphire", "sapphire-glass": "sapphire", quartz: "sapphire",
    satin: "silk", fabric: "silk", velvet: "silk", drape: "silk",
    spectrum: "prism", rainbow: "prism", dispersion: "prism", refraction: "prism",
    spot: "spotlight", flashlight: "spotlight", "light-pool": "spotlight",
    glow: "halo", "ring-light": "halo", "backlight": "halo", "rim-light": "halo",
    noise: "grain", "film-grain": "grain", texture: "paper", "cotton-paper": "paper", letterpress: "paper", linen: "paper",
    stone: "marble", granite: "marble", "carbon-fiber": "carbon", "carbon-fibre": "carbon",
    contour: "topographic", "contour-lines": "topographic", map: "topographic", blueprint: "grid", lines: "grid",
    halftone: "dot-matrix", dots: "dot-matrix", wave: "waves", pcb: "circuit", stars: "starfield", space: "starfield",
    lights: "bokeh", photo: "image", picture: "image", "background-image": "image",
    "mesh-gradient": "mesh", blobs: "mesh", "northern-lights": "aurora", sheen: "shimmer", "light-sweep": "shimmer",
  } as Record<string, string>,
  typography: {
    serif: "classic-serif", classic: "classic-serif", traditional: "classic-serif", book: "classic-serif",
    sans: "swiss", "sans-serif": "swiss", grotesk: "swiss", helvetica: "swiss", inter: "swiss", neutral: "swiss", corporate: "swiss",
    humanist: "modern-humanist", friendly: "modern-humanist", rounded: "modern-humanist", manrope: "modern-humanist",
    didone: "luxe", luxury: "luxe", fashion: "luxe", playfair: "luxe", elegant: "editorial", magazine: "editorial",
    "instrument-serif": "editorial", fraunces: "soft-serif", warm: "soft-serif", "soft": "soft-serif",
    "space-grotesk": "geometric", geometric: "geometric", modern: "geometric", startup: "geometric",
    syne: "avant", expressive: "avant", display: "avant", unbounded: "futurist", futuristic: "futurist", wide: "futurist",
    mono: "engineer", monospace: "engineer", code: "engineer", "jetbrains-mono": "engineer",
    "ibm-plex-mono": "technical", tech: "technical",
  } as Record<string, string>,
  layout: {
    left: "classic", standard: "classic", default: "classic", center: "centered", centred: "centered", symmetric: "centered",
    "two-column": "split", columns: "split", minimal: "corner", minimalist: "corner", poster: "stacked", bold: "stacked",
    initials: "monogram", "side-bar": "sidebar", strip: "sidebar", stripe: "sidebar", avatar: "badge", "id-badge": "badge", circle: "badge",
  } as Record<string, string>,
  animation: {
    static: "none", still: "none", off: "none", "3d": "tilt", "3d-tilt": "tilt", hover: "tilt", levitate: "float", floating: "float",
    gloss: "shine", sweep: "shine", shimmer: "shine", "fade-in": "reveal", fade: "reveal", pulse: "breathe", glow: "breathe",
    flipping: "flip", depth: "parallax", "depth-parallax": "parallax", layers: "parallax", magnet: "magnetic", attract: "magnetic",
    "product-reveal": "unveil", keynote: "unveil", entrance: "unveil",
  } as Record<string, string>,
  finish: {
    "soft-matte": "soft-touch", velvet: "soft-touch", "ultra-matte": "soft-touch", glossy: "gloss", lacquer: "gloss", varnish: "gloss",
    "spot-uv": "spot-gloss", "spot-varnish": "spot-gloss", "gold-foil": "foil", metallic: "foil", "hot-foil": "foil",
    embossed: "emboss", deboss: "emboss", debossed: "emboss", letterpress: "emboss", bevel: "chamfer", "diamond-cut": "chamfer",
    "polished-edge": "chamfer", glass: "glass-edge", rim: "glass-edge", edge: "glass-edge",
  } as Record<string, string>,
  format: {
    standard: "us-standard", us: "us-standard", "us-card": "us-standard", "business-card": "us-standard", eu: "eu-standard",
    euro: "eu-standard", european: "eu-standard", "credit-card": "credit", cr80: "credit", wallet: "credit", "rounded": "credit",
    round: "circle", "pill-shaped": "pill", capsule: "pill", narrow: "slim", tiny: "mini", "cut-corners": "notched", chamfered: "notched",
    "event-ticket": "ticket", shape: "custom", "custom-shape": "custom",
  } as Record<string, string>,
};

function lev(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

const slugish = (s: string) => s.toLowerCase().trim().replace(/[_\s/]+/g, "-").replace(/[^a-z0-9-]/g, "");

/** Snap a free-form value to the closest valid id. Returns `fallback` if nothing is reasonably close. */
export function snapId<T extends string>(
  value: unknown,
  items: ReadonlyArray<{ id: string; label?: string }>,
  synonyms: Record<string, string>,
  fallback: T,
): T {
  if (typeof value !== "string" || !value.trim()) return fallback;
  const v = slugish(value);
  const ids = items.map((i) => i.id);
  if (ids.includes(v)) return v as T;
  const byLabel = items.find((i) => i.label && slugish(i.label) === v);
  if (byLabel) return byLabel.id as T;
  if (synonyms[v] && ids.includes(synonyms[v])) return synonyms[v] as T;
  // token-level synonyms / containment ("dark-brushed-metal" → brushed-metal)
  const containing = ids.filter((id) => v.includes(id)).sort((a, b) => b.length - a.length);
  if (containing.length) return containing[0] as T;
  for (const tok of v.split("-")) {
    if (ids.includes(tok)) return tok as T;
    if (synonyms[tok] && ids.includes(synonyms[tok])) return synonyms[tok] as T;
  }
  let best: string | null = null;
  let bestScore = Infinity;
  for (const id of ids) {
    const d = lev(v, id) / Math.max(v.length, id.length);
    if (d < bestScore) {
      bestScore = d;
      best = id;
    }
  }
  return best && bestScore <= 0.45 ? (best as T) : fallback;
}

export const snap = {
  format: (v: unknown, fb: FormatId = DEFAULT_SPEC.format) => snapId<FormatId>(v, FORMATS, SYNONYMS.format, fb),
  effect: (v: unknown, fb: EffectId = DEFAULT_SPEC.background.effect) => snapId<EffectId>(v, EFFECTS, SYNONYMS.effect, fb),
  typography: (v: unknown, fb: TypographyId = DEFAULT_SPEC.typography) => snapId<TypographyId>(v, TYPOGRAPHY, SYNONYMS.typography, fb),
  layout: (v: unknown, fb: LayoutId = DEFAULT_SPEC.layout) => snapId<LayoutId>(v, LAYOUTS, SYNONYMS.layout, fb),
  animation: (v: unknown, fb: AnimationId = DEFAULT_SPEC.animation) => snapId<AnimationId>(v, ANIMATIONS, SYNONYMS.animation, fb),
  finish: (v: unknown, fb: FinishId = DEFAULT_SPEC.finish) => snapId<FinishId>(v, FINISHES, SYNONYMS.finish, fb),
};

/** Static stand-ins for animated effects when the user asked for no motion. */
export const STATIC_EQUIVALENT: Partial<Record<EffectId, EffectId>> = {
  aurora: "mesh", holographic: "pearl", shimmer: "soft-gradient", waves: "topographic", circuit: "grid",
  starfield: "grain", bokeh: "mesh", titanium: "brushed-metal", sapphire: "liquid-glass", pearl: "soft-gradient",
  silk: "soft-gradient", prism: "liquid-glass", spotlight: "grain", "liquid-metal": "brushed-metal",
  "frosted-layers": "liquid-glass", halo: "mesh",
};

export function staticEffect(effect: EffectId): EffectId {
  if (!getEffect(effect).animated) return effect;
  const s = STATIC_EQUIVALENT[effect];
  return s && !getEffect(s).animated ? s : "soft-gradient";
}

/* -------------------------------- palette ------------------------------- */

/**
 * Make a palette legible: derive missing slots and enforce ink ≥ 4.5:1 and
 * muted ≥ 3:1 against the background. Hues are never changed — cards may be
 * any colour (vivid, pastel, neon, light or dark); only lightness is nudged
 * when legibility requires it.
 */
export function polishPalette(raw: Partial<Record<keyof CardPalette, unknown>> | undefined, base: CardPalette): CardPalette {
  const get = (k: keyof CardPalette) => parseColor(raw?.[k]);
  const background = get("background") ?? base.background;
  const dark = isDark(background);
  const surface = get("surface") ?? (dark ? mix(background, "#ffffff", 0.08) : mix(background, "#000000", 0.07));
  let ink = get("ink") ?? (contrast("#ffffff", background) >= contrast("#111111", background) ? "#ffffff" : "#111111");
  // When the model's ink fails, overshoot to 7:1 so the name reads crisply, not just legally.
  if (contrast(ink, background) < 4.5) ink = ensureContrast(ink, background, 7);
  let muted = get("muted") ?? mix(ink, background, 0.35);
  if (contrast(muted, background) < 3) muted = ensureContrast(muted, background, 4);
  if (contrast(muted, ink) < 1.15) muted = ensureContrast(mix(ink, background, 0.35), background, 3);
  let accent = get("accent") ?? base.accent;
  // The accent must still be visible on the background (keeps its hue).
  if (contrast(accent, background) < 1.5) accent = ensureContrast(accent, background, 2);
  const accent2 = get("accent2") ?? deriveAccent2(accent, background);
  return { background, surface, ink, muted, accent, accent2 };
}

function deriveAccent2(accent: string, bg: string): string {
  const h = hexToHsl(accent);
  return hslToHex({ h: (h.h + 18) % 360, s: h.s * 0.7, l: isDark(bg) ? Math.max(0.3, h.l - 0.22) : Math.min(0.75, h.l + 0.15) });
}

/* -------------------------------- content ------------------------------- */

export interface ContentPolicy {
  /** Lowercased text that literally appeared in user input or on the website. */
  corpus: string;
  /** Same corpus with non-digits stripped, to verify phone numbers. */
  digits: string;
  site?: SiteContext | null;
}

export function buildContentPolicy(req: GenerateRequest, site?: SiteContext | null): ContentPolicy {
  const parts = [
    JSON.stringify(req.content ?? {}),
    req.description ?? "",
    req.website ?? "",
    site?.text ?? "",
    site?.title ?? "",
    site?.description ?? "",
    (site?.emails ?? []).join(" "),
    (site?.phones ?? []).join(" "),
    (site?.socials ?? []).map((s) => s.url).join(" "),
  ];
  const corpus = parts.join(" \n ").toLowerCase();
  return { corpus, digits: corpus.replace(/\D/g, ""), site };
}

const str = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : undefined;
};

const words = (s: string | undefined, n: number) => (s ? s.split(" ").slice(0, n).join(" ").replace(/[,;:–—-]+$/, "") : undefined);

const hostOf = (u: string) => {
  try {
    return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

function cleanSocials(raw: unknown, policy: ContentPolicy | null): SocialLink[] {
  if (!Array.isArray(raw)) return [];
  const out: SocialLink[] = [];
  for (const s of raw.slice(0, 12)) {
    if (!s || typeof s !== "object") continue;
    const r = s as Record<string, unknown>;
    let url = str(r.url, 300);
    if (!url) continue;
    if (!/^https?:\/\//i.test(url)) url = `https://${url.replace(/^\/+/, "")}`;
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) continue;
    if (policy) {
      const bare = url.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
      if (!policy.corpus.includes(bare)) continue;
    }
    const platformRaw = str(r.platform, 20)?.toLowerCase();
    const platform = (SOCIAL_PLATFORMS as readonly string[]).includes(platformRaw ?? "")
      ? (platformRaw as SocialLink["platform"])
      : platformRaw === "twitter"
        ? "x"
        : socialPlatformFor(url) ?? "other";
    const label = str(r.label, 80);
    out.push(label ? { platform, url, label } : { platform, url });
  }
  return out;
}

/**
 * Merge model content with user content. User always wins; model contact
 * details are only kept when they literally appeared in user input / site text.
 */
export function mergeContent(model: unknown, req: GenerateRequest, policy: ContentPolicy): CardContent {
  const m = (model && typeof model === "object" ? model : {}) as Record<string, unknown>;
  const u = req.content ?? {};
  const site = policy.site;

  const modelEmail = str(m.email, 254)?.toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(modelEmail ?? "") && policy.corpus.includes(modelEmail!) ? modelEmail : undefined;
  const modelPhone = str(m.phone, 40);
  const phoneDigits = modelPhone?.replace(/\D/g, "") ?? "";
  // Compare the trailing 9 digits so "+44 20…" matches "020…" (country-code / trunk prefix differences).
  const phone = phoneDigits.length >= 7 && policy.digits.includes(phoneDigits.slice(-9)) ? modelPhone : undefined;
  const modelSite = str(m.website, 300);
  const allowedHosts = [hostOf(req.website ?? ""), site ? hostOf(site.url) : ""].filter(Boolean);
  const website = modelSite && allowedHosts.includes(hostOf(modelSite)) ? modelSite.replace(/^https?:\/\//i, "").replace(/\/$/, "") : undefined;
  const modelAddress = str(m.address, 300);
  const address = modelAddress && policy.corpus.includes(modelAddress.toLowerCase()) ? modelAddress : undefined;

  const userSocials = cleanSocials(u.socials, null);
  const modelSocials = cleanSocials(m.socials, policy);
  // Personal profiles on a company website (linkedin.com/in/…) usually belong to someone else.
  const siteSocials = (site?.socials ?? []).filter((s) => !userSocials.some((x) => x.platform === s.platform) && !/linkedin\.com\/in\//i.test(s.url));
  const socials = userSocials.length ? userSocials : modelSocials.length ? modelSocials : siteSocials.slice(0, 3);

  const fallbackWebsite = req.website ? req.website.replace(/^https?:\/\//i, "").replace(/\/$/, "") : undefined;

  const content: CardContent = {
    name: str(u.name, 80) ?? str(m.name, 80) ?? str(site?.siteName, 80) ?? "Your Name",
    title: str(u.title, 100) ?? words(str(m.title, 100), 6),
    company: str(u.company, 100) ?? str(m.company, 100) ?? str(site?.siteName, 100),
    tagline: str(u.tagline, 140) ?? words(str(m.tagline, 140), 6),
    email: str(u.email, 254) ?? email,
    phone: str(u.phone, 40) ?? phone,
    website: str(u.website, 300) ?? website ?? fallbackWebsite,
    address: str(u.address, 300) ?? address,
    socials,
  };
  const logo = req.logoUrl ?? u.logoUrl;
  if (logo) content.logoUrl = logo;
  if (u.avatarUrl) content.avatarUrl = u.avatarUrl;
  // Drop empty optionals so the spec stays tidy.
  for (const k of Object.keys(content) as Array<keyof CardContent>) {
    if (content[k] === undefined) delete content[k];
  }
  if (content.company && content.company === content.name) delete content.company;
  return content;
}

/* ---------------------------------- spec -------------------------------- */

export interface NormalizeContext {
  req: GenerateRequest;
  policy: ContentPolicy;
  /** Palette used to fill missing slots. */
  basePalette?: CardPalette;
  custom: boolean;
  /** Used when the model supplies no usable customShape. */
  fallbackShape?: (palette: CardPalette, orientation: Orientation) => CustomShape;
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : undefined;
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Does the user want the reference image itself as the card background? */
/**
 * An effect the user explicitly asked for in their own words ("ripple background", "marble").
 * Only the description and custom prompt are read (never website text), first match wins.
 */
const EFFECT_WORDS: Array<[RegExp, EffectId]> = [
  [/\bripple|\bconcentric|\bwater ?rings?\b/, "ripple"],
  [/\bwav(e|y)/, "waves"],
  [/\bmarble/, "marble"],
  [/\btopograph|\bcontour lines?/, "topographic"],
  [/\bholo(graphic|gram)?\b|\biridescen/, "holographic"],
  [/\baurora|\bnorthern lights/, "aurora"],
  [/\bcarbon( fib(re|er))?\b/, "carbon"],
  [/\bstar ?field|\bstarry|\bgalaxy/, "starfield"],
  [/\bbokeh/, "bokeh"],
  [/\bblueprint|\bgrid (lines|background|pattern)/, "grid"],
  [/\bcircuit|\bpcb\b/, "circuit"],
  [/\bbrushed (metal|steel|aluminium|aluminum)/, "brushed-metal"],
  [/\btitanium/, "titanium"],
  [/\b(frosted|liquid) glass|\bglassmorph/, "liquid-glass"],
  [/\bhalftone|\bdot (matrix|pattern)/, "dot-matrix"],
  [/\bfilm grain|\bgrainy|\bnoise texture/, "grain"],
  [/\b(mesh|blurred|soft) gradients?|\bgradients?\b/, "mesh"],
];

/**
 * Style instructions the user typed. Only Premium's custom prompt counts: Standard mode is fully
 * automatic (recipes + brand colours), so words in the business description never change the look.
 */
export function userStyleText(req: GenerateRequest): string {
  return req.mode === "custom" ? (req.customPrompt ?? "").toLowerCase() : "";
}

export function requestedEffect(req: GenerateRequest): EffectId | undefined {
  const text = userStyleText(req);
  for (const [re, id] of EFFECT_WORDS) if (re.test(text)) return id;
  return undefined;
}

/** "Use my company/brand colours" — the accents must then be the brand's own colours. */
export function wantsBrandColours(req: GenerateRequest): boolean {
  const text = userStyleText(req);
  return /\b(my|our|company|brand|business|logo)('s)? (own )?(brand |company )?colou?rs?\b/.test(text);
}

export function wantsImageBackground(req: GenerateRequest): boolean {
  if (!req.referenceImageUrl) return false;
  if (req.preferences?.effect === "image") return true;
  const d = `${req.description ?? ""} ${req.customPrompt ?? ""}`.toLowerCase();
  return /\b(as|for) (the )?(card )?background\b|\b(use|put) (this|the|my) (image|photo|picture|picture)\b|\bphoto background\b|\bimage background\b|\bbackground (image|photo)\b/.test(d);
}

export function normalizeSpec(raw: unknown, ctx: NormalizeContext): { spec: CardSpec; warnings: string[] } {
  const warnings: string[] = [];
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const { req } = ctx;
  const prefs = req.preferences ?? {};
  const bgRaw = (r.background && typeof r.background === "object" ? r.background : { effect: r.background ?? r.effect }) as Record<string, unknown>;

  // format / orientation
  let format = snap.format(prefs.format ?? r.format);
  if (ctx.custom) format = "custom";
  else if (format === "custom") format = "credit";
  let orientation: Orientation = prefs.orientation ?? (r.orientation === "portrait" ? "portrait" : "landscape");
  if (format === "circle") orientation = "landscape";

  // palette
  const base = ctx.basePalette ?? DEFAULT_SPEC.palette;
  const palette = polishPalette((r.palette && typeof r.palette === "object" ? r.palette : {}) as Record<string, unknown>, base);

  // background effect
  let effect = snap.effect(prefs.effect ?? requestedEffect(req) ?? bgRaw.effect);
  const background: CardSpec["background"] = {
    effect,
    intensity: clamp(num(bgRaw.intensity) ?? 0.6, 0.15, 1),
  };
  const useImage = wantsImageBackground(req);
  if (useImage && req.referenceImageUrl) {
    effect = "image";
    background.effect = "image";
    background.imageUrl = req.referenceImageUrl;
  } else if (effect === "image") {
    const img = req.referenceImageUrl ?? req.assetUrls?.[0];
    if (img) background.imageUrl = img;
    else {
      background.effect = "mesh";
      warnings.push("Model chose an image background without an image; used mesh instead.");
    }
  }

  // animation
  let animation = snap.animation(r.animation);
  if (prefs.animated === false) {
    animation = "none";
    background.effect = staticEffect(background.effect);
  }

  const back: CardBack = { enabled: true, style: "qr" };
  if (r.back && typeof r.back === "object") {
    const b = r.back as Record<string, unknown>;
    if (b.enabled === false) back.enabled = false;
    if (b.style === "logo" || b.style === "text" || b.style === "pattern" || b.style === "qr") back.style = b.style;
    const t = str(b.text, 200);
    if (t) back.text = t;
    if (back.style === "text" && !back.text) back.style = "qr";
    if (back.style === "logo" && !(req.logoUrl ?? req.content?.logoUrl)) back.style = "qr";
  }

  const spec: CardSpec = {
    version: 1,
    format,
    orientation,
    layout: snap.layout(r.layout),
    typography: snap.typography(prefs.typography ?? r.typography),
    palette,
    background,
    animation,
    finish: snap.finish(r.finish),
    content: mergeContent(r.content, req, ctx.policy),
    back,
  };
  const radius = num(r.cornerRadiusMm);
  if (radius !== undefined && format !== "circle" && format !== "pill") spec.cornerRadiusMm = clamp(radius, 0, 8);

  if (ctx.custom) {
    const shape = cleanCustomShape(r.customShape, orientation, palette);
    if (shape) spec.customShape = shape;
    else if (ctx.fallbackShape) {
      spec.customShape = ctx.fallbackShape(palette, orientation);
      warnings.push("Model's custom shape was missing or invalid; used a built-in shape.");
    } else {
      spec.format = "credit";
      warnings.push("No usable custom shape; fell back to a standard format.");
    }
  }

  const parsed = CardSpecSchema.safeParse(spec);
  if (!parsed.success) {
    warnings.push("Spec failed validation after normalisation; defaults applied.");
    return { spec: { ...DEFAULT_SPEC, palette, content: spec.content.name ? { name: spec.content.name, socials: [] } : DEFAULT_SPEC.content }, warnings };
  }
  return { spec: parsed.data as CardSpec, warnings };
}

/** Pick the curated palette nearest to a colour (used by the fallback generator). */
export function nearestPaletteId(hex: string): string {
  const h = hexToHsl(hex);
  let best: string = PALETTES[0].id;
  let bestD = Infinity;
  for (const p of PALETTES) {
    const k = hexToHsl(p.accent);
    const dh = Math.min(Math.abs(k.h - h.h), 360 - Math.abs(k.h - h.h)) / 180;
    const d = dh * 2 + Math.abs(k.l - h.l) + Math.abs(k.s - h.s);
    if (d < bestD) {
      bestD = d;
      best = p.id;
    }
  }
  return best;
}
