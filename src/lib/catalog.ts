/**
 * Pocket Cards — design catalogs.
 *
 * These lists are deliberately small and descriptive so that a cheap LLM can
 * pick from them reliably (the generator sends ids + one-line descriptions in
 * its prompt). The UI renders every id listed here. Adding an id means:
 *   1. add it here, 2. render it in src/components/card/*, 3. nothing else —
 *   the generator prompt is built from these arrays automatically.
 *
 * Cards may use ANY colour — bright, saturated, brand colours, anything the
 * user or their brand calls for. (The restrained "no generic colours" rule
 * applies only to the app's own UI chrome, not to card designs.)
 */

/* ------------------------------- Formats ------------------------------ */

export interface FormatDef {
  id: string;
  label: string;
  description: string;
  /** Physical size in landscape orientation. */
  widthMm: number;
  heightMm: number;
  /** Default corner radius (mm). Ignored for shape-based formats. */
  radiusMm: number;
  /** Basic silhouette. "custom" = premium CustomShape path. */
  shape: "rect" | "circle" | "pill" | "notched" | "ticket" | "custom";
  premium?: boolean;
}

export const FORMATS = [
  { id: "us-standard", label: "US Standard", description: "3.5 × 2 in. The classic North American card.", widthMm: 88.9, heightMm: 50.8, radiusMm: 0, shape: "rect" },
  { id: "eu-standard", label: "Euro Standard", description: "85 × 55 mm. European and Indian standard.", widthMm: 85, heightMm: 55, radiusMm: 0, shape: "rect" },
  { id: "credit", label: "Credit Card", description: "ISO CR80, 85.6 × 54 mm with soft rounded corners — feels like a premium wallet card.", widthMm: 85.6, heightMm: 53.98, radiusMm: 3.2, shape: "rect" },
  { id: "square", label: "Square", description: "65 × 65 mm. Modern, gallery-like, good for creatives.", widthMm: 65, heightMm: 65, radiusMm: 2, shape: "rect" },
  { id: "slim", label: "Slim", description: "89 × 38 mm. Narrow, elegant, minimalist.", widthMm: 89, heightMm: 38, radiusMm: 1, shape: "rect" },
  { id: "mini", label: "Mini", description: "70 × 28 mm. Tiny 'moo-style' card for a name and one link.", widthMm: 70, heightMm: 28, radiusMm: 1.5, shape: "rect" },
  { id: "pill", label: "Pill", description: "85 × 40 mm with fully rounded ends.", widthMm: 85, heightMm: 40, radiusMm: 20, shape: "pill" },
  { id: "circle", label: "Circle", description: "64 mm round card. Bold and memorable.", widthMm: 64, heightMm: 64, radiusMm: 32, shape: "circle" },
  { id: "notched", label: "Notched", description: "Standard card with cut corners — architectural, technical.", widthMm: 88.9, heightMm: 50.8, radiusMm: 0, shape: "notched" },
  { id: "ticket", label: "Ticket", description: "Card with half-circle bites on the sides, like an event ticket.", widthMm: 88.9, heightMm: 50.8, radiusMm: 2, shape: "ticket" },
  { id: "custom", label: "Custom Shape", description: "Any silhouette described in words (premium).", widthMm: 88.9, heightMm: 50.8, radiusMm: 0, shape: "custom", premium: true },
] as const satisfies readonly FormatDef[];

/* --------------------------- Background effects ----------------------- */

export interface EffectDef {
  id: string;
  label: string;
  description: string;
  /** True if the effect moves (respects prefers-reduced-motion). */
  animated: boolean;
  /** Prints sensibly on paper. Animated effects print as their first frame. */
  printable: boolean;
}

