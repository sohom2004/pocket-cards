/**
 * Design recipes: the "art director" path for AI generation.
 *
 * Letting a model freely combine 31 effects, 8 layouts, 11 type sets and six hex colours gave
 * cards that looked random: borrowed example palettes, busy textures behind small text, loud
 * finish/effect stacks. Here the model only makes the decisions it is good at — which direction
 * suits this person, which brand colour, light or dark, the short copy — and code turns that into
 * a card from hand-tuned recipes whose layout, type, texture, finish and intensity are known to
 * work together. Palettes are derived in code from one or two brand colours with fixed tonal
 * steps and contrast rules, and enforceDesignRules() checks every final spec.
 *
 * Custom-shape (premium) generation keeps the free-form prompt in prompt.ts.
 */
import type { AnimationId, EffectId, FinishId, FormatId, LayoutId, TypographyId } from "../catalog";
import type { CardPalette, CardSpec, GenerateRequest } from "../types";
import { contrast, distance, ensureContrast, hexToHsl, hslToHex, isNeutral, mix, parseColor } from "./color";
import type { SiteContext } from "./context";

export type Tone = "light" | "dark" | "bold";

export interface Recipe {
  id: string;
  label: string;
  /** One line for the model: the look and who it suits. */
  look: string;
  /** Words matched against the brief when ranking recipes offline or replacing duplicates. */
  keywords: string[];
  layouts: LayoutId[];
  typography: TypographyId[];
  effect: EffectId;
  intensity: number;
  finish: FinishId;
  animation: AnimationId;
  format: FormatId;
  tones: Tone[];
  /** Neutral base the light/dark background leans toward (keeps "paper" recipes warm, tech cool). */
  lightBase?: string;
  darkBase?: string;
  /** Brand colour to use when neither the user nor the model gives a usable one. */
  defaultColor: string;
}

