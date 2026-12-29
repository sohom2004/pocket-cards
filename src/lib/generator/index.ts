/**
 * Card generator orchestrator: context → LLM (or offline fallback) → normalise.
 */
import type { BrandProfile, CardPalette, GenerateRequest, GenerateResponse, Orientation } from "../types";
import { isNeutral, parseColor } from "./color";
import { analyzeBrand } from "./brand";
import type { SiteContext } from "./context";
import { BUILTIN_SHAPES, buildBuiltinShape, matchBuiltinShapes } from "./custom";
import { brandMatchVariant, fallbackVariants, paletteFromBrand, paletteFromColor, detectMoods } from "./fallback";
import { chat, extractJson, imageForModel, isLlmUsable, llmDeadline, userMessage, type ChatMessage, type LlmConfig } from "./llm";
import { buildContentPolicy, normalizeSpec, wantsBrandColours, wantsImageBackground, type NormalizeContext } from "./normalize";
import { buildRepairPrompt, buildSystemPrompt, buildUserPrompt } from "./prompt";
import { buildDirectionSystemPrompt, buildDirectionUserPrompt, directionsToSpecs, enforceDesignRules, recipesInAvoid, type Direction } from "./recipes";
import { LlmVariantsSchema, type LlmVariants } from "./schema";

export { sanitizeSvg, validatePath } from "./sanitize";
export { CardSpecSchema, GenerateRequestSchema } from "./schema";
export type { LlmConfig } from "./llm";

export class PremiumRequiredError extends Error {
  constructor() {
    super("premium_required");
    this.name = "PremiumRequiredError";
  }
}

export interface GeneratorUser {
  premium: boolean;
  /** Effective LLM config (user override or env). null/undefined → offline generator. */
  llm?: Partial<LlmConfig> | null;
  /** Aborts when the caller stops waiting. */
  signal?: AbortSignal;
}

type Variant = GenerateResponse["variants"][number];

const text = (v: unknown, max: number, fb: string) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : fb);