export const EFFECTS = [
  { id: "solid", label: "Solid", description: "Flat background colour. Most formal.", animated: false, printable: true },
  { id: "soft-gradient", label: "Soft Gradient", description: "Gentle two-stop linear gradient between background and surface.", animated: false, printable: true },
  { id: "mesh", label: "Mesh Gradient", description: "Organic blended blobs of palette colours, like a soft light painting.", animated: false, printable: true },
  { id: "aurora", label: "Aurora", description: "Slow drifting veils of accent light across a dark base.", animated: true, printable: true },
  { id: "liquid-glass", label: "Liquid Glass", description: "Frosted translucent layer with refraction highlights — Apple-like.", animated: false, printable: true },
  { id: "holographic", label: "Holographic", description: "Iridescent foil that shifts hue as the card tilts.", animated: true, printable: false },
  { id: "shimmer", label: "Shimmer", description: "A single light sweep crossing the card periodically.", animated: true, printable: true },
  { id: "grain", label: "Film Grain", description: "Fine noise over a gradient — tactile, editorial.", animated: false, printable: true },
  { id: "paper", label: "Cotton Paper", description: "Subtle fibrous paper texture. Feels letterpressed.", animated: false, printable: true },
  { id: "brushed-metal", label: "Brushed Metal", description: "Fine directional metal strokes with a soft sheen.", animated: false, printable: true },
  { id: "carbon", label: "Carbon Fibre", description: "Woven dark weave. Technical, automotive.", animated: false, printable: true },
  { id: "marble", label: "Marble", description: "Soft veined stone. Luxury, legal, architecture.", animated: false, printable: true },
  { id: "topographic", label: "Topographic", description: "Contour lines like a terrain map.", animated: false, printable: true },
  { id: "grid", label: "Blueprint Grid", description: "Fine engineering grid lines.", animated: false, printable: true },
  { id: "dot-matrix", label: "Dot Matrix", description: "Halftone dot field that fades across the card.", animated: false, printable: true },
  { id: "ripple", label: "Ripple", description: "Concentric water-ripple rings spreading from a corner, drawn in a gradient of the accent colours.", animated: false, printable: true },
  { id: "waves", label: "Waves", description: "Layered flowing line waves, gently moving.", animated: true, printable: true },
  { id: "circuit", label: "Circuit", description: "PCB traces with tiny pads; traces can pulse with light.", animated: true, printable: true },
  { id: "starfield", label: "Starfield", description: "Sparse twinkling points of light on deep black.", animated: true, printable: true },
  { id: "bokeh", label: "Bokeh", description: "Out-of-focus soft light circles.", animated: true, printable: true },
  { id: "image", label: "Photo / Image", description: "Uses the uploaded or reference image as the full background with a legibility scrim.", animated: false, printable: true },
  // Premium, product-inspired materials
  { id: "titanium", label: "Titanium", description: "Fine-grain brushed titanium with a soft cool sheen that slides as the card tilts. Like a premium phone frame.", animated: true, printable: true },
  { id: "anodized", label: "Anodized Aluminium", description: "Bead-blasted satin aluminium in a palette tone with a faint vertical light gradient. Like a laptop lid.", animated: false, printable: true },
  { id: "ceramic", label: "Ceramic", description: "Deep glossy ceramic with a soft studio reflection band. Clean, dense, expensive.", animated: false, printable: true },
  { id: "sapphire", label: "Sapphire Crystal", description: "Clear crystal slab with depth: layered refraction, bevel highlights and subtle internal caustics.", animated: true, printable: false },
  { id: "pearl", label: "Pearl", description: "Soft nacre iridescence — barely-there shifting pastel sheen on a pale or smoky base.", animated: true, printable: true },
  { id: "silk", label: "Silk", description: "Slow flowing satin folds catching light. Fashion, hospitality, beauty.", animated: true, printable: true },
  { id: "prism", label: "Prism", description: "Thin dispersed light spectrum refracting along an edge, moving with tilt. Restrained, not rainbow-loud.", animated: true, printable: false },
  { id: "spotlight", label: "Spotlight", description: "Dark card where a soft light pool follows the pointer, revealing texture beneath.", animated: true, printable: true },
  { id: "liquid-metal", label: "Liquid Metal", description: "Slowly morphing polished chrome surface reflecting the palette tones.", animated: true, printable: false },
  { id: "frosted-layers", label: "Frosted Layers", description: "Stacked frosted-glass panes at different depths with parallax as the card tilts.", animated: true, printable: true },
  { id: "halo", label: "Halo", description: "A soft ring of light glowing from behind the logo or monogram, like a product reveal.", animated: true, printable: true },
] as const satisfies readonly EffectDef[];

/* ------------------------------ Typography ---------------------------- */

export interface FontDef {
  id: string;
  family: string;
  /** CSS variable set by next/font in the root layout, e.g. "--font-inter". */
  cssVar: string;
  category: "sans" | "serif" | "mono" | "display";
}

