/**
 * Card generator orchestrator: context → LLM (or offline fallback) → normalise.
 */
import type { BrandProfile, CardPalette, CardSpec, GenerateRequest, GenerateResponse, Orientation, SiteLook } from "../types";
import { DEFAULT_SPEC } from "../defaults";
import { readDirections, readSpecs } from "./answers";
import { isNeutral, parseColor } from "./color";
import { analyzeBrand } from "./brand";
import { websiteProblem, type SiteContext } from "./context";
import { BUILTIN_SHAPES, buildBuiltinShape, matchBuiltinShapes } from "./custom";
import { designContext, designSet, enforceDesignRules, hasPanel, type DesignContext, type DesignedVariant, type Wish } from "./design";
import { distinctLayouts, fallbackVariants } from "./fallback";
import { measureLogo } from "./logo";
import { chat, configFor, imageForModel, isLlmUsable, LlmError, llmDeadline, modelChain, SWITCH_AFTER_MS, SWITCH_AFTER_MS_CARDS, TIMEOUT_MS, userMessage, type ChatMessage, type LlmConfig } from "./llm";
import { wholeCardOrder } from "./models";
import { buildContentPolicy, mergeContent, normalizeSpec, requestedEffect, wantsBrandColours, wantsImageBackground, type NormalizeContext } from "./normalize";
import { storedPictureTone } from "./photo";
import { buildDirectionSystemPrompt, buildDirectionUserPrompt, buildRepairPrompt, buildSystemPrompt, buildUserPrompt } from "./prompt";
import { raceModels, type RaceSeat } from "./race";
import { readBrief, siteRadius, type Reading } from "./rules";
import type { LlmVariants } from "./schema";
import { ownSurface, siteTheme, type SiteTheme } from "./theme";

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

/** One model's finished cards, with all that goes with them. Nothing of it counts before that model has won. */
interface Attempt { variants: Variant[]; design: DesignContext; notes: string[] }

const text = (v: unknown, max: number, fb: string) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ").slice(0, max) : fb);

export async function generateCards(input: GenerateRequest, user: GeneratorUser): Promise<GenerateResponse> {
  if (input.mode === "custom" && !user.premium) throw new PremiumRequiredError();
  const warnings: string[] = [];

  // Website brand analysis (cached per URL, so the wizard's preview call makes this free)
  let site: SiteContext | null = null;
  let profile: BrandProfile | null = null;
  if (input.website?.trim()) {
    try {
      ({ site, profile } = await analyzeBrand(input.website));
    } catch (e) {
      warnings.push(`${websiteProblem(input.website, e)} These designs use your description instead.`);
    }
  }
  return designCards(input, user, site, profile, warnings);
}

/** The website's background as a card would carry it, or null when it has none beyond a plain colour. */
export function siteLookOf(site: SiteContext): SiteLook | null {
  const req: GenerateRequest = { mode: "standard" };
  const own = ownSurface(siteTheme(site, readBrief(req, site)));
  return own && lookOn(DEFAULT_SPEC, own, req);
}

/** The website's background as it looks on this card, once the design rules have made the words readable on it. */
function lookOn(spec: CardSpec, own: SiteLook, req: GenerateRequest): SiteLook {
  const { palette, background } = enforceDesignRules({ ...spec, palette: own.palette, background: own.background }, req);
  return { palette, background };
}

/** What the card's owner can go back to in the editor. A card that carries the background already goes back to itself, panel colour included. */
function rememberedLook(spec: CardSpec, theme: SiteTheme, req: GenerateRequest): SiteLook | undefined {
  const [shaded, own] = [ownSurface(theme, true), ownSurface(theme)].map((s) => s && lookOn(spec, s, req));
  const paint = ({ effect, imageUrl, colors, texture }: CardSpec["background"]) => JSON.stringify([effect, imageUrl, colors, texture]);
  const carried = [shaded, own].find((l) => l && paint(l.background) === paint(spec.background));
  return carried ? { palette: spec.palette, background: carried.background } : shaded ?? undefined;
}

