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

/** How a moving background behaves. See src/lib/motion.ts for what each family looks like. */
export type MotionFamily = "blend" | "ribbons" | "strokes" | "streams" | "blobs" | "particles" | "waves" | "pan" | "zoom" | "grain";

/** A moving background, usually read from the owner's website. Plain numbers, safe to store and send. */
export interface BackgroundMotion {
  family: MotionFamily;
  /** 0.25..2, 1 = the family's own calm pace. */
  speed: number;
  /** 0..1: how many lines, strokes, dots or blobs. */
  density: number;
  /** 0.5..2: size of the shapes. */
  scale: number;
  /** CSS degrees the movement heads for (90 = to the right). */
  direction: number;
  /** Fixes the composition: the same seed always draws the same picture. */
  seed: number;
  /** Switched off by the owner. Kept, so it can be switched back on. */
  off?: boolean;
  /** 1..9 hex colours of the moving parts. Unset: the background's colours, then the palette. */
  colors?: string[];
}

export interface CardBackground {
  effect: EffectId;
  /** 0..1 — how strong the effect reads. */
  intensity: number;
  /** 2..5 hex colours for gradient effects (soft-gradient, mesh, aurora…), e.g. a website's own backdrop. Unset: palette colours. */
  colors?: string[];
  /** Direction in CSS degrees for linear gradients. */
  angle?: number;
  /** Uploaded image used by the "image" effect or as a texture overlay. */
  imageUrl?: string;
  /** 0..1 — opacity of imageUrl when used as overlay on other effects. */
  imageOpacity?: number;
  /** Is the picture bright? Dark words stand only on one known to be "light". Unset: not known. */
  imageTone?: PictureTone;
  /** The picture is a website's soft backdrop, not a photo: an even wash keeps the words readable (PhotoShade.tsx). Goes with `imageUrl`. */
  soft?: SoftPicture;
  /** Pattern of a website drawn faintly over its gradient; only for "soft-gradient" and "mesh". */
  texture?: SiteBackdrop["pattern"];
  /** Moves the background (screen only). Unset: the effect alone, as always. */
  motion?: BackgroundMotion;
}

export type PictureTone = "light" | "dark";

/** What has to be known of a website's soft backdrop picture to show it the way its visitors see it. */
export interface SoftPicture {
  /** Its darkest and its lightest colour (hex), in the file itself. */
  dark: string;
  light: string;
  /** Colours that a wash of some other hue can leave darker or lighter than those two. Unset on a card saved before they were noted. */
  others?: string[];
  /** 0..1: how far the site covers it with the colour of the page. */
  veil: number;
}

/** The website's own background with the colours that read on it, ready to be put on a card. */
export interface SiteLook {
  palette: CardPalette;
  background: CardBackground;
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
  /** What is known about the picture behind `logoUrl`. Ignored once `url` no longer matches it. */
  logoMark?: LogoMark;
  avatarUrl?: string;
  /** The contact people need first: it leads the list, and a phone number is set large. */
  lead?: "phone" | "email" | "website";
}

/** Measured facts about a logo image, so it can be sized by its visible part and kept readable. */
export interface LogoMark {
  url: string;
  /** Visible part of the picture as fractions of it: x, y, width, height. */
  box: [number, number, number, number];
  /** Width / height of that visible part. */
  ratio: number;
  /** The symbol inside a logo that also has lettering, as fractions of the picture. */
  emblem?: [number, number, number, number];
  /** Height of small lettering under or beside the symbol, as a share of the visible height. */
  lettering?: number;
  /** The picture has a solid background of its own, so its empty margin is part of it. */
  boxed?: boolean;
  /** Height in pixels of the symbol (or whole mark) in the file. Missing for vector files, which never blur. */
  pixels?: number;
  /** Hex colour when the whole mark has one colour; it may then be painted in the text colour. */
  mono?: string;
  /** A soft shadow is drawn into the picture. */
  shadow?: boolean;
  /** Cut by the card's edge the symbol would lose its shape, so it is only shown whole. */
  whole?: boolean;
  /** Colour that stands for a coloured logo on a card where it is drawn as one flat shape in the text colour. */
  flat?: string;
}

/** Graphic idea from the person's trade, drawn in the empty part of the card (motifs.tsx). */
export type MotifId = "stems" | "leaf" | "bloom" | "arches" | "plan" | "planes" | "gables" | "rosette" | "engraving" | "fan" | "gem" | "rings" | "iris" | "frames" | "sunrise" | "beans" | "meter" | "vinyl" | "waveform" | "tiles" | "shapes" | "dots" | "pixels" | "quarter" | "stripes" | "weave" | "bridge" | "pipes" | "bolt" | "wheel" | "rainbow" | "cutouts" | "petals" | "ripple" | "hills" | "contours" | "coral" | "waves" | "orbits" | "timber" | "loaf" | "wheat" | "grapes" | "vineyard" | "horizon" | "paw" | "sprites" | "plug" | "viaduct" | "car" | "pole" | "kettlebell" | "violin" | "plate" | "logo";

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
  motif?: MotifId;
  /** Which side of a wide card the drawing is on (figure layout). Right when missing. */
  motifSide?: "left" | "right";
  /** Kept so the owner can go back to it after trying other colours. Never sent to other people. */
  siteLook?: SiteLook;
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
export type SiteBackgroundUse = "all" | "first" | "none";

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
   * Where the background found on the website goes: on every design, on the first one, or on none. A plain page
   * colour is no background in this sense. Missing: the first one, except that a model drawing a custom shape is
   * not held to it (as before this field existed).
   */
  siteBackground?: SiteBackgroundUse;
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

/** The website's main backdrop (page or hero), reduced to what a card background can reproduce. */
export interface SiteBackdrop {
  kind: "solid" | "linear" | "mesh" | "pattern" | "image";
  /** Base colour under everything (hex). */
  base: string;
  /** Gradient / blob colours in visual order (hex, up to 5, alpha already flattened onto base). */
  colors: string[];
  angle?: number;
  /** For kind "pattern", or a texture on top of another kind. */
  pattern?: "grid" | "dots" | "grain" | "lines" | "waves";
  /** Local copy (/api/files/...) of a real CSS/hero background image. Never og:image or content photos. */
  imageUrl?: string;
  /** For kind "image": how strong the picture is, in its file and on the page. */
  soft?: SoftPicture;
  /** 0..1: how sure the extractor is that visitors see this. Below 0.5 the designer ignores it. */
  confidence: number;
  /** How the site's backdrop moves, when its CSS or scripts say so clearly. */
  motion?: BackgroundMotion;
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
  backdrop?: SiteBackdrop;
  /** Local copy (/api/files/...) of the first screen's photo or a still of its film. A photo, unlike `backdrop.imageUrl`: no design uses it unasked. */
  sitePhotoUrl?: string;
  /** Average tone of the logo's visible pixels, and whether it sits on its own opaque box. */
  logoTone?: "dark" | "light" | "color";
  logoOpaque?: boolean;
}

/** Answer of /api/brand. */
export interface BrandReading extends BrandProfile {
  /** The background a card would get, when the site has more to show than a plain colour. */
  look?: SiteLook;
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