/** Every font the card renderer may use. Loaded once with next/font/google. */
export const FONTS = [
  { id: "inter", family: "Inter", cssVar: "--font-inter", category: "sans" },
  { id: "manrope", family: "Manrope", cssVar: "--font-manrope", category: "sans" },
  { id: "dm-sans", family: "DM Sans", cssVar: "--font-dm-sans", category: "sans" },
  { id: "space-grotesk", family: "Space Grotesk", cssVar: "--font-space-grotesk", category: "sans" },
  { id: "syne", family: "Syne", cssVar: "--font-syne", category: "display" },
  { id: "unbounded", family: "Unbounded", cssVar: "--font-unbounded", category: "display" },
  { id: "instrument-serif", family: "Instrument Serif", cssVar: "--font-instrument-serif", category: "serif" },
  { id: "fraunces", family: "Fraunces", cssVar: "--font-fraunces", category: "serif" },
  { id: "playfair", family: "Playfair Display", cssVar: "--font-playfair", category: "serif" },
  { id: "cormorant", family: "Cormorant Garamond", cssVar: "--font-cormorant", category: "serif" },
  { id: "jetbrains-mono", family: "JetBrains Mono", cssVar: "--font-jetbrains-mono", category: "mono" },
  { id: "ibm-plex-mono", family: "IBM Plex Mono", cssVar: "--font-ibm-plex-mono", category: "mono" },
] as const satisfies readonly FontDef[];

export type FontId = (typeof FONTS)[number]["id"];

export interface TypographyDef {
  id: string;
  label: string;
  description: string;
  display: FontId;
  body: FontId;
  /** Font weight for the name line. */
  displayWeight: number;
  /** Letter-spacing for the name line, in em. */
  displayTracking: number;
  /** Uppercase the title / labels. */
  uppercaseLabels: boolean;
}

export const TYPOGRAPHY = [
  { id: "swiss", label: "Swiss", description: "Neutral grotesk, tight and confident. Corporate, tech, finance.", display: "inter", body: "inter", displayWeight: 600, displayTracking: -0.02, uppercaseLabels: false },
  { id: "modern-humanist", label: "Humanist", description: "Warm rounded sans. Friendly services, healthcare, education.", display: "manrope", body: "manrope", displayWeight: 700, displayTracking: -0.01, uppercaseLabels: false },
  { id: "editorial", label: "Editorial", description: "Elegant high-contrast serif name over a clean sans. Media, consulting, fashion.", display: "instrument-serif", body: "dm-sans", displayWeight: 400, displayTracking: -0.01, uppercaseLabels: true },
  { id: "classic-serif", label: "Classic", description: "Traditional book serif. Law, architecture, real estate, finance.", display: "cormorant", body: "manrope", displayWeight: 600, displayTracking: 0, uppercaseLabels: true },
  { id: "luxe", label: "Luxe", description: "Didone display serif with wide caps. Luxury, hospitality, jewellery.", display: "playfair", body: "dm-sans", displayWeight: 500, displayTracking: 0.01, uppercaseLabels: true },
  { id: "soft-serif", label: "Soft Serif", description: "Characterful soft serif. Food, crafts, boutique brands.", display: "fraunces", body: "dm-sans", displayWeight: 600, displayTracking: -0.01, uppercaseLabels: false },
  { id: "geometric", label: "Geometric", description: "Quirky geometric grotesk. Startups, product, design studios.", display: "space-grotesk", body: "space-grotesk", displayWeight: 600, displayTracking: -0.02, uppercaseLabels: false },
  { id: "avant", label: "Avant", description: "Wide expressive display face. Creative agencies, music, events.", display: "syne", body: "dm-sans", displayWeight: 700, displayTracking: -0.01, uppercaseLabels: true },
  { id: "futurist", label: "Futurist", description: "Rounded wide display. Web3, gaming, motion studios.", display: "unbounded", body: "inter", displayWeight: 600, displayTracking: -0.01, uppercaseLabels: true },
  { id: "engineer", label: "Engineer", description: "Monospaced throughout. Developers, hardware, security.", display: "jetbrains-mono", body: "jetbrains-mono", displayWeight: 600, displayTracking: -0.02, uppercaseLabels: false },
  { id: "technical", label: "Technical", description: "Grotesk name with mono details. Engineering, data, research.", display: "inter", body: "ibm-plex-mono", displayWeight: 600, displayTracking: -0.02, uppercaseLabels: true },
] as const satisfies readonly TypographyDef[];

/* -------------------------------- Layouts ----------------------------- */

export interface LayoutDef {
  id: string;
  label: string;
  description: string;
}

