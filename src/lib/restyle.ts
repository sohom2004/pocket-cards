import { isMeasured, planFront } from "@/components/card/fit";
import { contrast, luminance, mix, normalizeHex } from "@/lib/client/color";
import { LAYOUTS, type EffectId } from "@/lib/catalog";
import { cleanMotion, MOTION_FAMILIES } from "@/lib/motion";
import type { CardPalette, CardSpec, PictureTone } from "@/lib/types";

const PAINT: Array<keyof CardPalette> = ["background", "surface", "accent", "accent2"];

/**
 * A card with other colours. The background's own colours (and those of its movement) would hide the
 * new palette, so they go; the background then takes the palette. `colors` stays set, because it marks
 * a card with measured text. A card without the field is an older one and keeps its arrangement.
 */
export function withPalette(spec: CardSpec, change: Partial<CardPalette>): CardSpec {
  // A card without a second accent shows the first one there.
  const shown = (k: keyof CardPalette) => normalizeHex(spec.palette[k] ?? spec.palette.accent);
  if ((Object.keys(change) as Array<keyof CardPalette>).every((k) => normalizeHex(change[k] ?? spec.palette.accent) === shown(k))) return spec;
  const next = { ...spec, palette: { ...spec.palette, ...change } };
  if (!PAINT.some((k) => k in change && normalizeHex(change[k] ?? spec.palette.accent) !== shown(k))) return next;
  return { ...next, background: ownPaint(spec.background) };
}

/** A card with another background effect, which nothing may cover. */
export function withEffect(spec: CardSpec, effect: EffectId): CardSpec {
  if (effect === spec.background.effect && (!spec.background.motion || spec.background.motion.off)) {
    // The website's background is a choice of its own: the plain effect of the same name takes the palette.
    return showsSiteLook(spec) ? { ...spec, background: ownPaint(spec.background) } : spec;
  }
  const { motion, colors = [] } = spec.background;
  // Some effects use the background's colours as the whole ground: they stay only where the text reads on all of them.
  const readable = colors.every((c) => contrast(spec.palette.ink, c) >= 4.5);
  const background = readable ? spec.background : { ...ownPaint(spec.background), motion };
  const next: CardSpec["background"] = { ...background, effect, ...(motion ? { motion: { ...motion, off: true as const } } : {}) };
  delete next.texture; // a website's pattern belongs to the gradient it was found on
  return { ...spec, background: next };
}

/** What a moving background covers up: settings of those parts change nothing that can be seen. */
export function hiddenByMotion({ motion: raw, effect }: CardSpec["background"]): { effect: boolean; picture: boolean; pictureOpacity: boolean } {
  const motion = cleanMotion(raw);
  if (!motion || motion.off || !MOTION_FAMILIES[motion.family].opaque) return { effect: false, picture: false, pictureOpacity: false };
  // The zoom moves the picture itself, and a sliding grid is drawn as strong as the still one.
  const zoom = motion.family === "zoom", pattern = motion.family === "pan" && ["grid", "dot-matrix"].includes(effect);
  return { effect: !zoom && !pattern, picture: !zoom, pictureOpacity: true };
}

/** The palette as a light or a dark one, whichever the photo behind the words asks for: the wrong one needs a heavy shade. */
export function turnedTo(p: CardPalette, tone: PictureTone): CardPalette {
  const light = tone === "light";
  if (luminance(p.ink) < luminance(p.background) === light) return p;
  const [paper, ink] = light ? ["#ffffff", "#141417"] : ["#101013", "#f7f6f3"];
  const background = mix(paper, p.accent, 0.06);
  return { ...p, background, surface: mix(background, ink, 0.07), ink, muted: mix(ink, background, 0.3) };
}

/** A card with another background picture, in light or dark colours to go with its `tone`. Movement that would hide it stops. */
export function withPicture(before: CardSpec, imageUrl: string, tone?: PictureTone): CardSpec {
  const spec = tone ? withPalette(before, turnedTo(before.palette, tone)) : before;
  const { motion } = spec.background;
  // An older card without a tone keeps the look it was saved with (PhotoShade.tsx), which a new photo ends: "dark" says no
  // more than that white words are the safe ones.
  const unknown = isMeasured(spec) ? undefined : "dark";
  return { ...spec, background: { ...spec.background, imageUrl, imageTone: tone ?? unknown, soft: undefined, imageOpacity: spec.background.imageOpacity ?? 0.35, ...(motion && hiddenByMotion(spec.background).picture ? { motion: { ...motion, off: true as const } } : {}) } };
}

/** The layouts to choose from: "figure" gives half the card to a picture, so it needs one. */
export function layoutsFor(spec: CardSpec) {
  const pictured = () => (!!spec.background.motion && !spec.background.motion.off) || (!!spec.motif && !!planFront({ ...spec, layout: "figure" }).free);
  return LAYOUTS.filter((l) => l.id !== "figure" || spec.layout === "figure" || pictured());
}

function ownPaint(background: CardSpec["background"]): CardSpec["background"] {
  const next = { ...background };
  delete next.angle;
  delete next.texture;
  if (next.colors) next.colors = [];
  if (next.motion) {
    next.motion = { ...next.motion };
    delete next.motion.colors;
  }
  return next;
}

/** Is the background the one from the owner's website, with nothing about it changed that can be seen? */
export function showsSiteLook({ siteLook, palette, background }: CardSpec): boolean {
  if (!siteLook) return false;
  const paint = (p: CardPalette, b: CardSpec["background"]) => JSON.stringify([PAINT.map((k) => p[k]), b.effect, b.colors, b.angle, b.imageUrl, b.texture, cleanMotion(b.motion)]);
  return paint(palette, background) === paint(siteLook.palette, siteLook.background);
}

/** The card with the website's background again, in the colours that read on it. */
export function withSiteLook(spec: CardSpec): CardSpec {
  return spec.siteLook ? { ...spec, palette: spec.siteLook.palette, background: spec.siteLook.background } : spec;
}
