/**
 * The design engine shared by the offline designer and the AI path.
 *
 * For each card of a set it lists every combination the rules allow (recipe or website surface ×
 * layout × type × format), lays the real text out in each (fit.ts), scores them and takes the
 * best. The AI's answer is only a set of wishes that raise some scores: it cannot pick something
 * that does not fit, does not suit the trade or hides the logo, and whatever it leaves out is
 * filled in by the rules. The seed breaks ties between equally good options, nothing else.
 *
 * Contents (line):
 *    32  Context, wishes and results
 *    92  Ideas and their layouts
 *   109  designContext
 *   165  designSet: the search
 *   355  Helpers: ideas, faces, names, shapes
 *   423  Looks from recipes and from the site, logo placement
 *   557  Last gate: enforceDesignRules
 */
import { emblemRatio, planFront } from "../../components/card/fit";
import { DEFAULT_SPEC } from "../defaults";
import type { AnimationId, EffectId, FinishId, LayoutId, TypographyId } from "../catalog";
import type { CardBackground, CardContent, CardPalette, CardSpec, GenerateRequest, MotifId } from "../types";
import { contrast, distance, ensureContrast, hexToHsl, hslToHex, isNeutral, luminance, mix, parseColor } from "./color";
import type { SiteContext } from "./context";
import { buildPalette, fieldColor, PLAYFUL_RECIPES, recipeBackground, RECIPE_BY_ID, RECIPES, strengthen, type Recipe, type Tone } from "./recipes";
import { allowedFormats, logoReads, logoSurface, panelForLogo, colorsFor, leadContact, askedColours, motifsFor, readBrief, siteRadius, STRUCTURE, tasteOf, temper, type Brief, type FieldColor, type FormatChoice, type LogoInfo, type Reading, type Taste } from "./rules";
import type { LogoFacts } from "./logo";
import { buildContentPolicy, staticEffect, titleFrom, wantsImageBackground } from "./normalize";
import { MOTIF_IDS } from "./schema";
import { moves, quietColors, siteTheme, themeSurfaces, type SiteTheme } from "./theme";

export interface DesignContext {
  req: GenerateRequest;
  site: SiteContext | null;
  brief: Brief;
  theme: SiteTheme | null;
  /** Non-neutral brand colours from the user's own logo or picture, most important first. */
  brandColors: string[];
  logo: LogoInfo | null;
  /** The site's logo has a symbol that can be drawn large, so it needs no borrowed drawing. */
  symbol: boolean;
  /** The text that will be on the card. */
  content: CardContent;
}

/** What the AI asked for on one card. Every field is optional and only trusted after checking. */
export interface Wish {
  name?: string;
  rationale?: string;
  recipe?: string;
  layout?: string;
  tone?: string;
  format?: string;
  brand?: string;
  second?: string;
  title?: string;
  /** Drawing for the card (a MotifId), and others that would do. */
  graphic?: string;
  others?: string[];
  /** What the card lives from. */
  idea?: Idea;
}

export interface DesignedVariant {
  name: string;
  rationale: string;
  /** Raw spec for normalizeSpec. */
  spec: Record<string, unknown>;
  basePalette: CardPalette;
  /** The logo cannot be read on this design: show the company name or initials instead. */
  dropLogo: boolean;
  /** The logo is shown as one flat shape in the text colour; this is the colour it stands for. */
  flatLogo?: string;
  /** Graphic from the trade, or the site's own symbol, for the empty part of the card. */
  motif?: MotifId;
  motifSide?: "left" | "right";
}

/** Layouts with an area painted in the accent colour. */
export const hasPanel = (layout: LayoutId) => layout === "split" || layout === "sidebar" || layout === "band";
/** Looks that say "engineering" out loud. */
const TECHNICAL = new Set(["blueprint", "engineer", "titanium"]);
/** The only layouts a round card can hold. */
const ROUND: LayoutId[] = ["centered", "frame", "badge"];
/** Surfaces calm enough to carry a graphic, and plain enough to need one. */
const PLAIN = new Set<EffectId>(["solid", "paper", "soft-gradient", "grain", "pearl"]);

/**
 * What a card is about: its lettering, a drawing, or its colour and material. A set has one of
 * each, so three cards are three ideas instead of one idea in three colours.
 */
export type Idea = "type" | "graphic" | "colour";
const IDEA_LAYOUTS: Record<Idea, Partial<Record<LayoutId, number>>> = {
  type: { headline: 1.7, marquee: 1.5, stacked: 1.2, ledger: 0.9, centered: 0.2, frame: 1.2, monogram: 0.4, split: -2.5, band: -2, sidebar: -2 },
  graphic: { figure: 1.6, split: 0.9, stacked: 0.3, classic: 0.3, band: 0.3 },
  colour: { marquee: 1.5, split: 0.8, band: 0.8, frame: 0.6, headline: 0.5, stacked: 0.4, ledger: -0.6, classic: -1 },
};
/** Recipes that are about a material or a light rather than flat stock. */
const MATERIAL = new Set(["noir-luxe", "marble", "glow", "aurora", "titanium", "pearl", "contour", "blueprint"]);

export function hashString(s: string): number {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  return (x ^ (x >>> 13)) >>> 0;
}