export async function generateCards(input: GenerateRequest, user: GeneratorUser): Promise<GenerateResponse> {
  let req = input;
  const n = Math.min(4, Math.max(1, Math.round(req.variants ?? 3)));
  const custom = req.mode === "custom";
  if (custom && !user.premium) throw new PremiumRequiredError();
  const warnings: string[] = [];

  // 1. Website brand analysis (cached per URL, so the wizard's preview call makes this free)
  let site: SiteContext | null = null;
  let profile: BrandProfile | null = null;
  if (req.website?.trim()) {
    try {
      ({ site, profile } = await analyzeBrand(req.website));
    } catch (e) {
      warnings.push(`Couldn't read the website (${(e as Error).message}); generated from your description instead.`);
    }
  }
  // Use the company's own logo when the user didn't upload one.
  if (profile?.logoUrl && !req.logoUrl && req.useSiteLogo !== false) {
    req = { ...req, logoUrl: profile.logoUrl, content: { ...req.content, logoUrl: profile.logoUrl } };
  }

  const policy = buildContentPolicy(req, site);
  const brand = [...new Set([...(req.referenceColors ?? []), ...(site?.brand?.primary ? [site.brand.primary] : []), ...(site?.colors ?? [])]
    .map((c) => parseColor(c))
    .filter((c): c is string => !!c && !isNeutral(c)))];
  const moodText = `${req.description ?? ""} ${site?.description ?? ""} ${site?.text?.slice(0, 400) ?? ""}`;
  const basePalette: CardPalette | undefined = (site && paletteFromBrand(site)) ?? (brand.length ? paletteFromColor(brand[0], detectMoods(moodText)[0].dark ? "dark" : "light") : undefined);

  const shapeFor = (() => {
    const matched = matchBuiltinShapes(`${req.customPrompt ?? ""} ${req.description ?? ""}`);
    const shape = matched[0] ?? BUILTIN_SHAPES.find((s) => s.id === "hexagon")!;
    return (palette: CardPalette, orientation: Orientation) => buildBuiltinShape(shape, palette, orientation);
  })();

  const nctx: NormalizeContext = { req, policy, basePalette, custom, fallbackShape: custom ? shapeFor : undefined };

  // 2. LLM path
  let variants: Variant[] = [];
  let source: GenerateResponse["source"] = "fallback";
  if (req.quick) {
    // The caller asked for the built-in designer: nothing to warn about.
  } else if (isLlmUsable(user.llm)) {
    try {
      const raw = await runLlm(user.llm, req, site, n, custom, brand, user.signal);
      for (const v of raw.variants.slice(0, n)) {
        const { spec, warnings: w } = normalizeSpec(v.spec, nctx);
        w.forEach((x) => warnings.includes(x) || warnings.push(x));
        variants.push({ name: text(v.name, 60, "Untitled design"), rationale: text(v.rationale, 240, ""), spec: enforceDesignRules(spec, req) });
      }
      if (variants.length) source = "llm";
    } catch (e) {
      variants = [];
      warnings.push(`AI generation failed (${(e as Error).message}); used the offline designer.`);
    }
  } else if (!user.llm?.baseUrl || !user.llm?.model) {
    // Quietly offline: no provider configured. Mention it once for the UI.
    warnings.push("No AI provider configured; used the offline designer.");
  } else {
    warnings.push("AI provider is missing an API key; used the offline designer.");
  }

  // 3. Fallback / top-up
  if (variants.length < n) {
    const match = site && !req.avoid?.length ? brandMatchVariant(req, site, custom) : null;
    const fb = [...(match ? [match] : []), ...fallbackVariants(req, site, n, custom)];
    if (source === "llm" && fb.length) warnings.push(`Model returned ${variants.length} of ${n} variants; filled the rest offline.`);
    for (const v of fb) {
      if (variants.length >= n) break;
      const { spec, warnings: w } = normalizeSpec(v.spec, { ...nctx, basePalette: v.basePalette });
      w.forEach((x) => warnings.includes(x) || warnings.push(x));
      variants.push({ name: v.name, rationale: v.rationale, spec: enforceDesignRules(spec, req) });
    }
  }

  // "Use my company colours (as gradients)": accent and accent2 drive every gradient, ring and
  // foil, so they become the brand's two main colours (contrast is fixed up by the design rules).
  if (brand.length && wantsBrandColours(req)) {
    for (const v of variants) {
      v.spec = enforceDesignRules({ ...v.spec, palette: { ...v.spec.palette, accent: brand[0], accent2: brand[1] ?? v.spec.palette.accent2 } }, req);
    }
  }

  // Echo the site's corner style on rectangular formats so the card feels like its buttons and cards.
  const corners = site?.brand?.corners;
  if (corners) {
    const radius = corners === "sharp" ? 0 : corners === "soft" ? 2.5 : 4.5;
    for (const v of variants) {
      if (v.spec.customShape || v.spec.cornerRadiusMm !== undefined) continue;
      if (["us-standard", "eu-standard", "credit", "square", "slim", "mini"].includes(v.spec.format)) v.spec.cornerRadiusMm = radius;
    }
  }

  const response: GenerateResponse = { variants, source };
  if (site) {
    response.context = {
      title: site.siteName ?? site.title,
      summary: site.description ?? (site.text ? site.text.slice(0, 220) : undefined),
      colors: site.colors,
      logoUrl: profile?.logoUrl ?? site.icons[0],
      brand: profile ?? undefined,
    };
  }
  if (warnings.length) response.warnings = warnings;
  return response;
}