export const RECIPES: Recipe[] = [
  { id: "editorial", label: "Editorial", look: "elegant high-contrast serif name, airy layout, cotton paper. Consultants, writers, photographers, architects, coaches.", keywords: ["consult", "writer", "author", "photograph", "architect", "coach", "editor", "journal", "elegant", "timeless", "portrait", "wedding"], layouts: ["stacked", "centered"], typography: ["editorial"], effect: "paper", intensity: 0.3, finish: "matte", animation: "tilt", format: "eu-standard", tones: ["light", "dark"], lightBase: "#f4efe6", darkBase: "#141210", defaultColor: "#8a5a3c" },
  { id: "swiss", label: "Swiss Minimal", look: "big confident grotesk name, strict alignment, flat colour, nothing extra. Tech, product, finance, design, corporate.", keywords: ["tech", "product", "software", "startup", "finance", "fintech", "design", "corporate", "clean", "minimal", "no fluff", "manager", "analyst"], layouts: ["stacked", "sidebar"], typography: ["swiss"], effect: "solid", intensity: 0.3, finish: "matte", animation: "tilt", format: "us-standard", tones: ["light", "dark", "bold"], lightBase: "#f5f5f3", darkBase: "#111214", defaultColor: "#2f5bea" },
  { id: "engineer", label: "Engineer", look: "grotesk name with monospaced details over a faint blueprint grid. Developers, data, security, hardware, research.", keywords: ["engineer", "developer", "backend", "frontend", "code", "data", "security", "devops", "hardware", "research", "technical", "github", "ml", "ai"], layouts: ["sidebar", "stacked"], typography: ["technical", "engineer"], effect: "grid", intensity: 0.16, finish: "matte", animation: "tilt", format: "credit", tones: ["dark", "light"], lightBase: "#f2f3f1", darkBase: "#0f1214", defaultColor: "#3ddc97" },
  { id: "noir-luxe", label: "Noir Luxe", look: "centred Didone name with metallic foil on near-black. Luxury property, jewellery, fine dining, fashion, private clients.", keywords: ["luxury", "luxe", "premium", "jewel", "fashion", "fine dining", "private", "exclusive", "high-end", "boutique", "hotel", "penthouse"], layouts: ["centered", "monogram"], typography: ["luxe"], effect: "soft-gradient", intensity: 0.35, finish: "foil", animation: "parallax", format: "credit", tones: ["dark"], darkBase: "#0c0c0e", defaultColor: "#c9a96a" },
  { id: "heritage", label: "Heritage", look: "traditional book serif, letterpress paper, embossed details. Law, accounting, audit, banking, academia, established firms.", keywords: ["law", "lawyer", "legal", "attorney", "account", "audit", "tax", "bank", "finance", "conservative", "reliable", "trust", "professor", "academic", "firm", "associates"], layouts: ["centered", "stacked"], typography: ["classic-serif"], effect: "paper", intensity: 0.25, finish: "emboss", animation: "tilt", format: "eu-standard", tones: ["light", "dark"], lightBase: "#f3efe6", darkBase: "#121417", defaultColor: "#1f3a5f" },
  { id: "craft", label: "Craft", look: "warm characterful soft serif, colour panel, light film grain. Food, coffee, bakeries, makers, small-batch brands.", keywords: ["coffee", "roast", "bake", "bakery", "food", "chef", "restaurant", "cafe", "craft", "handmade", "maker", "small batch", "earthy", "farm", "brew", "wine", "ceramic"], layouts: ["split", "stacked"], typography: ["soft-serif"], effect: "grain", intensity: 0.25, finish: "matte", animation: "tilt", format: "eu-standard", tones: ["light", "bold"], lightBase: "#f3ece1", defaultColor: "#b5562f" },
  { id: "calm", label: "Calm", look: "rounded humanist sans, centred, lots of air, soft gradient. Healthcare, dentists, wellness, yoga, therapy, education, family services.", keywords: ["health", "dentist", "dental", "doctor", "clinic", "wellness", "yoga", "therapy", "therap", "care", "calm", "soft", "friendly", "teacher", "school", "kids", "pediatric", "family", "nurse", "breath", "retreat", "natural"], layouts: ["centered", "badge"], typography: ["modern-humanist"], effect: "soft-gradient", intensity: 0.3, finish: "soft-touch", animation: "float", format: "credit", tones: ["light"], lightBase: "#f4f5f2", defaultColor: "#4f8a7a" },
  { id: "poster", label: "Poster", look: "oversized expressive name on a bold flat colour. Creative studios, events, music, illustrators, loud personal brands.", keywords: ["creative", "studio", "agency", "event", "music", "illustrat", "artist", "bold", "playful", "colourful", "colorful", "fun", "festival", "dj", "animation", "motion"], layouts: ["stacked"], typography: ["avant", "geometric"], effect: "solid", intensity: 0.3, finish: "spot-gloss", animation: "tilt", format: "us-standard", tones: ["bold", "dark"], defaultColor: "#ff5a36" },
  { id: "monogram", label: "Monogram", look: "large initials as the artwork with quiet details beside them. Personal brands, advisors, artists, founders.", keywords: ["personal", "founder", "advisor", "artist", "freelance", "independent", "signature", "brand"], layouts: ["monogram"], typography: ["editorial", "luxe", "geometric"], effect: "soft-gradient", intensity: 0.3, finish: "foil", animation: "tilt", format: "credit", tones: ["dark", "light", "bold"], lightBase: "#f3f0ea", darkBase: "#101012", defaultColor: "#b08d57" },
  { id: "titanium", label: "Titanium", look: "brushed titanium surface, crisp grotesk, polished edge. Executives, premium tech, automotive, private equity.", keywords: ["executive", "ceo", "cto", "director", "premium", "automotive", "car", "equity", "investor", "venture", "aviation", "titanium", "metal"], layouts: ["stacked", "sidebar"], typography: ["swiss", "technical"], effect: "titanium", intensity: 0.4, finish: "chamfer", animation: "tilt", format: "credit", tones: ["dark"], darkBase: "#16171a", defaultColor: "#9fb3c8" },
  { id: "pearl", label: "Pearl", look: "barely-there pearl sheen, delicate serif, centred. Beauty, weddings, events, florists, fashion.", keywords: ["beauty", "makeup", "bridal", "wedding", "event", "planner", "florist", "flower", "fashion", "salon", "spa", "skin", "nail", "soft", "delicate"], layouts: ["centered"], typography: ["editorial", "soft-serif"], effect: "pearl", intensity: 0.35, finish: "soft-touch", animation: "float", format: "credit", tones: ["light"], lightBase: "#f6f1ee", defaultColor: "#c27c8e" },
  { id: "glow", label: "Glow", look: "soft blended colour light, modern geometric sans. Startups, apps, creative tech, marketing, content creators.", keywords: ["startup", "app", "saas", "marketing", "growth", "creator", "content", "social", "digital", "modern", "vibrant", "colourful", "colorful", "playful"], layouts: ["stacked", "centered"], typography: ["geometric"], effect: "mesh", intensity: 0.5, finish: "gloss", animation: "tilt", format: "credit", tones: ["dark", "bold", "light"], darkBase: "#0d0b14", defaultColor: "#7b5cff" },
  { id: "aurora", label: "Aurora", look: "slow drifting light over a dark base, wide display type, glass edge. Music, gaming, web3, nightlife, motion and film.", keywords: ["music", "producer", "gaming", "game", "web3", "crypto", "nightlife", "club", "motion", "film", "video", "animation", "vfx", "night", "neon"], layouts: ["centered", "stacked"], typography: ["futurist", "avant"], effect: "aurora", intensity: 0.45, finish: "glass-edge", animation: "tilt", format: "credit", tones: ["dark"], darkBase: "#0a0a12", defaultColor: "#6ee7ff" },
  { id: "studio", label: "Studio Split", look: "solid colour panel holding the monogram or logo, clean sans details. Agencies, architects, real estate, small businesses.", keywords: ["agency", "architect", "real estate", "realtor", "property", "business", "shop", "store", "service", "studio", "interior", "build", "construction"], layouts: ["split"], typography: ["geometric", "swiss", "modern-humanist"], effect: "solid", intensity: 0.3, finish: "matte", animation: "tilt", format: "us-standard", tones: ["light", "dark"], lightBase: "#f5f4f1", darkBase: "#121314", defaultColor: "#1f4d46" },
  { id: "marble", label: "Marble", look: "soft veined stone, classic serif, foil name. Architecture, interiors, law, luxury real estate, galleries.", keywords: ["marble", "stone", "interior", "architect", "gallery", "luxury", "real estate", "property", "estate", "law", "classic"], layouts: ["centered", "stacked"], typography: ["classic-serif", "luxe"], effect: "marble", intensity: 0.22, finish: "foil", animation: "tilt", format: "eu-standard", tones: ["light", "dark"], lightBase: "#f1efea", darkBase: "#111111", defaultColor: "#a2834e" },
  { id: "ceramic", label: "Ceramic", look: "deep glossy colour with a studio reflection, crisp sans. Product design, premium consumer brands, salons, studios.", keywords: ["product", "industrial", "consumer", "brand", "salon", "barber", "studio", "glossy", "sleek", "modern"], layouts: ["stacked", "sidebar"], typography: ["swiss", "modern-humanist"], effect: "ceramic", intensity: 0.45, finish: "gloss", animation: "tilt", format: "credit", tones: ["dark", "bold"], darkBase: "#0f1012", defaultColor: "#c2410c" },
];

