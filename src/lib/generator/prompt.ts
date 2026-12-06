/**
 * Prompt builder. Everything catalog-related is generated from src/lib/catalog.ts,
 * so adding an id there needs no change here. Kept compact for small/cheap models.
 */
import { ANIMATIONS, EFFECTS, FINISHES, FORMATS, LAYOUTS, PALETTES, TYPOGRAPHY } from "../catalog";
import type { CardContent, GenerateRequest } from "../types";
import type { SiteContext } from "./context";
import { customPromptSection } from "./custom";

export interface PromptInput {
  req: GenerateRequest;
  site?: SiteContext | null;
  variants: number;
  hasImage: boolean;
  custom: boolean;
}

const firstSentence = (s: string, max = 90) => {
  const one = s.split(/(?<=\.)\s/)[0];
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

function list(items: ReadonlyArray<{ id: string; description: string }>, skip: string[] = []): string {
  return items
    .filter((i) => !skip.includes(i.id))
    .map((i) => `${i.id}: ${firstSentence(i.description)}`)
    .join("\n");
}

export function buildSystemPrompt(opts: { hasImage: boolean; custom: boolean }): string {
  const formatSkip = opts.custom ? [] : ["custom"];
  const effectSkip = opts.hasImage ? [] : ["image"];
  const palettes = PALETTES.map(
    (p) => `${p.id} (${p.mood}): ${p.background} ${p.surface} ${p.ink} ${p.muted} ${p.accent} ${p.accent2}`,
  ).join("\n");

  return `You are a senior brand designer. You design premium digital business cards by choosing ids from a catalog and writing a palette and short copy.

Reply with ONE JSON object and nothing else:
{"variants":[{"name":"2-4 word design name","rationale":"max 20 words","spec":SPEC}]}
SPEC = {"format":id,"orientation":"landscape"|"portrait","layout":id,"typography":id,"animation":id,"finish":id,
"palette":{"background":"#rrggbb","surface":"#rrggbb","ink":"#rrggbb","muted":"#rrggbb","accent":"#rrggbb","accent2":"#rrggbb"},
"background":{"effect":id,"intensity":0.2-0.9},
"content":{"name":"","title":"","company":"","tagline":"","email":"","phone":"","website":"","address":"","socials":[{"platform":"linkedin|x|instagram|github|dribbble|behance|youtube|tiktok|facebook|website|other","url":""}]},
"back":{"enabled":true,"style":"qr|logo|text|pattern","text":""}}

RULES
- Use only ids listed below. Hex colours only (#rrggbb).
- Variants must differ meaningfully: different layout + effect + typography combos, while all fitting the same brand.
- Feel premium and well crafted. Material effects (titanium, ceramic, pearl, silk, sapphire…) and refined finishes are great choices when they fit.
- Colour: any colours at all — vivid, pastel, neon, earthy, light or dark — whatever the brand, description or reference calls for. Use brand colours faithfully. Vary light and dark cards across variants unless the brand clearly calls for one.
- Contrast: ink on background ≥ 4.5:1, muted on background ≥ 3:1. accent is used for foil, rules and highlights.
- Copy: tagline max 6 words, title max 5 words. No buzzwords, no emojis.
- NEVER invent contact details. Only use email/phone/website/address/socials given by the user or found in the website text; otherwise leave them "".
- Keep the user's name exactly as given.

FORMATS
${list(FORMATS, formatSkip)}
LAYOUTS
${list(LAYOUTS)}
TYPOGRAPHY
${list(TYPOGRAPHY)}
EFFECTS
${list(EFFECTS, effectSkip)}
ANIMATIONS
${list(ANIMATIONS)}
FINISHES
${list(FINISHES)}
PALETTES (optional examples only, never required — background surface ink muted accent accent2)
${palettes}`;
}

const clean = (c?: Partial<CardContent>) => {
  if (!c) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c)) {
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) continue;
    if (k === "logoUrl" || k === "avatarUrl") continue;
    out[k] = v;
  }
  return out;
};

