/**
 * Card generator orchestrator: context → LLM (or offline fallback) → normalise.
 */
import type { BrandProfile, CardPalette, GenerateRequest, GenerateResponse, Orientation } from "../types";
import { isNeutral, parseColor } from "./color";
import { analyzeBrand } from "./brand";
import type { SiteContext } from "./context";
import { BUILTIN_SHAPES, buildBuiltinShape, matchBuiltinShapes } from "./custom";
import { brandMatchVariant, fallbackVariants, paletteFromBrand, paletteFromColor, detectMoods } from "./fallback";
import { chat, extractJson, imageForModel, isLlmUsable, userMessage, type ChatMessage, type LlmConfig } from "./llm";
import { buildContentPolicy, normalizeSpec, type NormalizeContext } from "./normalize";
import { buildRepairPrompt, buildSystemPrompt, buildUserPrompt } from "./prompt";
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
  const brand = [...(req.referenceColors ?? []), ...(site?.colors ?? [])]
    .map((c) => parseColor(c))
    .filter((c): c is string => !!c && !isNeutral(c));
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
  if (isLlmUsable(user.llm)) {
    try {
      const raw = await runLlm(user.llm, req, site, n, custom);
      for (const v of raw.variants.slice(0, n)) {
        const { spec, warnings: w } = normalizeSpec(v.spec, nctx);
        w.forEach((x) => warnings.includes(x) || warnings.push(x));
        variants.push({ name: text(v.name, 60, "Untitled design"), rationale: text(v.rationale, 240, ""), spec });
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
      variants.push({ name: v.name, rationale: v.rationale, spec });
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

async function runLlm(cfg: LlmConfig, req: GenerateRequest, site: SiteContext | null, n: number, custom: boolean): Promise<LlmVariants> {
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
  const first = await chat(cfg, messages, { json: true, temperature: req.avoid?.length ? 1 : undefined, maxTokens: custom ? 12000 : 8000 });
  const attempt = parse(first);
  if (attempt.ok) return attempt.data;

  // One repair round with the validation errors.
  messages.push({ role: "assistant", content: first.slice(0, 6000) }, { role: "user", content: buildRepairPrompt(attempt.error) });
  const second = await chat(cfg, messages, { json: true, temperature: 0.3, maxTokens: custom ? 12000 : 8000 });
  const retry = parse(second);
  if (retry.ok) return retry.data;
  throw new Error("model output was not valid JSON");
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