/** Everything after the website has been read; separate so designs can be tried on a given site. */
export async function designCards(input: GenerateRequest, user: GeneratorUser, readSite: SiteContext | null, profile: BrandProfile | null, warnings: string[] = []): Promise<GenerateResponse> {
  let req = input;
  // "Not at all": from here on the site has no background, so neither the rules nor a model can use it.
  const site = req.siteBackground === "none" && readSite?.brand?.backdrop ? { ...readSite, brand: { ...readSite.brand, backdrop: undefined } } : readSite;
  const n = Math.min(4, Math.max(1, Math.round(req.variants ?? 3)));
  const custom = req.mode === "custom";

  // Use the company's own logo when the user didn't upload one.
  const siteLogoUsed = !!profile?.logoUrl && !req.logoUrl && !req.content?.logoUrl && req.useSiteLogo !== false;
  if (siteLogoUsed) req = { ...req, logoUrl: profile!.logoUrl, content: { ...req.content, logoUrl: profile!.logoUrl } };

  const policy = buildContentPolicy(req, site);
  const logo = await measureLogo(req.logoUrl ?? req.content?.logoUrl);
  let design = designContext(req, site, mergeContent({}, req, policy), siteLogoUsed, logo);
  const measured = (spec: CardSpec, d: DesignContext = design): CardSpec => ({ ...spec, content: { ...spec.content, ...(d.content.logoMark && (!spec.content.logoUrl || spec.content.logoUrl === d.content.logoMark.url) ? { logoMark: d.content.logoMark } : {}), ...(d.content.lead ? { lead: d.content.lead } : {}) } });
  const brand = [...new Set([...(req.referenceColors ?? []), ...(site?.brand?.primary ? [site.brand.primary] : []), ...(site?.colors ?? [])]
    .map((c) => parseColor(c))
    .filter((c): c is string => !!c && !isNeutral(c)))];

  const shapeFor = (() => {
    const matched = matchBuiltinShapes(`${req.customPrompt ?? ""} ${req.description ?? ""}`);
    const shape = matched[0] ?? BUILTIN_SHAPES.find((s) => s.id === "hexagon")!;
    return (palette: CardPalette, orientation: Orientation) => buildBuiltinShape(shape, palette, orientation);
  })();
  // A model draws custom shapes with colours of its own, so there the website's background is put on afterwards.
  // A picture or an effect the person asked for comes first.
  const placed = custom && req.siteBackground && !wantsImageBackground(req) && !req.preferences?.effect && !requestedEffect(req) ? ownSurface(design.theme, true) : null;
  // A model may put the picture behind the words without being asked to.
  const picture = req.referenceImageUrl ?? req.assetUrls?.[0], photoTone = picture && (wantsImageBackground(req) || !req.quick) ? await storedPictureTone(picture) : undefined;
  const nctx: NormalizeContext = { req, policy, custom, fallbackShape: custom ? shapeFor : undefined, photoTone };

  const withFlat = (spec: CardSpec, flat: string | undefined): CardSpec => (flat && spec.content.logoMark ? { ...spec, content: { ...spec.content, logoMark: { ...spec.content.logoMark, flat } } } : spec);
  const note = (list: string[], into: string[] = warnings) => list.forEach((x) => into.includes(x) || into.push(x));
  /** A design from the engine → finished card. */
  const finish = (v: DesignedVariant, d: DesignContext = design, notes: string[] = warnings): Variant => {
    const { spec, warnings: w } = normalizeSpec(v.spec, { ...nctx, basePalette: v.basePalette });
    note(w, notes);
    if (v.dropLogo) delete spec.content.logoUrl;
    // On these layouts the accent is the panel, already checked against the gradient beside it.
    if (hasPanel(spec.layout)) spec.palette.accent = v.basePalette.accent;
    if (v.motif && !spec.customShape) spec.motif = v.motif;
    if (spec.motif && v.motifSide) spec.motifSide = v.motifSide;
    return { name: v.name, rationale: v.rationale, spec: enforceDesignRules(withFlat(measured(spec, d), v.flatLogo), req, d.logo) };
  };

  // AI path
  let variants: Variant[] = [];
  let source: GenerateResponse["source"] = "fallback";
  if (req.quick) {
    // The caller asked for the built-in designer: nothing to warn about.
  } else if (isLlmUsable(user.llm)) {
    const cfg = user.llm;
    // Reading the answer and building the cards is part of the attempt: a model whose answer can't be used hasn't won.
    const freeForm = async (model: string, seat: RaceSeat): Promise<Attempt> => {
      const raw = await runFreeForm(configFor(cfg, model), req, site, n, custom, seat, placed?.palette);
      const basePalette = designSet(design, 1)[0]?.basePalette;
      const notes: string[] = [];
      const made = raw.variants.slice(0, n).map((v, i): Variant => {
        const own = placed && (i === 0 || req.siteBackground === "all") ? placed : null;
        const { spec, warnings: w } = normalizeSpec(own ? { ...v.spec, palette: own.palette, background: own.background } : v.spec, { ...nctx, basePalette: own?.palette ?? basePalette });
        note(w, notes);
        // Movement and patterns come from the website, never from a model.
        if (!own) { delete spec.background.motion; delete spec.background.texture; }
        // Stock takes one colour of its own as the whole ground, and the words were measured on the palette's.
        if (!own && ["paper", "grain"].includes(spec.background.effect) && spec.background.colors?.length) spec.background.colors = [spec.palette.background];
        const radius = siteRadius(site?.brand?.corners, spec.format);
        if (radius !== undefined && !spec.customShape && spec.cornerRadiusMm === undefined) spec.cornerRadiusMm = radius;
        return { name: text(v.name, 60, "Untitled design"), rationale: text(v.rationale, 240, ""), spec: enforceDesignRules(measured(spec), req, design.logo) };
      });
      return { variants: made, design, notes };
    };
    const directions = async (model: string, seat: RaceSeat): Promise<Attempt> => {
      // The set the rules make on their own is on the screen already, so this one shows something else.
      const instant = designSet(design, n);
      const { wishes, reading } = await runDirections(configFor(cfg, model), design, n, seat, instant);
      // What the model understood goes through the same rules as the person's own words.
      const understood = designContext(req, site, mergeContent({}, req, policy), siteLogoUsed, logo, reading);
      const notes: string[] = [];
      // The rules complete the set when the model names fewer cards than asked.
      const made = designSet(understood, n, wishes, instant).map((v) => finish(v, understood, notes));
      if (wishes.length < n) notes.push(`Model returned ${wishes.length} of ${n} variants; filled the rest offline.`);
      return { variants: made, design: understood, notes };
    };
    const chain = modelChain(cfg);
    const [job, models, attempt, switchAfterMs] = custom || wantsFreeForm(req) ? ["cards", wholeCardOrder(cfg.baseUrl, chain), freeForm, SWITCH_AFTER_MS_CARDS] as const : ["ideas", chain, directions, SWITCH_AFTER_MS] as const;
    try {
      const won = await raceModels(models, attempt, { signal: llmDeadline(user.signal), limitMs: TIMEOUT_MS, switchAfterMs, job });
      ({ variants, design } = won);
      note(won.notes);
      source = "llm";
    } catch {
      // raceModels has logged why each model failed.
      warnings.push("The AI designer didn't answer this time, so these are our built-in designs. Please try again in a minute.");
    }
  } else if (!user.llm?.baseUrl || !user.llm?.model) {
    // Quietly offline: no provider configured. Mention it once for the UI.
    warnings.push("No AI provider configured; used the offline designer.");
  } else {
    warnings.push("AI provider is missing an API key; used the offline designer.");
  }

  // Offline designs, alone or to top up a short free-form answer
  if (variants.length < n) {
    if (source === "llm") warnings.push(`Model returned ${variants.length} of ${n} variants; filled the rest offline.`);
    // Next to a model's first card with the website's background, the engine's own first one would be a second.
    const from = placed ? variants.length : 0;
    variants.push(...fallbackVariants(design, n, custom).slice(from, from + n - variants.length).map((v) => finish(v)));
  }

  // "Use my company colours (as gradients)": accent and accent2 drive every gradient, ring and
  // foil, so they become the brand's two main colours (contrast is fixed up by the design rules).
  if (brand.length && wantsBrandColours(req)) {
    for (const v of variants) {
      v.spec = enforceDesignRules({ ...v.spec, palette: { ...v.spec.palette, accent: brand[0], accent2: brand[1] ?? v.spec.palette.accent2 } }, req, design.logo);
    }
  }

  if (placed && req.siteBackground === "all") {
    distinctLayouts(variants.map((v) => v.spec)).forEach((layout, i) => {
      if (layout !== variants[i].spec.layout) variants[i].spec = enforceDesignRules({ ...variants[i].spec, layout }, req, design.logo);
    });
  }
  if (ownSurface(design.theme)) for (const v of variants) v.spec.siteLook = rememberedLook(v.spec, design.theme!, req);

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

/** Custom shapes and photo backgrounds: the model writes whole specs. */
async function runFreeForm(cfg: LlmConfig, req: GenerateRequest, site: SiteContext | null, n: number, custom: boolean, seat: RaceSeat, ground?: CardPalette): Promise<LlmVariants> {
  let image: string | null = null;
  if (cfg.vision && req.referenceImageUrl) image = await imageForModel(req.referenceImageUrl).catch(() => null);
  // The prompt mentions the picture only to a model that gets it.
  const hasImage = !!image;
  // No reference image: let vision models see the website's own preview image instead.
  if (cfg.vision && !image && site?.ogImage) image = await imageForModel(site.ogImage).catch(() => null);
  const messages: ChatMessage[] = [
    { role: "system", content: buildSystemPrompt({ hasImage, custom }) },
    userMessage(buildUserPrompt({ req, site, variants: n, hasImage, custom, ground }), image),
  ];
  // "More variations" requests run hotter so the model explores further from earlier results.
  const first = await chat(cfg, messages, { temperature: req.avoid?.length ? 1 : undefined, maxTokens: custom ? 12000 : 8000, seat });
  const attempt = readSpecs(first);
  if (attempt.ok) return attempt.data;

  // One repair round with the validation errors.
  messages.push({ role: "assistant", content: first.slice(0, 6000) }, { role: "user", content: buildRepairPrompt(attempt.error) });
  const second = await chat(cfg, messages, { temperature: 0.3, maxTokens: custom ? 12000 : 8000, seat });
  const retry = readSpecs(second);
  if (retry.ok) return retry.data;
  throw new LlmError("model output was not valid JSON");
}

/** Image backgrounds need the free-form path: recipes don't place a photo. */
function wantsFreeForm(req: GenerateRequest): boolean {
  return req.preferences?.effect === "image" || wantsImageBackground(req);
}

/**
 * Art-director path: the model reads the brief and picks the ideas, a drawing and the words; the engine
 * builds the cards (design.ts). The JSON is small, so it is fast and cheap models get it right.
 */
async function runDirections(cfg: LlmConfig, design: DesignContext, n: number, seat: RaceSeat, instant: DesignedVariant[]): Promise<{ wishes: Wish[]; reading: Reading }> {
  const { req } = design;
  const messages: ChatMessage[] = [
    { role: "system", content: buildDirectionSystemPrompt(design) },
    { role: "user", content: buildDirectionUserPrompt(design, n, instant) },
  ];
  const first = await chat(cfg, messages, { temperature: req.avoid?.length ? 1 : 0.8, maxTokens: 3000, seat });
  let answer = readDirections(first);
  if (!answer) {
    messages.push({ role: "assistant", content: first.slice(0, 4000) }, { role: "user", content: 'That was not valid. Return only the JSON object {"variants":[...]} as specified.' });
    answer = readDirections(await chat(cfg, messages, { temperature: 0.3, maxTokens: 3000, seat }));
  }
  if (!answer) throw new LlmError("model output was not valid JSON");
  return { ...answer, wishes: answer.wishes.slice(0, n) };
}