const BY_ID = new Map(RECIPES.map((r) => [r.id, r]));

/* --------------------------------- palette -------------------------------- */

/**
 * Build a full palette from one brand colour (plus an optional second) and a tone.
 * Backgrounds are tinted neutrals leaning toward the recipe's base, so a brand colour reads as an
 * accent on a calm field; "bold" puts the brand colour itself on the whole card.
 */
export function buildPalette(recipe: Recipe, tone: Tone, brand: string, second?: string | null): CardPalette {
  const { h, s } = hexToHsl(brand);
  const tint = Math.min(s, 0.3);
  if (tone === "bold") {
    const ink = contrast("#ffffff", brand) >= contrast("#111111", brand) ? "#ffffff" : hslToHex({ h, s: Math.min(s, 0.4), l: 0.08 });
    const accent = second && contrast(second, brand) >= 3 ? second : mix(ink, brand, 0.08);
    return {
      background: brand,
      surface: mix(brand, contrast("#ffffff", brand) >= contrast("#111111", brand) ? "#000000" : "#ffffff", 0.12),
      ink: ensureContrast(ink, brand, 4.5),
      muted: ensureContrast(mix(ink, brand, 0.22), brand, 4.5),
      accent,
      accent2: second ?? mix(brand, "#000000", 0.25),
    };
  }
  if (tone === "dark") {
    const field = hslToHex({ h, s: Math.min(tint, 0.28), l: 0.08 });
    const background = recipe.darkBase ? mix(recipe.darkBase, field, 0.45) : field;
    const ink = hslToHex({ h, s: Math.min(tint, 0.12), l: 0.95 });
    return {
      background,
      surface: mix(mix(background, "#ffffff", 0.05), brand, 0.1),
      ink: ensureContrast(ink, background, 7),
      muted: ensureContrast(hslToHex({ h, s: Math.min(tint, 0.1), l: 0.7 }), background, 4.5),
      accent: ensureContrast(brand, background, 4),
      accent2: second ? ensureContrast(second, background, 2) : hslToHex({ h, s, l: 0.28 }),
    };
  }
  const field = hslToHex({ h, s: Math.min(tint, 0.25), l: 0.955 });
  const background = recipe.lightBase ? mix(recipe.lightBase, field, 0.35) : field;
  const ink = hslToHex({ h, s: Math.min(tint, 0.25), l: 0.11 });
  return {
    background,
    surface: mix(background, brand, 0.12),
    ink: ensureContrast(ink, background, 7),
    muted: ensureContrast(hslToHex({ h, s: Math.min(tint, 0.14), l: 0.38 }), background, 4.5),
    accent: ensureContrast(brand, background, 3),
    accent2: second ? ensureContrast(second, background, 1.6) : hslToHex({ h, s: Math.min(s, 0.5), l: 0.82 }),
  };
}