export function designContext(req: GenerateRequest, site: SiteContext | null, content: CardContent, siteLogoUsed: boolean, facts: LogoFacts | null = null, reading?: Reading): DesignContext {
  const brief = readBrief(req, site, reading);
  const url = req.logoUrl ?? req.content?.logoUrl;
  const own = [...new Set((req.referenceColors ?? []).map((c) => parseColor(c)).filter((c): c is string => !!c && !isNeutral(c)))];
  const hues = (facts?.look.colors ?? []).filter((c) => !isNeutral(c));
  const brandColors = own.length || !url ? own : hues;
  const many = !!facts?.many;
  // A logo without any colour is a black-and-white brand, with or without a website.
  const theme = siteTheme(site, brief, siteLogoUsed && many, {
    logo: many ? [] : brandColors, asked: askedColours(req), tone: facts?.look.tone ?? (siteLogoUsed ? site?.brand?.logoTone : undefined), boxed: facts?.look.opaque, mark: !!url,
    name: url && !brandColors.length ? content.company || content.name : undefined,
  });
  const seen = facts && { tone: facts.look.tone, opaque: facts.look.opaque, mono: !!facts.mark.mono, darkPart: facts.darkPart, tile: facts.tile, outline: facts.outline && !facts.mark.mono ? facts.look.colors[0] : undefined, color: facts.mark.mono ?? facts.look.colors[0] };
  const logo: LogoInfo | null = !url ? null : siteLogoUsed
    ? { tone: site?.brand?.logoTone ?? (theme?.dark ? "light" : undefined), opaque: site?.brand?.logoOpaque, color: theme?.primary ?? undefined, ...seen, own: false }
    : { ...seen, own: true };
  // On a picture or a shape of their own the white box of a logo stays a label with its margin.
  if (facts) content = { ...content, logoMark: req.mode === "custom" || wantsImageBackground(req) ? facts.mark : facts.trimmed ?? facts.mark };
  const lead = leadContact(req) ?? (reading?.lead && content[reading.lead] ? reading.lead : undefined);
  if (lead) content = { ...content, lead };
  const symbol = !!theme && !!facts && !facts.look.opaque && emblemRatio(facts.mark) !== null && canGrow(facts.mark);
  return { req, site, brief, theme, brandColors, logo, symbol, content };
}

interface Look {
  key: string;
  recipe: Recipe | null;
  label: string;
  why: string;
  tone: Tone;
  palette: CardPalette;
  background: CardBackground;
  finish: FinishId;
  animation: AnimationId;
  layouts: LayoutId[];
  typography: TypographyId[];
  soft: boolean;
  /** Score before layout, type and format. */
  base: number;
  /** The brand colour the look was built from. */
  lead?: string;
  /** Panel colours to try for split and sidebar layouts, best first. */
  panels: string[];
}

const RELATED_SERIF: TypographyId[] = ["editorial", "classic-serif", "luxe"];
const RELATED_SANS: TypographyId[] = ["swiss", "geometric", "modern-humanist"];
const SERIF = new Set<TypographyId>(["editorial", "classic-serif", "luxe", "soft-serif"]);

/** Layouts that keep the words together and leave most of a photo clear, best first. */
const ON_PHOTO: LayoutId[] = ["classic", "centered", "split", "badge", "sidebar", "ledger"];

/**
 * Design `n` cards that differ from each other and from everything in `req.avoid`. `instant` is the
 * set the person already sees beside this one: its drawings and compositions are not repeated.
 */