export function buildUserPrompt({ req, site, variants, hasImage, custom }: PromptInput): string {
  const lines: string[] = [`Create ${variants} card variant${variants > 1 ? "s" : ""}.`];
  if (req.description?.trim()) lines.push(`About the person/business and desired vibe: ${req.description.trim().slice(0, 1200)}`);
  const content = clean(req.content);
  if (Object.keys(content).length) lines.push(`Known card details (use exactly, they always win): ${JSON.stringify(content)}`);
  if (site) {
    const parts = [
      site.siteName && `name: ${site.siteName}`,
      site.title && `title: ${site.title}`,
      site.description && `description: ${site.description}`,
      site.colors.length && `brand colours found: ${site.colors.join(", ")}`,
      site.fonts.length && `fonts used on the site: ${site.fonts.join(", ")} (pick the closest typography: serif→serif sets, mono→mono sets, geometric/grotesk→sans sets)`,
      site.scheme && `overall look of the site: ${site.scheme}`,
      site.brand &&
        `design roles on the site: ${[
          site.brand.background && `page background ${site.brand.background}`,
          site.brand.text && `text ${site.brand.text}`,
          site.brand.primary && `primary/button colour ${site.brand.primary}`,
          site.brand.secondary && `secondary ${site.brand.secondary}`,
          site.brand.headingFont && `heading font "${site.brand.headingFont}"`,
          site.brand.bodyFont && `body font "${site.brand.bodyFont}"`,
          site.brand.corners && `${site.brand.corners} corners`,
        ]
          .filter(Boolean)
          .join(", ")}. Variant 1 should mirror these roles closely (palette.background = page background, palette.ink = text, palette.accent = primary); the others may reinterpret them.`,
      site.emails.length && `emails on site: ${site.emails.join(", ")}`,
      site.phones.length && `phones on site: ${site.phones.join(", ")}`,
      site.text && `page text: ${site.text.slice(0, 900)}`,
    ].filter(Boolean);
    lines.push(`Website ${site.url}\n${parts.join("\n")}`);
    lines.push(`Match the website's visual identity: reuse its brand colours, its ${site.scheme ?? "light or dark"} look and a typography close to its fonts, so the card feels like part of the same brand. Vary layout and effect across variants, not the identity.`);
  }
  if (req.referenceColors?.length) lines.push(`Colours from the user's logo/reference image: ${req.referenceColors.slice(0, 6).join(", ")} — build the palette around them.`);
  if (req.logoUrl) lines.push(`The user uploaded a logo; layouts that show a logo (classic, split, sidebar, badge) work well.`);
  if (hasImage) lines.push(`A reference image is available${req.preferences?.effect === "image" ? " and must be used as the background (effect \"image\")" : "; take style cues from it"}.`);
  const p = req.preferences;
  if (p) {
    const pref = [
      p.format && `format=${p.format}`,
      p.orientation && `orientation=${p.orientation}`,
      p.effect && `effect=${p.effect}`,
      p.typography && `typography=${p.typography}`,
      p.animated === false && `animation must be "none" and effects static`,
      p.animated === true && `use tasteful motion`,
    ].filter(Boolean);
    if (pref.length) lines.push(`Required: ${pref.join("; ")}.`);
  }
  if (req.avoid?.length) lines.push(`The user already saw these designs (layout|effect|typography) and wants NEW ones — every variant must use a different layout+effect+typography combination and a noticeably different palette: ${req.avoid.slice(0, 30).join(", ")}.`);
  if (custom && req.customPrompt) lines.push(customPromptSection(req.customPrompt, p?.orientation ?? "landscape"));
  lines.push(`Return JSON only.`);
  return lines.join("\n\n");
}

export function buildRepairPrompt(errors: string): string {
  return `Your JSON did not match the required shape:\n${errors.slice(0, 1500)}\nReturn the corrected JSON object only ({"variants":[...]}), using only catalog ids and #rrggbb colours.`;
}