/* ---------------------------------- prompt -------------------------------- */

export function buildDirectionSystemPrompt(): string {
  const recipes = RECIPES.map((r) => `${r.id}: ${r.look} Tones: ${r.tones.join("/")}. Layouts: ${r.layouts.join("/")}.`).join("\n");
  return `You are the art director of a premium business card studio. You do NOT draw the card: you pick a proven design direction for this person and give the brand colour and copy. The studio's designers build the card from your choice, so pick what genuinely fits the person's field and the vibe they asked for.

Reply with ONE JSON object and nothing else:
{"variants":[{"name":"2-4 word design name","rationale":"max 18 words, why it suits them","recipe":"id","layout":"one of the recipe's layouts","tone":"light|dark|bold","brand":"#rrggbb","second":"#rrggbb or empty","title":"","tagline":""}]}

DIRECTIONS (recipe ids)
${recipes}

RULES
- Each variant uses a DIFFERENT recipe. Offer real choice: e.g. one quiet/classic, one modern, one with more character — all believable for this person.
- tone must be one the recipe lists. Mix light and dark across variants unless the brand clearly calls for one.
- brand: ONE specific, characterful colour for this person's brand (e.g. a deep teal, terracotta, oxblood, cobalt, saffron, sage) — never plain black, white or grey. If the user or their website gives brand colours, use those exactly. Variants may use different brand colours unless a brand colour is given.
- second: optional supporting colour that harmonises with brand, or "".
- title: the given title, or a plain job title of max 5 words if none was given.
- tagline: max 6 plain words, specific to them, or "" (empty is better than a cliché). No buzzwords, no emojis, no exclamation marks.
- NEVER invent contact details, names or companies.`;
}