export function designSet(ctx: DesignContext, n: number, wishes: Wish[] = [], instant: DesignedVariant[] = []): DesignedVariant[] {
  const { req, brief, theme, logo, symbol, content } = ctx;
  const seedText = `${req.seed ?? ""}|${content.name}|${content.company ?? ""}|${req.description ?? ""}|${req.website ?? ""}|${req.avoid?.length ?? 0}${instant.length ? "|second" : ""}`;
  /** 0..1, the same for the same seed and label whatever order things are tried in. */
  const dice = (label: string) => hashString(`${seedText}|${label}`) / 4294967296;
  const p = req.preferences ?? {};
  /** The effect the finished card will carry: the person's own choice, and a still one where they want no movement. */
  const shownEffect = (effect: EffectId) => (p.animated === false ? staticEffect(p.effect ?? effect) : p.effect ?? effect);
  const avoid = new Set([...(req.avoid ?? []), ...instant.map((v) => `${v.spec.layout}|${shownEffect((v.spec.background as CardBackground).effect)}|${v.spec.typography}`)]);
  // On the person's own picture the picture is the graphic.
  const onPhoto = !!req.referenceImageUrl && wantsImageBackground(req);
  const lines = [content.email, content.phone, content.website, content.address].filter(Boolean).length;
  const sparse = lines <= 1;
  // People who ask for bold see the bold card first.
  const order = brief.vibe.bold && !brief.field.conservative && !theme ? [2, 1, 0, 1] : [0, 1, 2, 1];
  const taste = tasteOf(brief.field);

  const palette: FieldColor[] = [...colorsFor(brief)].sort((a, b) => dice(`colour ${a.name}`) - dice(`colour ${b.name}`));
  if (brief.vibe.warm) palette.sort((a, b) => Number(isWarm(b.brand)) - Number(isWarm(a.brand)));

  const policy = buildContentPolicy(req, ctx.site);
  const title = wishes.map((w) => titleFrom(w.title, policy)).find(Boolean);
  const out: DesignedVariant[] = [];
  const structure = STRUCTURE[brief.field.id] ?? STRUCTURE.general;
  const drawings = motifsFor(brief);
  // What the rules know for sure about a trade outranks a drawing taken from a side remark.
  const allowed = (x: MotifId) => !brief.trade || brief.trade.includes(x);
  const drawing = drawings[Math.floor(dice("drawing") ** 1.5 * drawings.length)];
  const shown = new Set(instant.map((v) => v.motif));
  const asked = wishes.findIndex((w) => isMotif(w.graphic));
  const ideas = ideasFor(n, order, { theme: !theme ? null : symbol && !moves(theme) && (!logo?.mono || isBlankPage(theme)) ? "page" : "full-colour", asked: theme ? -1 : asked, swap: dice("ideas") > 0.62, wanted: wishes.map((w) => w.idea), noDrawing: onPhoto || (theme ? !symbol : !drawings.length) || !!p.effect && !PLAIN.has(p.effect) });
  const taken = { layouts: new Set<string>(), recipes: new Set<string>(), type: new Set<string>(), tones: [] as Tone[], shape: false, colour: false, logo: false, keys: new Set<string>() };

  const used = new Set<Wish>();
  for (let i = 0; i < n; i++) {
    const slot = order[i % order.length];
    const idea = ideas[i];
    // The model's words belong to an idea, wherever the rules place it.
    const wish = (wishes.some((w) => w.idea) ? wishes.find((w) => w.idea === idea && !used.has(w)) : wishes[i]) ?? {};
    used.add(wish);
    const looks = theme ? themeLooks(ctx, theme, i, wish) : recipeLooks(ctx, slot, i, wish, palette);
    let best: { score: number; look: Look; layout: LayoutId; typography: TypographyId; fmt: FormatChoice; palette: CardPalette; drop: boolean; flat?: string; motif?: MotifId; side: "left" | "right"; visible: boolean } | null = null;
    // A drawing the person has not seen yet, the model's choice before our own.
    const options = [wish.graphic, ...(wish.others ?? []), drawing, ...drawings, ...(brief.trade ?? [])].filter(isMotif).filter(allowed);
    const graphic: MotifId = symbol ? "logo" : options.find((x) => !shown.has(x)) ?? options[0];
    const side = dice(`side ${i}`) > 0.6 ? "left" : "right";
    const words = { ...content, title: content.title || title || undefined };

    for (const look of looks) {
      if (taken.recipes.has(look.key)) continue;
      const formats = allowedFormats(req, brief, { soft: look.soft, shapes: !taken.shape, corners: theme?.corners });
      const typeList = p.typography ? [p.typography] : theme ? look.typography : facesFor(look, taste);
      let lookScore = look.base + dice(`look ${i} ${look.key}`) * (theme ? 0.9 : 1.4);
      if (wish.tone === look.tone) lookScore += 2;
      if (idea === "colour" && !theme) lookScore += look.tone === "bold" ? 1.8 : MATERIAL.has(look.key) ? 1.4 : -0.5;
      // Lettering needs a ground to stand on: large type on a colour is a design, small type on white a draft.
      if (idea === "type" && !theme) lookScore += look.tone === "bold" ? (brief.vibe.minimal ? 0.2 : 1.6) : look.tone === "dark" && !brief.vibe.warm ? 0.5 : 0;
      if (idea === "colour" && !theme && look.tone === "light" && !MATERIAL.has(look.key)) lookScore -= 0.6;
      // Three cards in one tone look like one design three times.
      const same = taken.tones.filter((t) => t === look.tone).length;
      if (!theme && same) lookScore -= (brief.vibe.soft && look.tone === "light" ? 0.4 : 1.3) * same;
      if (theme && taken.tones[0] === look.tone) lookScore -= 1;

      const layouts = p.format === "circle" ? ROUND : onPhoto ? ON_PHOTO : idea === "graphic" ? [...new Set<LayoutId>([...look.layouts, "figure"])] : look.layouts;
      for (const [li, layout] of layouts.entries()) {
        const placed = placeLogo(look, layout, logo);
        let layoutScore = -Math.min(li, 3) * 0.25 + (IDEA_LAYOUTS[idea][layout] ?? 0) + dice(`layout ${i} ${layout}`) * (theme ? 2.4 : 0.9) + placed.score;
        // The trade shapes the structure, not only the colour.
        const liked = structure.indexOf(layout);
        if (liked >= 0) layoutScore += 1.1 - liked * 0.3;
        if (wish.layout === layout) layoutScore += 2.5;
        // Three cards are three layouts, unless nothing else can hold the text.
        if (taken.layouts.has(layout)) layoutScore -= 25;
        // One card of the set should carry real colour; white cards with a small dot all look alike.
        const colourful = look.tone === "bold" || layout === "split" || layout === "band" || ["glow", "aurora"].includes(look.key);
        if (!theme && i > 0 && !taken.colour && colourful) layoutScore += brief.vibe.minimal ? 0.4 : layout === "split" ? 0.6 : 1.4;
        // The colour panel is a safe answer everywhere, so it would be everyone's second card.
        if (!theme && look.key === "studio" && wish.recipe !== "studio") layoutScore -= dice(`panel ${i}`) * 2.6;
        if (sparse && ["classic", "sidebar", "ledger", "band"].includes(layout)) layoutScore -= 3;
        if (layout === "marquee" && logo && !placed.drop && !logo.opaque) continue;
        // In black and white the panel is what carries the logo onto the inverted card: it waits for the card that needs it.
        if (theme?.silent && logo && !logo.mono && layout === "split" && !placeLogo(look, "classic", logo).drop) layoutScore -= 14;
        // A company with a site has a name; a visitor's initials in its place are filler.
        if (theme && (!logo || placed.drop) && ["monogram", "badge", "split", "sidebar"].includes(layout)) layoutScore -= 12;
        // The strip takes the web address, which leaves too little for the rest of the card.
        else if (layout === "sidebar" && lines <= 2) layoutScore -= 1.6;
        // With this much text only the band leaves room for a drawing, so it waits for the card that has one.
        if (lines >= 4 && layout === "band" && ideas.indexOf("graphic") > i) layoutScore -= 14;
        if (lines >= 4 && (layout === "centered" || layout === "frame")) layoutScore -= 2;
        // Name and nothing else: the name (or initials) has to be the design.
        if (!lines && !words.title && ["headline", "monogram"].includes(layout)) layoutScore += 1.5;
        // Large personal initials are no stand-in for a logo the company has.
        if (placed.drop && ["monogram", "split", "badge"].includes(layout)) layoutScore -= 5;
        // Header layouts need something in the header.
        if (layout === "classic" && !content.company && (!logo || placed.drop)) layoutScore -= 2;

        const showsLogo = !!logo && !placed.drop;
        // A logo that reads on few colours still belongs on one card of the set.
        const first = showsLogo && i > 0 && !taken.logo ? 9 : 0;
        // The site's blended colours are quiet enough under its own symbol.
        const plain = !p.effect && !onPhoto && !look.background.motion && (PLAIN.has(look.background.effect) || (symbol && look.background.effect === "mesh"));
        const drawable = layout === "figure" || (layout === "split" ? !showsLogo && !symbol : ["classic", "stacked"].includes(layout) || (layout === "band" && !symbol));
        const motif = idea === "graphic" && plain && drawable && !(symbol && placed.drop) ? graphic : undefined;
        // A moving scene has its subject on the right: with all text on the left nothing covers it.
        if (look.background.motion) layoutScore += layout === "figure" ? 7 : layout === "classic" ? 4 : 0;
        if (layout === "figure" && !motif && !look.background.motion) continue;
        // On a yellow or amber panel the drawing would turn black; a deeper shade lets it stay light.
        const onWhite = contrast(placed.palette.accent, "#ffffff");
        const colours = motif && layout === "split" && onWhite > 1.8 && onWhite < 3.1 ? { ...placed.palette, accent: ensureContrast(placed.palette.accent, "#ffffff", 3.1) } : placed.palette;

        for (const [ti, typography] of typeList.entries()) {
          const key = `${layout}|${shownEffect(look.background.effect)}|${typography}`;
          if (taken.keys.has(key)) continue;
          let typeScore = theme ? -ti * 0.5 + dice(`type ${i} ${typography}`) * 0.4 : faceScore(taste, typography) + dice(`type ${i} ${typography}`) * 0.5;
          // A brand keeps its voice across the set; without one, vary it.
          if (!theme && taken.type.has(typography)) typeScore -= 1.5;
          if (brief.vibe.refined && SERIF.has(typography)) typeScore += 2;
          // A brand has one typeface and its symbol one best place: there the second set may come close to the first.
          // On one background for all cards a composition seen before would be the same card again.
          if (avoid.has(key)) typeScore -= theme && !req.avoid?.length && req.siteBackground !== "all" ? 3 : 30;

          for (const fmt of formats) {
            let score = lookScore + layoutScore + typeScore + first;
            if (fmt.shape === "notched") score -= 1.4;
            if (fmt.shape) score += (slot === 2 ? (theme ? -0.4 : 1.3) : -3) + dice(`shape ${fmt.shape}`) * 0.6 - brief.field.shapes.indexOf(fmt.shape) * 0.3 + shapeFit(fmt, content, lines, layout);
            if (wish.format && (wish.format === fmt.format || (wish.format === "portrait" && fmt.shape === "portrait")) && !(fmt.shape === "portrait" && wish.format !== "portrait")) score += 4;
            if (best && score + 1.2 <= best.score) continue;
            const plan = planFront({ ...DEFAULT_SPEC, format: fmt.format, orientation: fmt.orientation, layout, typography, palette: colours, background: { effect: look.background.effect, intensity: 0.3 }, content: placed.drop ? { ...words, logoUrl: undefined } : placed.flat && words.logoMark ? { ...words, logoMark: { ...words.logoMark, flat: placed.flat } } : words, motif, motifSide: side });
            // A layout the format cannot show (a circle has its own set) would only look like another one.
            if (!plan.fits || plan.layout !== layout) score -= 60;
            // The plan sets the company name instead of a logo that would be too small.
            const visible = showsLogo && (!!plan.logo || (motif === "logo" && !!plan.free));
            if (!visible) score -= first;
            // An address broken over two lines is a last resort.
            if (plan.broken) score -= 40;
            if (plan.weak) score -= 12;
            // Contour lines keep clear of the text: without a free side only scraps of them are left.
            if (!p.effect && look.background.effect === "topographic" && !plan.free) score -= 60;
            if (idea === "type" && !theme && plain && look.tone === "light" && !["frame", "headline", "marquee"].includes(layout)) score -= brief.vibe.minimal ? 0.4 : 1.3;
            const drawn = !!motif && !!plan.free;
            if (idea === "graphic" && !drawn) score -= brief.trade ? 14 : 5;
            // Flat stock, small type and nothing else looks unfinished.
            else if (!drawn && !theme && plain && ["classic", "centered"].includes(layout)) score -= brief.vibe.minimal ? 0.3 : 1.4;
            if (!best || score > best.score) best = { score, look, layout, typography, fmt, palette: colours, drop: placed.drop, flat: placed.flat, motif: drawn ? motif : undefined, side, visible };
          }
        }
      }
    }
    if (!best) break;

    const { look, layout, typography, fmt } = best;
    taken.layouts.add(layout);
    if (best.visible) taken.logo = true;
    taken.recipes.add(look.key);
    taken.type.add(typography);
    taken.tones.push(look.tone);
    if (look.tone === "bold" || layout === "split" || layout === "band" || ["glow", "aurora"].includes(look.key)) taken.colour = true;
    taken.keys.add(`${layout}|${shownEffect(look.background.effect)}|${typography}`);
    if (fmt.shape && fmt.shape !== "portrait") taken.shape = true;
    if (fmt.shape === "portrait") taken.shape = true;

    const radius = siteRadius(theme?.corners, fmt.format);
    // The model's name and reason describe its own idea; they go when the rules had to change it.
    const wishedColor = parseColor(wish.brand);
    const led = look.tone === "bold" ? best.palette.background : look.lead;
    const ownIdea = !wish.recipe && !wish.tone && !wish.brand;
    const kept = ownIdea ? idea !== "graphic" || !wish.graphic || best.motif === wish.graphic : (theme || look.key === wish.recipe) && (!wish.tone || wish.tone === look.tone) && (!wishedColor || !led || distance(wishedColor, led) < (theme ? 50 : 90));
    // "Night Sidebar" is no name for a centred card.
    const named = [...String(wish.name ?? "").toLowerCase().matchAll(LAYOUT_WORDS)].map((m) => LAYOUT_OF[m[1]]);
    const truthful = !named.length || named.includes(layout);
    out.push({
      name: (kept && truthful && wish.name) || look.label,
      rationale: (kept && truthful && wish.rationale) || look.why,
      basePalette: best.palette,
      dropLogo: best.drop,
      ...(best.flat ? { flatLogo: best.flat } : {}),
      ...(best.motif ? { motif: best.motif, ...(best.layout === "figure" ? { motifSide: best.side } : {}) } : {}),
      spec: {
        format: fmt.format, orientation: fmt.orientation, layout, typography,
        animation: look.animation, finish: look.finish, palette: best.palette, background: look.background,
        ...(radius === undefined ? {} : { cornerRadiusMm: radius }),
        content: { title: title ?? "" },
        back: { enabled: true, style: "qr" },
      },
    });
  }
  return out;
}