async function runLlm(cfg: LlmConfig, req: GenerateRequest, site: SiteContext | null, n: number, custom: boolean, brandColors: string[], caller?: AbortSignal): Promise<LlmVariants> {
  // One time limit for the whole generation, so a repair round can't double the wait.
  const signal = llmDeadline(caller);
  if (!custom && !wantsFreeForm(req)) return runDirections(cfg, req, site, n, brandColors, signal);
  let image: string | null = null;
  if (cfg.vision && req.referenceImageUrl) image = await imageForModel(req.referenceImageUrl).catch(() => null);
  // No reference image: let vision models see the website's own preview image instead.
  if (cfg.vision && !image && site?.ogImage) image = await imageForModel(site.ogImage).catch(() => null);
  const hasImage = !!req.referenceImageUrl;
  const messages: ChatMessage[] = [
    { role: "system", content: buildSystemPrompt({ hasImage, custom }) },
    userMessage(buildUserPrompt({ req, site, variants: n, hasImage, custom }), image),
  ];
  // "More variations" requests run hotter so the model explores further from earlier results.
  const first = await chat(cfg, messages, { json: true, temperature: req.avoid?.length ? 1 : undefined, maxTokens: custom ? 12000 : 8000, signal });
  const attempt = parse(first);
  if (attempt.ok) return attempt.data;

  // One repair round with the validation errors.
  messages.push({ role: "assistant", content: first.slice(0, 6000) }, { role: "user", content: buildRepairPrompt(attempt.error) });
  const second = await chat(cfg, messages, { json: true, temperature: 0.3, maxTokens: custom ? 12000 : 8000, signal });
  const retry = parse(second);
  if (retry.ok) return retry.data;
  throw new Error("model output was not valid JSON");
}

/** Image backgrounds need the free-form path: recipes don't place a photo. */
function wantsFreeForm(req: GenerateRequest): boolean {
  return req.preferences?.effect === "image" || wantsImageBackground(req);
}

/**
 * Art-director path: the model picks recipes, a brand colour, a tone and copy; code builds the
 * card (see recipes.ts). Small JSON, so it is fast and cheap models get it right.
 */
async function runDirections(cfg: LlmConfig, req: GenerateRequest, site: SiteContext | null, n: number, brandColors: string[], signal: AbortSignal): Promise<LlmVariants> {
  const messages: ChatMessage[] = [
    { role: "system", content: buildDirectionSystemPrompt() },
    { role: "user", content: buildDirectionUserPrompt(req, site, n, recipesInAvoid(req.avoid)) },
  ];
  const read = (out: string): Direction[] | null => {
    try {
      let json = extractJson(out) as unknown;
      if (Array.isArray(json)) json = { variants: json };
      const list = (json as { variants?: unknown })?.variants;
      if (!Array.isArray(list)) return null;
      const dirs = list.filter((d): d is Direction => !!d && typeof d === "object");
      return dirs.length ? dirs : null;
    } catch {
      return null;
    }
  };
  const first = await chat(cfg, messages, { json: true, temperature: req.avoid?.length ? 1 : 0.8, maxTokens: 3000, signal });
  let dirs = read(first);
  if (!dirs) {
    messages.push({ role: "assistant", content: first.slice(0, 4000) }, { role: "user", content: 'That was not valid. Return only the JSON object {"variants":[...]} as specified.' });
    dirs = read(await chat(cfg, messages, { json: true, temperature: 0.3, maxTokens: 3000, signal }));
  }
  if (!dirs) throw new Error("model output was not valid JSON");
  return { variants: directionsToSpecs(dirs, n, { req, site, brandColors }) } as LlmVariants;
}

function parse(textOut: string): { ok: true; data: LlmVariants } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = extractJson(textOut);
  } catch (e) {
    return { ok: false, error: `Invalid JSON: ${(e as Error).message}` };
  }
  // Accept a bare array or a single spec as well.
  if (Array.isArray(json)) json = { variants: json };
  else if (json && typeof json === "object" && !("variants" in json) && ("palette" in json || "layout" in json)) {
    json = { variants: [{ spec: json }] };
  }
  // Variants that put spec fields at top level instead of under "spec".
  if (json && typeof json === "object" && Array.isArray((json as { variants?: unknown }).variants)) {
    (json as { variants: unknown[] }).variants = (json as { variants: unknown[] }).variants.map((v) =>
      v && typeof v === "object" && !("spec" in v) ? { name: (v as { name?: unknown }).name, rationale: (v as { rationale?: unknown }).rationale, spec: v } : v,
    );
  }
  const res = LlmVariantsSchema.safeParse(json);
  if (res.success) return { ok: true, data: res.data };
  return { ok: false, error: res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("\n") };
}