export function buildDirectionUserPrompt(req: GenerateRequest, site: SiteContext | null, n: number, usedRecipes: string[]): string {
  const lines: string[] = [`Choose ${n} direction${n > 1 ? "s" : ""}.`];
  if (req.description?.trim()) lines.push(`About the person/business and the vibe they want: ${req.description.trim().slice(0, 1200)}`);
  const c = req.content ?? {};
  const known = Object.fromEntries(Object.entries({ name: c.name, title: c.title, company: c.company, tagline: c.tagline }).filter(([, v]) => typeof v === "string" && v.trim()));
  if (Object.keys(known).length) lines.push(`Card details (fixed): ${JSON.stringify(known)}`);
  if (site) {
    const parts = [
      site.siteName && `name: ${site.siteName}`,
      site.description && `description: ${site.description}`,
      site.colors.length && `brand colours: ${site.colors.join(", ")}`,
      site.brand?.primary && `primary brand colour: ${site.brand.primary}`,
      site.scheme && `the site is ${site.scheme}`,
      site.fonts.length && `fonts: ${site.fonts.join(", ")} (serif → editorial/heritage/marble/noir-luxe, mono → engineer, sans → swiss/studio/glow)`,
      site.text && `page text: ${site.text.slice(0, 700)}`,
    ].filter(Boolean);
    lines.push(`Their website ${site.url}\n${parts.join("\n")}\nStay faithful to this brand: use its colours as brand/second.`);
  }
  if (req.referenceColors?.length) lines.push(`Brand colours from their logo/reference image: ${req.referenceColors.slice(0, 6).join(", ")} — use these as brand/second.`);
  const p = req.preferences;
  if (p?.typography || p?.effect) lines.push(`The user fixed ${[p.typography && `typography=${p.typography}`, p.effect && `background=${p.effect}`].filter(Boolean).join(" and ")}; pick directions that suit it.`);
  if (usedRecipes.length) lines.push(`They already saw these directions and want different ones: ${usedRecipes.join(", ")}. Do not use them.`);
  lines.push("Return JSON only.");
  return lines.join("\n\n");
}

/* ------------------------------ direction → spec ----------------------------- */

export interface Direction {
  name?: unknown;
  rationale?: unknown;
  recipe?: unknown;
  layout?: unknown;
  tone?: unknown;
  brand?: unknown;
  second?: unknown;
  title?: unknown;
  tagline?: unknown;
}

const words = (s: string) => s.toLowerCase();

