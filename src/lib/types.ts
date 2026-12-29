/**
 * Pocket Cards — shared contract.
 *
 * Everything that crosses the client/server boundary or is produced by the
 * LLM generator is typed here. Catalog ids (formats, effects, typography …)
 * live in ./catalog.ts. Do not rename fields without updating every consumer.
 */
import type {
  AnimationId,
  EffectId,
  FinishId,
  FormatId,
  LayoutId,
  TypographyId,
} from "./catalog";

/* ------------------------------------------------------------------ */
/* Card design spec — the single source of truth for rendering a card */
/* ------------------------------------------------------------------ */

export type Orientation = "landscape" | "portrait";

export interface CardPalette {
  /** Base card colour (hex). */
  background: string;
  /** Secondary surface / gradient stop (hex). */
  surface: string;
  /** Primary text colour (hex). */
  ink: string;
  /** Secondary text colour (hex). */
  muted: string;
  /** Brand accent (hex). */
  accent: string;
  /** Optional second accent used by some effects (hex). */
  accent2?: string;
}

export interface CardBackground {
  effect: EffectId;
  /** 0..1 — how strong the effect reads. */
  intensity: number;
  /** Uploaded image used by the "image" effect or as a texture overlay. */
  imageUrl?: string;
  /** 0..1 — opacity of imageUrl when used as overlay on other effects. */
  imageOpacity?: number;
}

export interface SocialLink {
  platform:
    | "linkedin"
    | "x"
    | "instagram"
    | "github"
    | "dribbble"
    | "behance"
    | "youtube"
    | "tiktok"
    | "facebook"
    | "website"
    | "other";
  url: string;
  label?: string;
}

export interface CardContent {
  name: string;
  title?: string;
  company?: string;
  tagline?: string;
  email?: string;
  phone?: string;
  website?: string;
  address?: string;
  socials: SocialLink[];
  logoUrl?: string;
  avatarUrl?: string;
}

/**
 * PREMIUM ONLY. A fully custom silhouette + artwork for the card.
 * Coordinates use the card's own viewBox: `0 0 {format.widthMm*10} {format.heightMm*10}`
 * (swapped for portrait). e.g. standard-us landscape → "0 0 889 508".
 */
export interface CustomShape {
  /** SVG path `d` used as the card's clip-path (outline of the card). */
  path: string;
  /** Sanitized inline SVG markup (no <svg> wrapper) drawn above the background, below text. */
  artwork?: string;
  /** Short human description, e.g. "Microchip with gold pins". */
  description?: string;
  /** Coordinate box path and artwork were drawn in; the renderer scales both to the card's size. */
  viewBox?: { w: number; h: number };
}

export interface CardBack {
  enabled: boolean;
  /** "qr" shows a QR to the share link, "logo" centres the logo, "text" shows backText. */
  style: "qr" | "logo" | "text" | "pattern";
  text?: string;
}

export interface CardSpec {
  version: 1;
  format: FormatId;
  orientation: Orientation;
  layout: LayoutId;
  typography: TypographyId;
  palette: CardPalette;
  background: CardBackground;
  animation: AnimationId;
  finish: FinishId;
  /** Corner radius in mm, overrides the format default when set. */
  cornerRadiusMm?: number;
  customShape?: CustomShape;
  content: CardContent;
  back: CardBack;
}

/* ------------------------------ Entities ----------------------------- */

export interface PublicUser {
  id: string;
  name: string;
  handle: string;
  email: string;
  premium: boolean;
  /** Number of card holders owned. Each holder stores HOLDER_SLOT_SIZE cards. */
  holders: number;
  createdAt: string;
}

export interface Card {
  id: string;
  ownerId: string;
  /** Public share slug used in /c/[slug]. */
  slug: string;
  /** Display name for the design, e.g. "Studio — midnight foil". */
  name: string;
  spec: CardSpec;
  /** True if this is the owner's default card (shown first, used for "share mine"). */
  primary: boolean;
  createdAt: string;
  updatedAt: string;
  /** Id of PublishedDesign this was remixed from, if any. */
  remixOf?: string;
}

