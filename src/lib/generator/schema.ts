/**
 * zod schemas mirroring src/lib/types.ts. Shared by API routes and the generator.
 * Keep in sync with CardSpec — the `satisfies` checks below fail to compile if they drift.
 */
import { z } from "zod";
import {
  ANIMATION_IDS,
  EFFECT_IDS,
  FINISH_IDS,
  FORMAT_IDS,
  LAYOUT_IDS,
  TYPOGRAPHY_IDS,
} from "../catalog";
import type { CardContent, CardSpec, GenerateRequest } from "../types";

export const HexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "expected #rrggbb hex colour")
  .transform((s) => s.toLowerCase());

/** Same-origin upload path, data: image, or http(s) URL. */
export const AssetUrl = z
  .string()
  .max(2048)
  .refine(
    (s) => /^\/api\/files\/[A-Za-z0-9_-]+$/.test(s) || /^https?:\/\/[^\s"'<>]+$/i.test(s),
    "expected /api/files/<id> or an http(s) URL",
  );

export const SOCIAL_PLATFORMS = [
  "linkedin", "x", "instagram", "github", "dribbble", "behance",
  "youtube", "tiktok", "facebook", "website", "other",
] as const;

export const SocialLinkSchema = z.object({
  platform: z.enum(SOCIAL_PLATFORMS),
  url: z.string().max(500),
  label: z.string().max(80).optional(),
});

const short = (n: number) => z.string().max(n);

export const CardContentSchema = z.object({
  name: short(80),
  title: short(100).optional(),
  company: short(100).optional(),
  tagline: short(140).optional(),
  email: short(254).optional(),
  phone: short(40).optional(),
  website: short(300).optional(),
  address: short(300).optional(),
  socials: z.array(SocialLinkSchema).max(12),
  logoUrl: AssetUrl.optional(),
  avatarUrl: AssetUrl.optional(),
});

export const CardPaletteSchema = z.object({
  background: HexColor,
  surface: HexColor,
  ink: HexColor,
  muted: HexColor,
  accent: HexColor,
  accent2: HexColor.optional(),
});

/** In the units of the drawing. The app draws in tenths of a millimetre, a card is 540 to 890 of those. */
const BoxSide = z.number().min(50).max(5000);

export const CustomShapeSchema = z.object({
  path: z.string().min(1).max(8000),
  artwork: z.string().max(60000).optional(),
  description: short(200).optional(),
  viewBox: z.object({ w: BoxSide, h: BoxSide }).optional(),
});

export const CardSpecSchema = z.object({
  version: z.literal(1),
  format: z.enum(FORMAT_IDS),
  orientation: z.enum(["landscape", "portrait"]),
  layout: z.enum(LAYOUT_IDS),
  typography: z.enum(TYPOGRAPHY_IDS),
  palette: CardPaletteSchema,
  background: z.object({
    effect: z.enum(EFFECT_IDS),
    intensity: z.number().min(0).max(1),
    imageUrl: AssetUrl.optional(),
    imageOpacity: z.number().min(0).max(1).optional(),
  }),
  animation: z.enum(ANIMATION_IDS),
  finish: z.enum(FINISH_IDS),
  cornerRadiusMm: z.number().min(0).max(40).optional(),
  customShape: CustomShapeSchema.optional(),
  content: CardContentSchema,
  back: z.object({
    enabled: z.boolean(),
    style: z.enum(["qr", "logo", "text", "pattern"]),
    text: short(200).optional(),
  }),
});

export const GenerateRequestSchema = z.object({
  mode: z.enum(["standard", "custom"]).default("standard"),
  website: short(500).optional(),
  description: short(2000).optional(),
  content: CardContentSchema.partial().optional(),
  logoUrl: AssetUrl.optional(),
  assetUrls: z.array(AssetUrl).max(8).optional(),
  referenceImageUrl: AssetUrl.optional(),
  referenceColors: z.array(z.string().max(40)).max(12).optional(),
  preferences: z
    .object({
      format: z.enum(FORMAT_IDS).optional(),
      orientation: z.enum(["landscape", "portrait"]).optional(),
      effect: z.enum(EFFECT_IDS).optional(),
      typography: z.enum(TYPOGRAPHY_IDS).optional(),
      animated: z.boolean().optional(),
    })
    .optional(),
  customPrompt: short(1000).optional(),
  variants: z.number().int().min(1).max(4).optional(),
  seed: z.number().int().min(0).max(2147483647).optional(),
  useSiteLogo: z.boolean().optional(),
  quick: z.boolean().optional(),
  avoid: z.array(z.string().max(120)).max(60).optional(),
});

/* Compile-time drift checks against the shared contract. */
type _SpecCheck = z.output<typeof CardSpecSchema> extends CardSpec ? true : never;
type _ContentCheck = z.output<typeof CardContentSchema> extends CardContent ? true : never;
type _GenCheck = z.output<typeof GenerateRequestSchema> extends GenerateRequest ? true : never;
export const __schemaChecks: [_SpecCheck, _ContentCheck, _GenCheck] = [true, true, true];

/** Shape the LLM is asked to return. Loose on purpose; normalize.ts does the coercion. */
export const LlmVariantsSchema = z.object({
  variants: z
    .array(
      z.object({
        name: z.string().optional(),
        rationale: z.string().optional(),
        spec: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1),
});
export type LlmVariants = z.infer<typeof LlmVariantsSchema>;