/** A plain white page in a brand that does have a colour. */
const isBlankPage = (t: SiteTheme) => !!t.primary && (!t.backdrop || t.backdrop.kind === "solid") && luminance(t.base) > 0.9;

/** Can the symbol be printed large? A one-colour one has its edges redrawn (GiantMark), so it needs only enough pixels to know its shape. */
const canGrow = (m: LogoFacts["mark"]) => !m.pixels || m.pixels >= (m.mono ? 48 : 240);

/** Which idea each card of the set carries. The drawing is the second card, or the first when `swap`, or where the model asked for one. */
function ideasFor(n: number, order: number[], o: { wanted: Array<Idea | undefined>; theme: "full-colour" | "page" | null; asked: number; swap: boolean; noDrawing: boolean }): Idea[] {
  // On a website set the first card is the site itself and the last one its colour at full volume, which carries the symbol best.
  // On a page that moves, the movement is the first card's graphic and the symbol waits for the last.
  // A symbol in several colours is never repainted, so it goes on the site's own page colour, where it
  // was made to be seen; and a white page with nothing on it needs the symbol to be more than a sheet of paper.
  const bySlot: Idea[] = o.theme === "page" ? ["graphic", "colour", "type"] : o.theme ? ["type", "colour", "graphic"] : o.swap ? ["graphic", "type", "colour"] : ["type", "graphic", "colour"];
  const out = Array.from({ length: n }, (_, i): Idea => (i < 3 ? bySlot[order[i]] : "type"));
  // The model's own order of ideas, when it named each of them once.
  if (!o.theme && n === 3 && new Set(o.wanted.slice(0, 3)).size === 3 && o.wanted.slice(0, 3).every(Boolean)) out.splice(0, 3, ...(o.wanted.slice(0, 3) as Idea[]));
  else if (o.asked >= 0 && o.asked < n) {
    const had = out.indexOf("graphic");
    if (had >= 0) out[had] = out[o.asked];
    out[o.asked] = "graphic";
  }
  return o.noDrawing ? out.map((x) => (x === "graphic" ? "colour" : x)) : out;
}