/** A card held in someone's holder (collected from another user). */
export interface HolderEntry {
  cardId: string;
  addedAt: string;
  note?: string;
}

export interface HeldCard extends HolderEntry {
  card: Card;
  owner: { name: string; handle: string };
}

/** A design published to the public gallery. Contact content is stripped. */
export interface PublishedDesign {
  id: string;
  cardId: string;
  authorId: string;
  author: { name: string; handle: string };
  name: string;
  description?: string;
  tags: string[];
  /** Spec with placeholder content (sample name etc.), never the author's real contact data. */
  spec: CardSpec;
  premium: boolean; // true if it uses customShape
  uses: number;
  createdAt: string;
}

/* --------------------------- Generator I/O --------------------------- */

export type GenerateMode = "standard" | "custom";

export interface GenerateRequest {
  mode: GenerateMode;
  /** Business website to read for context (optional). */
  website?: string;
  /** Free-text description of the person / business / desired vibe. */
  description?: string;
  /** Known contact details the user typed in. Merged into every variant. */
  content?: Partial<CardContent>;
  /** Uploaded asset URLs (from /api/uploads). */
  logoUrl?: string;
  assetUrls?: string[];
  /** Reference image the user likes (style / background inspiration). */
  referenceImageUrl?: string;
  /** Dominant colours extracted client-side from the reference image / logo (hex). */
  referenceColors?: string[];
  /** Optional constraints. */
  preferences?: {
    format?: FormatId;
    orientation?: Orientation;
    effect?: EffectId;
    typography?: TypographyId;
    animated?: boolean;
  };
  /** custom mode: what the user wants, e.g. "a card shaped like a microchip". */
  customPrompt?: string;
  /** Number of variants to return (1..4, default 3). */
  variants?: number;
  /** Put the logo found on the website on the card when no logo was uploaded (default true). */
  useSiteLogo?: boolean;
  /**
   * Skip the AI model and answer at once from the built-in designer. The wizard sends one quick
   * request next to the normal one, so there is something to look at while the model thinks.
   */
  quick?: boolean;
  /** Random seed; send a new one for "More variations" so results differ. */
  seed?: number;
  /** Fingerprints ("layout|effect|typography") of designs already shown, so new ones don't repeat them. */
  avoid?: string[];
}

/** What the brand analyser learned from a company website. */
export interface BrandProfile {
  website: string;
  name?: string;
  summary?: string;
  /** Local copy of the company logo (/api/files/...), if one was found and downloaded. */
  logoUrl?: string;
  /** Where the logo came from: page header, structured data, or the site icon. */
  logoSource?: "header" | "schema" | "icon";
  colors: {
    /** Page background, body text, and main brand/button colour, as used on the site. */
    background?: string;
    text?: string;
    primary?: string;
    secondary?: string;
    /** Other brand colours found, most used first. */
    palette: string[];
  };
  fonts: { heading?: string; body?: string; all: string[] };
  scheme?: "dark" | "light";
  /** Corner style of the site's buttons/cards. */
  corners?: "sharp" | "soft" | "round";
}

export interface GenerateResponse {
  variants: Array<{ name: string; rationale: string; spec: CardSpec }>;
  /** "llm" when a model produced it, "fallback" when the offline heuristic generator did. */
  source: "llm" | "fallback";
  /** Business context that was extracted from the website, for display. */
  context?: { title?: string; summary?: string; colors?: string[]; logoUrl?: string; brand?: BrandProfile };
  warnings?: string[];
}

/* ------------------------------ Settings ----------------------------- */

export interface UserSettings {
  premium: boolean;
  /** The shared AI provider is configured on the server (env vars). Nothing about it is sent to the client. */
  llm: { ready: boolean };
}

export const HOLDER_SLOT_SIZE = 10;

/* ---------------------------- API envelope --------------------------- */

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };
