/**
 * Coerce arbitrary (LLM) output into a valid CardSpec.
 * Unknown ids are snapped, colours normalised, contrast enforced, and user
 * content always wins over model content. Invented contact details are dropped.
 *
 * Contents (line):
 *    42  Id snapping
 *   176  Palette
 *   237  Content: buildContentPolicy, siteSlogan, mergeContent
 *   395  Spec: normalizeSpec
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
import { toneOf } from "../client/color";
import { cleanMotion } from "../motion";
import { turnedTo } from "../restyle";
import type { CardBack, CardContent, CardPalette, CardSpec, CustomShape, GenerateRequest, Orientation, PictureTone, SocialLink } from "../types";
import { contrast, ensureContrast, hexToHsl, hslToHex, isDark, isNeutral, mix, parseColor } from "./color";
import type { SiteContext } from "./context";
import { socialPlatformFor } from "./context";
import { cleanCustomShape } from "./custom";
import { CardSpecSchema, SOCIAL_PLATFORMS } from "./schema";
import { askedColours } from "./rules";
import { bareUrl, corpusOf, phoneIn, said, saidProfile, saidTitle } from "./facts";
import { profileLink } from "./socials";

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
    border: "frame", framed: "frame", bordered: "frame", table: "ledger", grid: "ledger", footer: "band", banner: "band", huge: "headline", "big-name": "headline",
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

/** Did the website say anything about its colours, be it that they are neutral? */
export const showsColours = (site: SiteContext | null | undefined) => !!(site?.brand?.background || site?.brand?.primary || site?.colors.length);

/** Hues a brand's card may carry: its site's, its logo's and those the person supplied or asked for. Null when there is no brand to keep to. */
function ownHues({ req, policy: { site }, basePalette }: NormalizeContext): string[] | null {
  if ((!showsColours(site) && !(req.logoUrl ?? req.content?.logoUrl)) || askedColours(req).length) return null;
  const b = site?.brand;
  return [basePalette?.accent, basePalette?.accent2, basePalette?.background, b?.primary, b?.secondary, b?.background, ...(b?.backdrop?.colors ?? []), ...(site?.colors ?? []), ...(req.referenceColors ?? [])]
    .map((c) => parseColor(c)).filter((c): c is string => !!c && !isNeutral(c));
}

/** The colour itself if the brand has its hue, else a grey just as light. */
function keepHue(color: string, hues: string[]): string {
  const { h, s, l } = hexToHsl(color);
  // Cream and slate are greys to the eye, whatever their saturation says so near white or black.
  const pale = s * (1 - Math.abs(2 * l - 1)) < 0.09;
  const near = (c: string) => { const d = Math.abs(hexToHsl(c).h - h); return Math.min(d, 360 - d) <= 25; };
  return pale || isNeutral(color) || hues.some(near) ? color : hslToHex({ h, s: 0.03, l });
}

/** A model's palette without hues the brand does not have; a foreign accent gives way to the brand's own. */
function brandPalette(raw: Record<string, unknown>, base: CardPalette, hues: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => {
    const c = parseColor(v);
    if (!c) return [k, v];
    const kept = keepHue(c, hues);
    return [k, kept !== c && (k === "accent" || k === "accent2") ? base[k] ?? kept : kept];
  }));
}

/* -------------------------------- content ------------------------------- */

export interface ContentPolicy {
  /** Everything the user or the website wrote, ready for the lookups in facts.ts. */
  corpus: string;
  site?: SiteContext | null;
}

/** Every piece of text in a value, without the names of its fields. */
const texts = (v: unknown): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(texts) : []);

/** A job title from a model, if the person or their site wrote it. */
export function titleFrom(raw: unknown, policy: ContentPolicy): string | undefined {
  const title = words(str(raw, 100), 6);
  return title && saidTitle(title, policy.corpus) ? title : undefined;
}