export const isMotif = (id: string | undefined): id is Exclude<MotifId, "logo"> => !!id && id !== "logo" && (MOTIF_IDS as readonly string[]).includes(id);

/** The recipe's typefaces without those that look borrowed on this trade; the trade's own where none is left. */
function facesFor(look: Look, taste: Taste): TypographyId[] {
  const left = look.typography.filter((id) => !taste.notFaces.includes(id));
  // Where the trade speaks in serifs, plain stock may too.
  const serif = taste.faces.find((id) => SERIF.has(id));
  if (serif && taste.faces.indexOf(serif) < 2 && PLAIN.has(look.background.effect) && !left.includes(serif)) left.push(serif);
  return left.length ? left : taste.faces.slice(0, 2);
}
const faceScore = (taste: Taste, id: TypographyId) => { const k = taste.faces.indexOf(id); return k < 0 ? 0 : 0.8 - k * 0.3; };

/** Plain name for a colour that did not come from our own lists. */
function hueName(hex: string): string {
  const { h, s, l } = hexToHsl(hex);
  if (s < 0.12) return l < 0.3 ? "Graphite" : "Stone";
  const names: Array<[number, string, string]> = [[14, "Red", "Oxblood"], [40, "Orange", "Umber"], [68, "Gold", "Olive"], [165, "Green", "Forest"], [198, "Teal", "Petrol"], [250, "Blue", "Navy"], [290, "Violet", "Aubergine"], [340, "Pink", "Plum"], [361, "Red", "Oxblood"]];
  const hit = names.find(([to]) => h < to)!;
  return l < 0.3 ? hit[2] : hit[1];
}

function isWarm(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  return (n >> 16) > (n & 255) + 24;
}

/** Shapes with little room only suit little text. */
function shapeFit(fmt: FormatChoice, c: CardContent, lines: number, layout: LayoutId): number {
  const longest = Math.max(c.name.length, (c.title ?? "").length * 0.7);
  switch (fmt.shape) {
    case "slim": return (lines > 2 ? -8 : 0) + (longest > 20 ? -6 : 0) + (layout === "stacked" || layout === "classic" || layout === "split" ? 0 : -1);
    case "square": return (lines > 3 ? -8 : 0) + (c.name.length > 24 ? -4 : 0) + (layout === "sidebar" || layout === "classic" ? -1.5 : 0);
    case "portrait": return layout === "sidebar" || layout === "classic" ? -1.5 : 0;
    case "ticket": return layout === "split" || layout === "sidebar" ? -2 : 0;
    case "notched": return lines > 3 ? -2 : 0;
    default: return 0;
  }
}