export const LAYOUTS = [
  { id: "classic", label: "Classic", description: "Logo top-left, name and title below, contact block bottom-left." },
  { id: "centered", label: "Centered", description: "Everything centred, symmetrical. Name as the hero." },
  { id: "split", label: "Split", description: "Left panel with logo/monogram on accent, right side with details." },
  { id: "corner", label: "Corner", description: "Ultra minimal: name in one corner, a single contact line in the opposite corner." },
  { id: "stacked", label: "Stacked", description: "Large name at the bottom, details stacked above it. Bold, poster-like." },
  { id: "monogram", label: "Monogram", description: "Oversized initials as artwork, small details alongside." },
  { id: "sidebar", label: "Sidebar", description: "Vertical strip of accent colour on one edge holding logo or socials." },
  { id: "badge", label: "Badge", description: "Avatar or logo in a circle with name beneath — like an ID badge." },
  { id: "band", label: "Band", description: "Name on a plain field, contact details in a colour band along the bottom." },
  { id: "frame", label: "Frame", description: "Fine inset border, logo at the top, name in the middle, details along the bottom." },
  { id: "ledger", label: "Ledger", description: "Name at the top, a full-width rule, then firm and details in two columns." },
  { id: "headline", label: "Headline", description: "The name very large on two lines, small details underneath." },
  { id: "figure", label: "Figure", description: "A large drawing on one side, all text on one line of alignment beside it." },
  { id: "marquee", label: "Marquee", description: "The company name across the whole card, cut by its lower edge." },
] as const satisfies readonly LayoutDef[];

/* ------------------------------- Animations --------------------------- */

export const ANIMATIONS = [
  { id: "none", label: "Still", description: "No motion." },
  { id: "tilt", label: "Tilt", description: "Card tilts in 3D following the pointer / device, light catches the surface." },
  { id: "float", label: "Float", description: "Slow gentle levitation." },
  { id: "shine", label: "Shine", description: "Periodic glossy light sweep across the finish." },
  { id: "reveal", label: "Reveal", description: "Content fades and rises in when the card is first shown." },
  { id: "breathe", label: "Breathe", description: "Background glow slowly brightens and dims." },
  { id: "flip", label: "Flip", description: "Tap/click flips the card to show its back." },
  { id: "parallax", label: "Depth Parallax", description: "Tilt plus layered depth: background, artwork and text move at different depths like a product render." },
  { id: "magnetic", label: "Magnetic", description: "Card leans and drifts slightly toward the pointer with a soft spring, light follows." },
  { id: "unveil", label: "Unveil", description: "On first view a light sweep reveals the card from darkness, like a keynote product reveal." },
] as const;

/* -------------------------------- Finishes ---------------------------- */

export const FINISHES = [
  { id: "matte", label: "Matte", description: "Soft, non-reflective." },
  { id: "gloss", label: "Gloss", description: "Glossy clear-coat highlight." },
  { id: "foil", label: "Foil", description: "Metallic accent foil on the name / logo (uses palette.accent)." },
  { id: "emboss", label: "Emboss", description: "Raised, debossed-looking text with soft inner shadow." },
  { id: "glass-edge", label: "Glass Edge", description: "Bright hairline rim like a glass slab." },
  { id: "soft-touch", label: "Soft Touch", description: "Velvety ultra-matte surface with deep blacks and a faint powdery highlight." },
  { id: "spot-gloss", label: "Spot Gloss", description: "Matte card where only the name/logo is glossy and catches the light on tilt." },
  { id: "chamfer", label: "Diamond Chamfer", description: "Polished bevelled edge that glints along the rim as the card moves, like a precision-cut device edge." },
] as const;

/* -------------------------------- Palettes ---------------------------- */

export interface PaletteDef {
  id: string;
  label: string;
  mood: string;
  background: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  accent2: string;
}