export function buildContentPolicy(req: GenerateRequest, site?: SiteContext | null): ContentPolicy {
  const parts = [
    ...texts(req.content),
    req.description ?? "",
    req.customPrompt ?? "",
    req.website ?? "",
    site?.url ?? "",
    site?.text ?? "",
    site?.siteName ?? "",
    site?.title ?? "",
    site?.description ?? "",
    (site?.emails ?? []).join(" "),
    ...(site?.phones ?? []),
    (site?.socials ?? []).map((s) => s.url).join(" "),
  ];
  return { corpus: corpusOf(parts), site };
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
    if (policy && !saidProfile(url, policy.corpus)) continue;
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

/** Hosts that give every customer a subdomain: it is a project name, not a company. */
const SHARED_HOST = /\.(vercel|netlify|github|pages|web|herokuapp|wixsite|squarespace|webflow|framer|notion|blogspot|wordpress|myshopify)\.[a-z]+$/;

/** The site's name without the line some sites add to it ("Resend · Email for developers"); from the page title or the address when the site does not state it. */
export function siteLabel(site: SiteContext | null | undefined): string | undefined {
  const parts = (s: string | undefined) => (s ?? "").split(/\s+[|–—·•:-]\s+|:\s+/).map((x) => x.trim()).filter(Boolean);
  const said = parts(site?.siteName)[0];
  if (said || !site) return said;
  const hostname = URL.canParse(site.url) ? new URL(site.url).hostname.replace(/^www\./, "").toLowerCase() : "";
  const host = hostname.split(".")[0], bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  // "Patagonia Outdoor Clothing & Gear" on patagonia.com is Patagonia; "Node.js" on nodejs.org is Node.js.
  const title = parts(site.title), known = title.find((x) => host && bare(x) === bare(host)) ?? title.flatMap((x) => x.split(/\s+/)).find((x) => host && bare(x) === bare(host));
  if (known) return known;
  if (SHARED_HOST.test(hostname) || !host) return title.find((x) => x.length <= 28 && x.split(/\s+/).length <= 3);
  return host[0].toUpperCase() + host.slice(1);
}

/** The short line a website puts beside its name in the page title ("Raycast - Your shortcut to everything"), if it has one. */
export function siteSlogan(site: SiteContext | null | undefined): string | undefined {
  const name = siteLabel(site)?.toLowerCase();
  const parts = (site?.title ?? "").split(/\s+[|–—·-]\s+|:\s+/).map((s) => s.trim()).filter(Boolean);
  if (!name || parts.length !== 2) return undefined;
  const line = parts.find((s) => s.toLowerCase() !== name)?.replace(/[.\s]+$/, "");
  const count = line?.split(/\s+/).length ?? 0;
  // One word is a page name; a long line, a list or a superlative is written for search engines.
  if (!line || line.toLowerCase().includes(name) || count < 2 || count > 6 || line.length > 40 || /[,|&!#\d]|\b(home\s?page|home|official|welcome|website|site|best|top|leading|cheap|buy|online|login|contact|about us|services? in|near)\b/i.test(line)) return undefined;
  return line;
}

/**
 * Merge model content with user content. User always wins; a name, company or contact detail from
 * the model is only kept when it literally appeared in user input / site text.
 */
export function mergeContent(model: unknown, req: GenerateRequest, policy: ContentPolicy): CardContent {
  const m = (model && typeof model === "object" ? model : {}) as Record<string, unknown>;
  const u = req.content ?? {};
  const site = policy.site;

  const modelEmail = str(m.email, 254)?.toLowerCase();
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(modelEmail ?? "") && said(modelEmail!, policy.corpus) ? modelEmail : undefined;
  const modelPhone = str(m.phone, 40);
  const phone = modelPhone && phoneIn(modelPhone, policy.corpus);
  const modelSite = str(m.website, 300);
  const allowedHosts = [hostOf(req.website ?? ""), site ? hostOf(site.url) : ""].filter(Boolean);
  const modelHost = modelSite && allowedHosts.find((h) => h === hostOf(modelSite));
  // The right host with a page nobody wrote leads somewhere else: then the host alone.
  const website = modelHost && (said(bareUrl(modelSite), policy.corpus) ? modelSite.replace(/^https?:\/\//i, "").replace(/\/$/, "") : modelHost);
  const modelAddress = str(m.address, 300);
  const address = modelAddress && said(modelAddress, policy.corpus) ? modelAddress : undefined;

  const userSocials = cleanSocials(u.socials, null);
  const modelSocials = cleanSocials(m.socials, policy);
  // Personal profiles on a company website (linkedin.com/in/…) usually belong to someone else.
  const siteSocials = (site?.socials ?? []).filter((s) => !userSocials.some((x) => x.platform === s.platform) && !/linkedin\.com\/in\//i.test(s.url) && profileLink(s.url) !== null);
  const socials = userSocials.length ? userSocials : modelSocials.length ? modelSocials : siteSocials.slice(0, 3);

  // A link too long for a card is cut to its host: cut anywhere else it leads nowhere.
  const typed = req.website?.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
  const fallbackWebsite = typed && typed.length > 300 ? hostOf(typed) || undefined : typed || undefined;
  const own = (v: unknown, max: number) => { const s = str(v, max); return s && said(s, policy.corpus) ? s : undefined; };

  const content: CardContent = {
    name: str(u.name, 80) ?? own(m.name, 80) ?? str(siteLabel(site), 80) ?? "Your Name",
    title: str(u.title, 100) ?? titleFrom(m.title, policy),
    company: str(u.company, 100) ?? own(m.company, 100) ?? str(siteLabel(site), 100),
    // Printed words are the person's own or their site's, never the model's.
    tagline: str(u.tagline, 140) ?? siteSlogan(site),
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
  /** Tone of the person's own picture. Unset when there is none or it could not be read. */
  photoTone?: PictureTone;
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : undefined;
};

/** Up to five plain hex colours; anything else a model or an old client sends is dropped. */
function cleanColors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((c) => parseColor(c)).filter((c): c is string => !!c && /^#[0-9a-f]{6}$/.test(c)).slice(0, 5);
}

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
  const asked = (r.palette && typeof r.palette === "object" ? r.palette : {}) as Record<string, unknown>;
  // The engine hands in its own palette, which is the brand's already; anything else a model wrote.
  const hues = asked === (base as unknown) ? null : ownHues(ctx);
  let palette = polishPalette(hues ? brandPalette(asked, base, hues) : asked, base);

  // background effect
  const askedEffect = prefs.effect ?? requestedEffect(req);
  let effect = snap.effect(askedEffect ?? bgRaw.effect);
  const background: CardSpec["background"] = {
    effect,
    intensity: clamp(num(bgRaw.intensity) ?? 0.6, 0.15, 1),
  };
  // A design's own gradient colours travel with it, unless the user swapped in another effect.
  if (effect === snap.effect(bgRaw.effect)) {
    const colors = cleanColors(bgRaw.colors).map((c) => (hues ? keepHue(c, hues) : c));
    if (colors.length) background.colors = colors;
    const angle = num(bgRaw.angle);
    if (angle !== undefined) background.angle = clamp(angle, -360, 360);
    // Like the site's picture: read from the page, never a model's idea.
    const texture = ctx.policy.site?.brand?.backdrop?.pattern;
    if (texture && bgRaw.texture === texture) background.texture = texture;
  }
  // Movement read from the website. Still cards, or a texture of the person's own choice, only have it switched off.
  const motion = cleanMotion(bgRaw.motion);
  if (motion) background.motion = prefs.animated === false || askedEffect ? { ...motion, off: true } : motion;
  const useImage = wantsImageBackground(req);
  // The picture found behind the website is offered by the designer, never by a model.
  const siteImage = ctx.policy.site?.brand?.backdrop?.imageUrl;
  if (useImage && req.referenceImageUrl) {
    if (ctx.photoTone) palette = turnedTo(palette, ctx.photoTone);
    effect = "image";
    background.effect = "image";
    background.imageUrl = req.referenceImageUrl;
    background.colors = [palette.background];
    if (ctx.photoTone) background.imageTone = ctx.photoTone;
    delete background.angle;
    delete background.motion;
  } else if (effect === "image") {
    const img = siteImage && bgRaw.imageUrl === siteImage ? siteImage : req.referenceImageUrl ?? req.assetUrls?.[0];
    if (img) {
      background.imageUrl = img;
      // What the page's text stands on is as light as the picture, or it was measured in the picture (backdrop.ts).
      const tone = img === siteImage ? toneOf(ctx.policy.site!.brand!.backdrop!.base) : ctx.photoTone;
      if (tone) background.imageTone = tone;
      const soft = img === siteImage && ctx.policy.site?.brand?.backdrop?.soft;
      if (soft) background.soft = soft;
    } else {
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
    if (t && said(t, ctx.policy.corpus)) back.text = t;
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

  let parsed = CardSpecSchema.safeParse(spec);
  // One detail the schema refuses must not cost the person the others.
  const refused = parsed.success ? [] : [...new Set(parsed.error.issues.filter((i) => i.path[0] === "content" && i.path.length > 1 && i.path[1] !== "name").map((i) => String(i.path[1])))];
  if (refused.length) {
    spec.content = { ...Object.fromEntries(Object.entries(spec.content).filter(([k]) => !refused.includes(k))), socials: refused.includes("socials") ? [] : spec.content.socials } as CardContent;
    warnings.push(`Left out because it could not be read: ${refused.join(", ")}.`);
    parsed = CardSpecSchema.safeParse(spec);
  }
  if (!parsed.success) {
    warnings.push("Spec failed validation after normalisation; defaults applied.");
    return { spec: { ...DEFAULT_SPEC, palette, content: spec.content }, warnings };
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