const LAYOUT_OF: Record<string, LayoutId> = {
  sidebar: "sidebar", stripe: "sidebar", panel: "split", split: "split", initial: "monogram", initials: "monogram", monogram: "monogram", badge: "badge",
  frame: "frame", framed: "frame", ledger: "ledger", band: "band", headline: "headline", stack: "stacked", stacked: "stacked", centre: "centered", centred: "centered", center: "centered", centered: "centered",
};
const LAYOUT_WORDS = new RegExp(`\\b(${Object.keys(LAYOUT_OF).join("|")})\\b`, "g");

/* ---------------------------------- looks --------------------------------- */

function recipeLooks(ctx: DesignContext, slot: number, i: number, wish: Wish, colors: FieldColor[]): Look[] {
  const { brief, brandColors } = ctx;
  const { vibe, field } = brief;
  const taste = tasteOf(field);
  const wished = parseColor(wish.brand);
  const own = colors[i % colors.length];
  let brand = own.brand;
  let second: string | null = own.second ?? null;
  let colorName = own.name;
  if (brandColors.length) {
    // The user's own colours always win; the model may only choose which of them leads.
    brand = brandColors.find((c) => wished && distance(c, wished) < 70) ?? brandColors[0];
    second = brandColors.find((c) => c !== brand && distance(c, brand) >= 60) ?? null;
    colorName = "Brand";
  } else if (wished && !isNeutral(wished)) {
    brand = temper(wished, brief);
    const s = parseColor(wish.second);
    second = s && !isNeutral(s) && distance(s, brand) >= 60 ? temper(s, brief) : null;
    colorName = hueName(brand);
  }

  const wishedRecipe = RECIPE_BY_ID.get(String(wish.recipe ?? ""));
  const looks: Look[] = [];
  for (const r of RECIPES) {
    if (field.conservative && PLAYFUL_RECIPES.has(r.id)) continue;
    const here = field.directions[slot].indexOf(r.id);
    const elsewhere = field.directions.some((d) => d.includes(r.id));
    const cousin = brief.fields[1]?.directions[slot].includes(r.id);
    let base = here >= 0 ? -here * 0.2 : elsewhere ? -4 : cousin ? -5 : -9;
    // A wish wins unless the look belongs to another world: no blueprint grid for a furniture house.
    if (r === wishedRecipe) base += TECHNICAL.has(r.id) && (vibe.refined || (here < 0 && !elsewhere && !cousin)) ? 2 : 6;
    // Whoever asks for it by name or by mood may still have it.
    if (taste.notRecipes.includes(r.id)) base -= vibe.dark && r.tones.includes("dark") ? 3 : 9;
    // An airy, quiet brief should not be answered with nightclub light, nor a loud one with letterpress.
    if (vibe.soft && !vibe.bold && ["aurora", "titanium", "noir-luxe", "poster"].includes(r.id)) base -= 4;
    if (vibe.refined && TECHNICAL.has(r.id)) base -= 4;
    if (vibe.minimal && ["glow", "aurora", "marble", "titanium"].includes(r.id)) base -= 2;
    if (vibe.refined && ["poster", "engineer", "badge"].includes(r.id)) base -= 2.5;
    if (vibe.bold && ["heritage", "titanium", "editorial"].includes(r.id)) base -= 3;
    // Brushed metal dates quickly; it needs a brief that asks for it.
    if (r.id === "titanium" && !vibe.dark && !vibe.refined) base -= 3;
    for (const [ti, tone] of r.tones.entries()) {
      if (tone === "bold" && (field.conservative || vibe.formal)) continue;
      const light = tone === "light", dark = tone === "dark";
      let score = base - ti * 0.3;
      if (vibe.soft && !vibe.bold) score += light ? 1.5 : dark ? -3 : -1;
      if (vibe.bold) score += tone === "bold" ? 2.2 : light ? -1.2 : -0.3;
      // Playful and colourful is not a black card, unless dark was asked for too.
      if (vibe.bold && !vibe.dark && dark) score -= 2.5;
      if (vibe.dark) score += dark ? 2.5 : light ? -2 : -1.5;
      if (vibe.warm && dark) score -= 1.2;
      // Bread and care are not sold on black, unless somebody asks for it.
      if (dark && !vibe.dark && !vibe.refined && ["food", "health", "children"].includes(field.id)) score -= 2.5;
      if (vibe.refined && tone === "bold") score -= 1.5;
      // Gentle briefs get the colour as a pastel field: friendly where full strength would shout.
      // Deep colours are calm as they are, and wine red would only turn pink.
      const { h, s, l } = hexToHsl(brand);
      const pastel = tone === "bold" && vibe.soft && !vibe.bold && !brandColors.length && l > 0.3;
      const lead = pastel ? hslToHex({ h, s: Math.min(0.62, s), l: 0.84 }) : brand;
      const p = buildPalette(r, tone, lead, second);
      if (pastel) p.accent = fieldColor(brand).background;
      looks.push({
        key: r.id, recipe: r, label: `${colorName} ${r.label}`.trim(),
        why: `${field === brief.fields[0] ? cap(field.label) : "Your brief"}: ${r.look.split(";")[0]}${colorName ? `, in ${colorName.toLowerCase()}` : ""}.`,
        tone, palette: p, background: recipeBackground(r, tone, p, lead, second, !!ctx.logo), finish: r.finish, animation: r.animation,
        layouts: r.layouts, typography: r.typography, soft: r.soft, base: score, lead: brand,
        panels: tone === "bold" ? [p.surface, "#ffffff"] : [fieldColor(brand).background, p.accent],
      });
    }
  }
  return looks;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function themeLooks(ctx: DesignContext, theme: SiteTheme, i: number, wish: Wish): Look[] {
  const { brief } = ctx;
  // The model may choose which of the site's own colours leads the bold card, never a new one.
  const wished = parseColor(wish.brand);
  const lead = wished && theme.primary ? theme.fields.find((c) => distance(c, wished) < 60) ?? null : null;
  let typography = theme.typography;
  if (!typography.length) {
    typography = [...new Set(brief.field.directions[0].concat(brief.field.directions[1]).flatMap((id) => RECIPE_BY_ID.get(id)?.typography ?? []))].slice(0, 3);
  }
  // "More variations" on the same brand: related faces come in once the closest ones were seen. Until then
  // one voice for the brand, on every card of the instant set and of the model's set.
  if (!ctx.req.avoid?.length) typography = typography.slice(0, 1);
  else typography = [...new Set([...typography, ...(SERIF.has(typography[0]) ? RELATED_SERIF : RELATED_SANS)])];
  return themeSurfaces(theme, i, lead, ctx.req.siteBackground === "all").map((s, k) => ({
    key: s.id, recipe: null, label: `${theme.name} ${s.label}`.slice(0, 48), why: s.why, tone: s.tone, palette: s.palette, background: s.background,
    finish: s.finish, animation: s.animation, layouts: s.layouts, typography, soft: theme.corners !== "sharp", base: -k * 0.6, lead: lead ?? theme.primary ?? undefined,
    panels: s.tone === "bold" ? [theme.base, "#ffffff", theme.ink] : [theme.primary ? fieldColor(theme.primary).background : theme.dark ? "#f4f4f2" : theme.ink, ...(theme.secondary ? [fieldColor(theme.secondary).background] : []), theme.base, ...(theme.primary && !theme.dark ? [mix(theme.primary, "#ffffff", 0.68)] : []), theme.ink],
  }));
}

/** A panel must differ from what is next to it: the gradient's colours if there are any, else the card colour. */
function panelStandsOut(panel: string, p: CardPalette, bg: CardBackground): boolean {
  const beside = GRADIENTS.has(bg.effect) && bg.colors?.length ? bg.colors : [p.background];
  // One pale corner of a gradient does not hide the edge; most of it would.
  return beside.filter((c) => distance(panel, c) >= 42).length * 2 > beside.length;
}

/** Where the logo goes on this look: directly on the card, on a panel it can be read on, or nowhere. */
function placeLogo(look: Look, layout: LayoutId, logo: LogoInfo | null): { palette: CardPalette; drop: boolean; score: number; flat?: string } {
  const p = look.palette;
  const panelled = layout === "split" || layout === "sidebar";
  if (layout === "band") {
    // The band carries text, the logo stays on the card itself.
    const band = look.panels.find((c) => panelStandsOut(c, p, look.background));
    if (!band) return { palette: p, drop: false, score: -8 };
    const inner = placeLogo(look, "classic", logo);
    return { ...inner, palette: { ...p, accent: band } };
  }
  const distinct = (c: string) => panelStandsOut(c, p, look.background);
  if (panelled) {
    const colors = look.panels.filter(distinct);
    const panel = logo ? panelForLogo(logo, colors) : colors[0] ?? null;
    if (panel && distinct(panel)) return { palette: { ...p, accent: panel }, drop: false, score: logo ? (logo.opaque ? -0.6 : 0.6) : 0 };
    // No readable panel: a plain one with initials.
    return { palette: { ...p, accent: colors[0] ?? p.accent }, drop: !!logo, score: logo ? (logo.own ? -15 : -4) : -2 };
  }
  if (!logo) return { palette: p, drop: false, score: 0 };
  // Where the scene moves, it gives way to the card's own colour behind the logo.
  const behind = [p.background, ...(!look.background.motion && ["soft-gradient", "mesh"].includes(look.background.effect) ? look.background.colors ?? [] : [])];
  // A logo in its own white box only disappears into flat white.
  const boxed = logo.opaque && (look.background.effect !== "solid" || (look.background.colors?.length ?? 0) > 0);
  if (!boxed && behind.every((c) => logoReads(logo, c))) return { palette: p, drop: false, score: 0.6 };
  // On the brand's own colour a coloured mark can still stand as a tone of it.
  if (layout === "monogram" && look.tone === "bold" && logo.outline && !logo.own) return { palette: p, drop: false, score: 5, flat: logo.outline };
  return { palette: p, drop: true, score: logo.own ? -15 : -4 };
}

/* ------------------------------- last gate ------------------------------- */

/** Surfaces drawn behind text: above these intensities small type starts to fight the pattern. */
const MAX_INTENSITY: Partial<Record<EffectId, number>> = {
  grid: 0.22, topographic: 0.22, "dot-matrix": 0.3, circuit: 0.3, waves: 0.3, paper: 0.4, grain: 0.35,
  marble: 0.3, carbon: 0.35, "brushed-metal": 0.4, titanium: 0.32, starfield: 0.45, bokeh: 0.45, holographic: 0.5,
  "frosted-layers": 0.4, prism: 0.35, spotlight: 0.5, ripple: 0.75, mesh: 0.6, aurora: 0.55, "liquid-metal": 0.5,
  ceramic: 0.3, sapphire: 0.3, "liquid-glass": 0.3, pearl: 0.45, silk: 0.4,
};
const GRADIENTS = new Set<EffectId>(["soft-gradient", "mesh", "aurora"]);

/**
 * Final checks on any generated spec, AI or offline. Only legibility and fit are touched, never
 * the user's explicit choices or the hue of their colours.
 */
export function enforceDesignRules(spec: CardSpec, req: GenerateRequest, logo: LogoInfo | null = null): CardSpec {
  const prefs = req.preferences ?? {};
  const out: CardSpec = { ...spec, background: { ...spec.background }, palette: { ...spec.palette }, content: { ...spec.content } };
  const p = out.palette;
  const bg = out.background;
  // Marks the card for the measured text layout; empty means the gradient uses the palette.
  bg.colors ??= [];

  // Busy surfaces stay quiet behind text. Patterns with their own colour clear the text by themselves.
  const cap = MAX_INTENSITY[bg.effect];
  if (cap !== undefined && bg.effect !== prefs.effect) bg.intensity = Math.min(bg.intensity, bg.colors?.length ? Math.max(cap, 0.85) : cap);

  // Name: 7:1 where the card is near black or white; 4.5:1 is the target on a full brand colour,
  // because forcing more would turn white type black.
  const deep = contrast("#ffffff", p.background) >= 7 || contrast("#0b0b0c", p.background) >= 12;
  p.ink = strengthen(p.ink, p.background, deep ? 7 : 4.5);
  p.muted = strengthen(p.muted, p.background, 4.5);
  if (bg.colors?.length && GRADIENTS.has(bg.effect)) {
    // The aurora glows between the text, at part strength; the other gradients sit right under it.
    if (bg.effect !== "aurora") bg.colors = quietColors(bg.colors, p.background, p.muted, 4.5);
  }

  const panelled = hasPanel(out.layout);
  // Foil paints the name in the accent, which on these layouts is the panel's own deep colour.
  if (panelled && out.finish === "foil") out.finish = "matte";
  // Elsewhere it must read like the name, not like a watermark.
  if (out.finish === "foil" && contrast(p.accent, p.background) < 4.5) p.accent = strengthen(p.accent, p.background, 4.5);
  // The foil runs from the accent to the second colour and back: only pale metal on a dark card stays clean.
  if (out.finish === "foil") {
    const { h, s, l } = hexToHsl(p.accent);
    if (luminance(p.background) < 0.05 && l > 0.5 && (s < 0.2 || (h >= 22 && h <= 55))) { if (!out.motif) p.accent2 = mix(p.accent, p.background, 0.3); }
    else out.finish = "matte";
  }
  if (out.layout === "monogram" || out.layout === "headline") p.accent = strengthen(p.accent, p.background, 3.6);
  // The static highlight of spot gloss bleaches part of the name on pale cards.
  if (out.finish === "spot-gloss" && luminance(p.background) > 0.28) out.finish = "matte";
  // Soft-touch lays a grey veil over the card, which dirties pale stock.
  if (out.finish === "soft-touch" && luminance(p.background) > 0.5) out.finish = "matte";
  if (panelled && !panelStandsOut(p.accent, p, bg) && contrast(p.accent, p.background) < 1.15 && distance(p.accent, p.background) < 30) p.accent = strengthen(p.accent, p.background, 2);

  // A veil or a metallic name needs a stronger shade over a photo.
  if (bg.effect === "image" && ["gloss", "soft-touch", "foil", "spot-gloss"].includes(out.finish)) out.finish = "matte";
  // Glossy finishes on top of moving materials read as noise: one statement at a time.
  if ((out.finish === "gloss" || out.finish === "glass-edge") && ["holographic", "liquid-metal", "prism"].includes(bg.effect)) out.finish = "matte";

  // A tagline that just repeats the title or company adds noise.
  const c = out.content;
  if (c.tagline && [c.title, c.company, c.name].some((x) => x && x.toLowerCase() === c.tagline!.toLowerCase())) delete c.tagline;

  // Logo: readable where it sits, or the company name instead. An uploaded logo is never removed;
  // it gets a panel in a colour it can be read on.
  if (logo && c.logoUrl && !c.logoMark?.flat && bg.effect !== "image" && !out.customShape && !logoReads(logo, logoSurface(out))) {
    const panel = panelled || logo.own ? panelForLogo(logo, [p.accent, p.background]) : null;
    if (panel && (logo.own || distance(panel, p.background) >= 42)) {
      if (out.layout !== "sidebar") out.layout = "split";
      p.accent = panel;
    } else if (!logo.own) delete c.logoUrl;
  }

  // Text must fit. Try the neighbours of the chosen layout, then a roomier everyday format; break an
  // email address over two lines only when no layout can show it whole. A custom shape was drawn for its own format.
  const plan = planFront(out);
  if (!plan.fits || plan.broken) {
    const layouts: LayoutId[] = out.format === "circle" ? [out.layout, ...ROUND] : [out.layout, ...(out.layout === "split" ? (["band"] as const) : []), "classic", "ledger", "stacked", "centered", "frame", "headline"];
    // The US card is the widest: 4 mm more can keep a long address on one line.
    const formats = prefs.format || out.customShape ? [out.format] : [...new Set([out.format, "credit" as const, "us-standard" as const])];
    const portrait = prefs.format || prefs.orientation || out.customShape ? [out.orientation] : [out.orientation, "landscape" as const, "portrait" as const];
    const faces: TypographyId[] = prefs.typography || out.typography === "swiss" ? [out.typography] : [out.typography, "swiss"];
    const options = faces.flatMap((typography) => formats.flatMap((format) => portrait.flatMap((orientation) => layouts.map((layout) => ({ format, orientation, layout, typography })))));
    const tried = options.map((o) => ({ o, plan: planFront({ ...out, ...o }) })).filter((x) => x.plan.fits);
    const next = tried.find((x) => !x.plan.broken) ?? tried[0];
    if (next) Object.assign(out, next.o);
  }
  return out;
}