/** Curated starter palettes. Cards are NOT limited to these — the LLM may use any colours (brand colours, vivid, pastel…). */
export const PALETTES = [
  { id: "obsidian-champagne", label: "Obsidian & Champagne", mood: "luxury, finance, law", background: "#0b0b0d", surface: "#1a1917", ink: "#f4efe6", muted: "#a39e94", accent: "#d8c3a0", accent2: "#8c7a5b" },
  { id: "graphite-pearl", label: "Graphite Pearl", mood: "tech, minimal, product", background: "#141416", surface: "#24242a", ink: "#f2f2f4", muted: "#9a9aa3", accent: "#e6e2f0", accent2: "#a9a3bd" },
  { id: "ivory-ink", label: "Ivory & Ink", mood: "editorial, classic, consulting", background: "#f3efe7", surface: "#e7e0d3", ink: "#1b1a18", muted: "#6d675d", accent: "#2b2a27", accent2: "#a8906a" },
  { id: "oxblood", label: "Oxblood", mood: "wine, hospitality, heritage", background: "#2a0f12", surface: "#43191d", ink: "#f3e6df", muted: "#c3a69d", accent: "#d9a98f", accent2: "#7d3a3a" },
  { id: "sage-stone", label: "Sage Stone", mood: "wellness, architecture, interiors", background: "#d9dcd3", surface: "#c5cabd", ink: "#1f2420", muted: "#5d665d", accent: "#3f4a40", accent2: "#8d977f" },
  { id: "midnight-mauve", label: "Midnight Mauve", mood: "creative, beauty, music", background: "#120f17", surface: "#251d2c", ink: "#f1eaf3", muted: "#a497a9", accent: "#c9a7c7", accent2: "#6f5874" },
  { id: "slate-frost", label: "Slate Frost", mood: "engineering, data, aviation", background: "#1a1e22", surface: "#2a3036", ink: "#eef1f3", muted: "#93a0a9", accent: "#b9c7d0", accent2: "#5e6d78" },
  { id: "terracotta-clay", label: "Terracotta Clay", mood: "food, craft, ceramics", background: "#efe4da", surface: "#e0cfc0", ink: "#2d1f18", muted: "#7b6355", accent: "#a65f45", accent2: "#d1a283" },
  { id: "bone-graphite", label: "Bone & Graphite", mood: "architecture, photography", background: "#ebe8e2", surface: "#dcd8cf", ink: "#222222", muted: "#6c6a66", accent: "#3a3a3a", accent2: "#b4ada0" },
  { id: "deep-teal-brass", label: "Deep Petrol & Brass", mood: "maritime, advisory, private banking", background: "#0d1a1c", surface: "#16292c", ink: "#e9ecea", muted: "#8fa1a0", accent: "#c4a46b", accent2: "#3d5c5e" },
  { id: "rose-quartz", label: "Rose Quartz", mood: "beauty, events, fashion", background: "#f1e6e4", surface: "#e5d2cf", ink: "#2b1f20", muted: "#806b6b", accent: "#9c6b6e", accent2: "#d9b4b0" },
  { id: "noir-silver", label: "Noir Silver", mood: "automotive, security, nightlife", background: "#050505", surface: "#161616", ink: "#f5f5f5", muted: "#8a8a8a", accent: "#c8c8cc", accent2: "#5a5a60" },
] as const satisfies readonly PaletteDef[];

/* --------------------------------- Types ------------------------------ */

export type FormatId = (typeof FORMATS)[number]["id"];
export type EffectId = (typeof EFFECTS)[number]["id"];
export type TypographyId = (typeof TYPOGRAPHY)[number]["id"];
export type LayoutId = (typeof LAYOUTS)[number]["id"];
export type AnimationId = (typeof ANIMATIONS)[number]["id"];
export type FinishId = (typeof FINISHES)[number]["id"];
export type PaletteId = (typeof PALETTES)[number]["id"];

export const FORMAT_IDS = FORMATS.map((f) => f.id) as [FormatId, ...FormatId[]];
export const EFFECT_IDS = EFFECTS.map((e) => e.id) as [EffectId, ...EffectId[]];
export const TYPOGRAPHY_IDS = TYPOGRAPHY.map((t) => t.id) as [TypographyId, ...TypographyId[]];
export const LAYOUT_IDS = LAYOUTS.map((l) => l.id) as [LayoutId, ...LayoutId[]];
export const ANIMATION_IDS = ANIMATIONS.map((a) => a.id) as [AnimationId, ...AnimationId[]];
export const FINISH_IDS = FINISHES.map((f) => f.id) as [FinishId, ...FinishId[]];

export const getFormat = (id: string) => FORMATS.find((f) => f.id === id) ?? FORMATS[0];
export const getEffect = (id: string) => EFFECTS.find((e) => e.id === id) ?? EFFECTS[0];
export const getTypography = (id: string) => TYPOGRAPHY.find((t) => t.id === id) ?? TYPOGRAPHY[0];
export const getFont = (id: string) => FONTS.find((f) => f.id === id) ?? FONTS[0];
export const getLayout = (id: string) => LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
export const getPalette = (id: string) => PALETTES.find((p) => p.id === id);

/** Card viewBox dimensions in tenths of a millimetre, honouring orientation. */
export function cardViewBox(formatId: string, orientation: "landscape" | "portrait") {
  const f = getFormat(formatId);
  const w = Math.round(f.widthMm * 10);
  const h = Math.round(f.heightMm * 10);
  return orientation === "portrait" && f.shape !== "circle" ? { w: h, h: w } : { w, h };
}