/** Recipes ranked by how well their keywords match the brief (stable order on ties). */
export function rankRecipes(text: string): Recipe[] {
  const t = ` ${words(text)} `;
  return RECIPES.map((r, i) => ({ r, i, score: r.keywords.reduce((a, k) => a + (t.includes(k) ? 1 : 0), 0) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.r);
}

/** Recipe ids whose effect+typography appear in an avoid list ("layout|effect|typography"). */
export function recipesInAvoid(avoid: string[] | undefined): string[] {
  if (!avoid?.length) return [];
  const used = new Set<string>();
  for (const a of avoid) {
    const [layout, effect, typography] = a.split("|");
    for (const r of RECIPES) {
      if (r.effect === effect && r.typography.includes(typography as TypographyId) && r.layouts.includes(layout as LayoutId)) used.add(r.id);
    }
  }
  return [...used];
}

/** Recipe whose every layout × typography combination was already shown. */
function exhausted(r: Recipe, avoid: Set<string>): boolean {
  return r.layouts.every((l) => r.typography.every((t) => avoid.has(`${l}|${r.effect}|${t}`)));
}

export interface DirectionContext {
  req: GenerateRequest;
  site: SiteContext | null;
  /** Non-neutral brand colours known from the user or the website, most important first. */
  brandColors: string[];
}

/**
 * Turn the model's directions into raw specs for normalizeSpec. Enforces: known recipe, distinct
 * recipes, a tone the recipe supports, a mix of light and dark, layouts/type from the recipe,
 * unseen combinations for "more variations", and faithful brand colours.
 */
export function directionsToSpecs(dirs: Direction[], n: number, ctx: DirectionContext): Array<{ name: string; rationale: string; spec: Record<string, unknown> }> {
  const { req, site, brandColors } = ctx;
  const brief = `${req.description ?? ""} ${req.content?.title ?? ""} ${req.content?.company ?? ""} ${site?.description ?? ""}`;
  const ranked = rankRecipes(brief);
  const avoid = new Set(req.avoid ?? []);
  const used = new Set<string>();
  // Calm, soft, friendly briefs read as light cards; dark ones there feel heavy.
  const wantsLight = /\b(calm|soft|light|airy|bright|friendly|gentle|natural|fresh|pastel)\b/i.test(req.description ?? "");
  const out: Array<{ name: string; rationale: string; spec: Record<string, unknown> }> = [];

  const nextRecipe = () => ranked.find((r) => !used.has(r.id) && !exhausted(r, avoid)) ?? ranked.find((r) => !used.has(r.id)) ?? ranked[0];

  for (const d of dirs.slice(0, n)) {
    let recipe = BY_ID.get(String(d.recipe ?? "").trim().toLowerCase());
    if (!recipe || used.has(recipe.id) || exhausted(recipe, avoid)) recipe = nextRecipe();
    used.add(recipe.id);

    // layout × typography: the model's layout if the recipe allows it, else the first unseen combo
    const wantLayout = recipe.layouts.find((l) => l === d.layout) ?? recipe.layouts[0];
    const combos = [wantLayout, ...recipe.layouts.filter((l) => l !== wantLayout)].flatMap((l) => recipe!.typography.map((t) => [l, t] as const));
    // Prefer an unseen combination with a layout no other variant in this set uses.
    const usedLayouts = new Set(out.map((v) => v.spec.layout));
    const fresh = combos.filter(([l, t]) => !avoid.has(`${l}|${recipe!.effect}|${t}`));
    const [layout, typography] = fresh.find(([l]) => !usedLayouts.has(l)) ?? fresh[0] ?? combos[0];

    let tone: Tone = recipe.tones.includes(d.tone as Tone) ? (d.tone as Tone) : recipe.tones[0];
    if (wantsLight && tone === "dark" && recipe.tones.includes("light")) tone = "light";

    // Brand colour: the model's pick, snapped to a known brand colour when one exists.
    let brand = parseColor(d.brand);
    if (!brand || isNeutral(brand)) brand = null;
    if (brandColors.length) {
      const near = brand ? brandColors.find((b) => distance(b, brand!) < 70) : undefined;
      brand = near ?? brandColors[0];
    }
    brand ??= recipe.defaultColor;
    // Second colour: with two or more known brand colours it is always one of them (the model's
    // pick only chooses which); otherwise the model's suggestion if it is a real, distinct colour.
    let second = parseColor(d.second);
    const others = brandColors.filter((c) => c !== brand && distance(c, brand!) >= 40);
    if (others.length) {
      const wanted = second;
      second = (wanted && others.find((c) => distance(c, wanted) < 70)) || others[0];
    } else if (second && (isNeutral(second) || distance(second, brand) < 40)) second = null;

    // Variant 1 mirrors the website's own light/dark look.
    if (out.length === 0 && site?.scheme) {
      const want: Tone = site.scheme;
      if (recipe.tones.includes(want)) tone = want;
    }

    out.push({
      name: typeof d.name === "string" && d.name.trim() ? d.name : recipe.label,
      rationale: typeof d.rationale === "string" ? d.rationale : recipe.look,
      spec: {
        format: recipe.format,
        orientation: "landscape",
        layout,
        typography,
        animation: recipe.animation,
        finish: recipe.finish,
        palette: buildPalette(recipe, tone, brand, second),
        background: { effect: recipe.effect, intensity: recipe.intensity },
        content: { title: typeof d.title === "string" ? d.title : "", tagline: cleanTagline(d.tagline) },
        back: { enabled: true, style: "qr" },
      },
    });
  }

  // Light/dark mix: three cards of the same tone look like one design three times.
  if (out.length >= 2 && !site?.scheme && !wantsLight) {
    const tones = out.map((v) => (contrast("#ffffff", (v.spec.palette as CardPalette).background) > 4.5 ? "dark" : "light"));
    if (tones.every((t) => t === tones[0])) {
      const flip: Tone = tones[0] === "dark" ? "light" : "dark";
      for (let i = out.length - 1; i >= 1; i--) {
        const r = BY_ID.get(recipeOfSpec(out[i].spec));
        if (r?.tones.includes(flip)) {
          const p = out[i].spec.palette as CardPalette;
          out[i].spec.palette = buildPalette(r, flip, pickBrand(p, r), isNeutral(p.accent2 ?? "#808080") ? null : p.accent2);
          break;
        }
      }
    }
  }
  return out;
}

function recipeOfSpec(spec: Record<string, unknown>): string {
  const effect = (spec.background as { effect?: string })?.effect;
  return RECIPES.find((r) => r.effect === effect && r.layouts.includes(spec.layout as LayoutId) && r.typography.includes(spec.typography as TypographyId))?.id ?? "";
}

/** The brand colour a built palette was made from (accent on light/dark, background on bold). */
function pickBrand(p: CardPalette, r: Recipe): string {
  const cand = isNeutral(p.accent) ? p.background : p.accent;
  return isNeutral(cand) ? r.defaultColor : cand;
}

const CLICHES = /\b(excellence|solutions?|passion(ate)?|innovative|innovation|synergy|world[- ]class|best[- ]in[- ]class|cutting[- ]edge|next[- ]level|leverag\w*|empower\w*|unlock\w*|elevat\w*|journey)\b/i;

function cleanTagline(v: unknown): string {
  if (typeof v !== "string") return "";
  const t = v.replace(/[!\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").replace(/\s+/g, " ").trim().replace(/^["'“]|["'”]$/g, "");
  if (!t || CLICHES.test(t)) return "";
  const w = t.split(" ");
  return w.length > 7 ? "" : t;
}

/* ------------------------------ design rules ------------------------------ */

/** Textures drawn behind text: above these intensities small type starts to fight the pattern. */
const MAX_INTENSITY: Partial<Record<EffectId, number>> = {
  grid: 0.22, topographic: 0.22, "dot-matrix": 0.3, circuit: 0.3, waves: 0.3, paper: 0.4, grain: 0.35,
  marble: 0.3, carbon: 0.35, "brushed-metal": 0.4, titanium: 0.5, starfield: 0.45, bokeh: 0.45, holographic: 0.5,
  "frosted-layers": 0.4, prism: 0.35, spotlight: 0.5, ripple: 0.75, mesh: 0.6, aurora: 0.55, "liquid-metal": 0.5, ceramic: 0.55, pearl: 0.45, silk: 0.5,
};

/**
 * Final checks on any generated spec (AI or offline). Only taste and legibility are touched —
 * never the user's explicit choices or colours' hues.
 */
export function enforceDesignRules(spec: CardSpec, req: GenerateRequest): CardSpec {
  const prefs = req.preferences ?? {};
  const out: CardSpec = { ...spec, background: { ...spec.background }, palette: { ...spec.palette } };
  const p = out.palette;

  // Busy textures stay quiet behind text.
  const cap = MAX_INTENSITY[out.background.effect];
  if (cap !== undefined && out.background.effect !== prefs.effect) out.background.intensity = Math.min(out.background.intensity, cap);

  // Small type (role, contacts) uses muted: it needs body-text contrast, not just "visible".
  if (contrast(p.muted, p.background) < 4.5) p.muted = ensureContrast(p.muted, p.background, 4.5);
  if (contrast(p.ink, p.background) < 7) p.ink = ensureContrast(p.ink, p.background, 7);

  // Foil paints the name in the accent: it must read like the name, not like a watermark.
  if (out.finish === "foil" && contrast(p.accent, p.background) < 4.5) p.accent = ensureContrast(p.accent, p.background, 4.5);
  // Accent panels (split, sidebar) carry the monogram: keep them distinct from the card.
  if ((out.layout === "split" || out.layout === "sidebar") && contrast(p.accent, p.background) < 1.6) p.accent = ensureContrast(p.accent, p.background, 2);

  // Glossy finishes on top of animated material effects read as noise: one statement at a time.
  if ((out.finish === "gloss" || out.finish === "glass-edge") && ["holographic", "liquid-metal", "prism"].includes(out.background.effect)) out.finish = "matte";

  // The single-contact corner layout hides most details on a card that has them.
  const c = out.content;
  const contacts = [c.email, c.phone, c.website, c.address].filter(Boolean).length + (c.socials?.length ?? 0);
  if (out.layout === "corner" && contacts > 2) out.layout = "stacked";

  // A tagline that just repeats the title or company adds noise.
  if (c.tagline) {
    const t = c.tagline.toLowerCase();
    if ([c.title, c.company, c.name].some((x) => x && x.toLowerCase() === t)) out.content = { ...c, tagline: undefined };
  }
  return out;
}
