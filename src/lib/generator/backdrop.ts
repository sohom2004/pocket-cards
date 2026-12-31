/**
 * Works out what lies behind the headline of a page: the layers painted by its ancestors
 * (page, wrappers, hero section), their ::before / ::after, and purely decorative children.
 * Gradients on buttons, text, cards and later sections are never looked at.
 *
 * Contents (line):
 *     22  Gradients
 *    107  Scene
 *    542  Images: settleBackdrop
 */
import type { SiteBackdrop, SoftPicture } from "../types";
import { luminance } from "./color";
import type { Styles } from "./css";
import { deltaE, fnCall, hexOf, lightness, over, parseCssColor, splitTop, urlIn, type Rgba } from "./css-color";
import { closest, label, labelled, textIn, walk, type El } from "./dom";
import { average, blendColors, busyness, readPixels, type Pixels } from "./pixels";
import { fullRendition, isPhoto, showsThings, sourceOf, UnusablePicture } from "./pictures";

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const DARK_CANVAS: Rgba = { r: 18, g: 18, b: 18, a: 1 };

/* -------------------------------- Gradients ------------------------------- */

export interface Gradient {
  type: "linear" | "radial" | "conic";
  repeating: boolean;
  /** CSS degrees (linear only). */
  angle: number;
  stops: Rgba[];
  /** Where each stop sits, 0..1. */
  at: number[];
  /** Has a stop within a few px of the start: a drawn line or dot, not a blend. */
  fine: boolean;
}

const SIDES: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270, "right top": 45, "bottom right": 135, "bottom left": 225, "left top": 315 };

export function parseGradient(text: string): Gradient | null {
  const call = fnCall(text);
  const m = call?.[0].match(/^(?:-webkit-|-moz-)?(repeating-)?(linear|radial|conic)-gradient$/);
  if (!call || !m) return null;
  const args = splitTop(call[1], ",").slice(0, 40);
  let angle = 180;
  const stops: Rgba[] = [];
  const at: number[] = [];
  let fine = false;
  args.forEach((arg, i) => {
    const bits = splitTop(arg, " ");
    const color = parseCssColor(bits[0]);
    if (color) {
      stops.push(color);
      const pct = bits.slice(1).find((b) => /^-?[\d.]+%$/.test(b));
      at.push(pct ? parseFloat(pct) / 100 : NaN);
      if (bits.slice(1).some((b) => /^(calc\(.*|[\d.]+)px\)?$/.test(b) && parseFloat(b) > 0 && parseFloat(b) <= 6)) fine = true;
      return;
    }
    if (i > 0) return;
    const to = arg.match(/\bto ((?:top|bottom|left|right)(?: (?:top|bottom|left|right))?)/i);
    if (to) angle = SIDES[to[1].toLowerCase().split(" ").sort().join(" ")] ?? 180;
    const a = arg.match(/(-?[\d.]+)(deg|turn|g?rad)\b/i);
    if (a) angle = parseFloat(a[1]) * ({ deg: 1, turn: 360, rad: 180 / Math.PI, grad: 0.9 }[a[2].toLowerCase()] ?? 1);
  });
  if (stops.length < 2) return null;
  at.forEach((v, i) => { if (Number.isNaN(v)) at[i] = i / (at.length - 1); });
  return { at, type: m[2] as Gradient["type"], repeating: !!m[1], angle: Math.round(((angle % 360) + 360) % 360), stops, fine };
}

/** Background colour and image layers (top first) of an element, after the cascade. */
function backgroundOf(styles: Styles, el: El, pseudo: string): { color: Rgba | null; layers: Array<{ image: string; size: string }> } {
  const get = (p: string) => styles.get(el, p, pseudo);
  let color: Rgba | null = null;
  let layers: Array<{ image: string; size: string }> = [];
  const isImage = (t: string) => /^(url|image-set|-webkit-image-set|(-webkit-|-moz-)?(repeating-)?(linear|radial|conic)-gradient)\(/i.test(t);
  const short = get("background");
  if (short) {
    for (const part of splitTop(short, ",").slice(0, 12)) {
      const bits = splitTop(part, " ");
      const image = bits.find(isImage);
      const rest = bits.filter((b) => b !== image);
      if (image) layers.push({ image, size: rest.join(" ").split("/")[1]?.trim() ?? "" });
      color = rest.map((b) => parseCssColor(b)).find(Boolean) ?? color;
    }
  }
  const c = parseCssColor(get("background-color"));
  if (c) color = c;
  const image = get("background-image");
  if (image) layers = splitTop(image, ",").slice(0, 12).filter(isImage).map((i) => ({ image: i, size: "" }));
  const size = get("background-size");
  if (size) {
    const sizes = splitTop(size, ",");
    layers.forEach((l, i) => (l.size = sizes[i % sizes.length]));
  }
  if (layers.some((l) => /currentcolor/i.test(l.image))) {
    const ink = styles.inherited(el, "color") ?? "#000";
    // A long `color` in place of hundreds of short words: paid before it is written, and read character by character later.
    const grown = layers.reduce((n, l) => n + (l.image.split(/currentcolor/i).length - 1) * ink.length, 0);
    if (!styles.budget.spend(grown >> 2)) return { color, layers: [] };
    for (const l of layers) l.image = l.image.replace(/currentcolor/gi, () => ink);
  }
  return { color, layers };
}

const smallTile = (size: string) => {
  const m = size.trim().match(/^([\d.]+)(px|rem|em)?(?:\s+([\d.]+)(px|rem|em)?)?$/);
  if (!m) return false;
  const v = (n: string, u?: string) => parseFloat(n) * (u && u !== "px" ? 16 : 1);
  return v(m[1], m[2]) <= 260 && (!m[3] || v(m[3], m[4]) <= 260);
};

/* ---------------------------------- Scene --------------------------------- */

interface Tint { shape: "linear" | "blob"; stops: Rgba[]; at?: number[]; angle: number; opacity: number }
interface ImageLayer {
  url: string;
  covers: boolean;
  /** Full height and about half the width or more: one of two pictures side by side. */
  half?: boolean;
  opacity: number;
  /** Gradients painted over the picture. */
  wash: Tint[];
  /** The page behind the section that holds the picture, for when the picture turns out to be a photo. */
  page: SiteBackdrop;
}

export interface Scene {
  /** Headline element the rest was worked out from (null when the page has none). */
  headline: El | null;
  base: Rgba;
  /** Some style sets the colour behind the headline; else `base` is only the browser's white. */
  declared: boolean;
  backdrop: SiteBackdrop;
  /** Pictures behind the headline, still to be downloaded and judged by settleBackdrop(). */
  images: ImageLayer[];
  /** Photos of the first screen that are not behind the headline as pictures: stills of its film, the picture beside it. Best first. */
  photos: string[];
}

/** Layers of one kind that are looked at; more than this is no design. */
const MAX_TINTS = 200;

const HIDDEN_NAME = /(^|[-_ ])(sr-only|visually-?hidden|screen-reader(-text)?|visuallyhidden)([-_ ]|$)/i;
/** Things that sit over the page only after a click. */
const CLOSED_NAME = /modal|drawer|menu|dialog|lightbox|offcanvas|preload|loader|loading|splash|cookie|popup|tooltip|toast|search|nav/i;
const DECOR_NAME = /(^|[-_ ])(bg|background|backdrop|gradient|glow|blobs?|aurora|noise|grain|grid|pattern|mesh|orbs?|scene|canvas|stars?|dots|texture|wave|halo|beam|decor\w*|ornament)([-_ ]|$)/i;

const isClosedName = labelled(CLOSED_NAME);
const isSiteBar = labelled(/(^|[-_ ])(site-?(title|branding|logo)|navbar|logo)([-_ ]|$)/i);
/** Names of pictures that are no photo of the company's own: marks, faces, customers, small previews. */
const NO_PHOTO = /logo|icon|avatar|badge|client|partner|testimonial|review|thumb/i;
const isSlider = labelled(/carousel|slider|slideshow|swiper|slick|splide/i);
const isCard = labelled(/(^|[-_ ])(card|panel|modal|bubble)([-_ ]|$)/i);

/** <html>, <body> and <main> carry names for the state of the whole page ("wp-custom-logo", "cookies-not-set"): they are no logo and no cookie bar. */
export const isPage = (el: El) => el.tag === "html" || el.tag === "body" || el.tag === "main";

/** Answers already worked out, per page. */
const shown = new WeakMap<Styles, WeakMap<El, boolean>>();

export function isShown(styles: Styles, el: El): boolean {
  let known = shown.get(styles);
  if (!known) shown.set(styles, (known = new WeakMap()));
  const asked: El[] = [];
  let yes = true;
  for (let e: El | null = el; e; e = e.parent) {
    const hit = known.get(e);
    if (hit !== undefined) { yes = hit; break; }
    asked.push(e);
    // A page that hides itself until its scripts have run is still what visitors see.
    if (isPage(e)) continue;
    if ("hidden" in e.attrs || e.tag === "dialog" || e.tag === "template" || e.attrs.role === "dialog" || styles.get(e, "display") === "none" || styles.get(e, "visibility") === "hidden") { yes = false; break; }
  }
  // Only the last one asked decides; those below it share its answer.
  for (const e of asked) known.set(e, yes);
  return yes;
}

function findHeadline(root: El, styles: Styles): El | null {
  const found: { h1: El[]; h2: El[] } = { h1: [], h2: [] };
  walk(root, (el) => {
    if (/^(header|nav|footer|dialog|aside)$/.test(el.tag) && !el.children.some((c) => c.tag === "h1")) {
      // A header may wrap the whole hero; a site bar never holds the main headline.
      if (el.tag !== "header") return false;
    }
    if ((el.tag === "h1" || el.tag === "h2") && found[el.tag].length < 12) found[el.tag].push(el);
  });
  const siteBar = (el: El) => !!closest(el, (e) => e.tag === "nav" || (!isPage(e) && isSiteBar(e)));
  for (const list of [found.h1, found.h2]) {
    const ok = list.filter((h) => !siteBar(h) && (textIn(h) > 0 || h.children.some((c) => /^(img|svg|picture)$/.test(c.tag))) && isShown(styles, h));
    // Shops keep a "Popular products" inside the closed search box, ahead of everything on the page.
    const best = ok.find((h) => !HIDDEN_NAME.test(label(h)) && !closest(h, (e) => !isPage(e) && isClosedName(e))) ?? ok.find((h) => !HIDDEN_NAME.test(label(h))) ?? ok[0];
    if (best) return best;
  }
  return null;
}

const px = (v: string | undefined): number | null => {
  // Tailwind 4 writes its steps as calc(.25rem*80).
  const steps = v?.match(/^calc\(\s*(-?[\d.]+)(px|rem|em)\s*\*\s*(-?[\d.]+)\s*\)$/);
  if (steps) return parseFloat(steps[1]) * (steps[2] === "px" ? 1 : 16) * parseFloat(steps[3]);
  const m = v?.match(/^(-?[\d.]+)(px|rem|em)?$/);
  return m ? parseFloat(m[1]) * (m[2] && m[2] !== "px" ? 16 : 1) : null;
};

/** Does an absolutely positioned layer (roughly) fill its container? */
export function covers(styles: Styles, el: El, pseudo: string, inCover: boolean): boolean {
  const get = (p: string) => styles.get(el, p, pseudo);
  const w = px(get("width")) ?? px(get("max-width"));
  const h = px(get("height")) ?? px(get("max-height"));
  if ((w !== null && w < 1100) || (h !== null && h < 380)) return false;
  const full = (v?: string) => !!v && /^(100(\.0+)?%|[89]\d%|1\d\d%|100[lsd]?v[wh]|[1-9]\d{3,}px)/.test(v);
  const zero = (v?: string) => v !== undefined && /^-?(0|[\d.]{1,3}(px|%|rem)?)$/.test(v);
  const inset = get("inset");
  const vertical = (inset !== undefined && !/auto/.test(inset)) || (zero(get("top")) && zero(get("bottom"))) || (zero(get("inset-block"))) || full(get("height")) || full(get("min-height"));
  const horizontal = (inset !== undefined && !/auto/.test(inset)) || (zero(get("left")) && zero(get("right"))) || zero(get("inset-inline")) || zero(get("inset-x")) || full(get("width")) || (inCover && w === null);
  return vertical && horizontal;
}

const blurOf = (styles: Styles, el: El, pseudo = "") => px(styles.get(el, "filter", pseudo)?.match(/blur\(\s*([\d.]+(?:px|rem|em)?)\s*\)/)?.[1]) ?? 0;

/** How much of its colour a blurred shape keeps in the middle: a blur wider than the shape spreads it out to almost nothing. */
function glowStrength(styles: Styles, el: El, pseudo: string): number {
  const blur = blurOf(styles, el, pseudo);
  const part = (p: string) => {
    const v = styles.get(el, p, pseudo);
    const size = px(v) ?? (v?.endsWith("%") ? parseFloat(v) * 6 : 600); // a share of the hero, about half a screen
    // Up to a third of the size the middle keeps its colour; then what a Gaussian blur leaves of it.
    return blur * 3 <= size ? 1 : Math.sqrt(1 - Math.exp(-0.16 * (size / blur) ** 2));
  };
  return part("width") * part("height");
}

/** An empty shape so blurred that only a glow is left of it, wherever it stands. */
function isGlow(styles: Styles, el: El): boolean {
  if (el.children.length || el.textLength) return false;
  return blurOf(styles, el) >= 24;
}

/** Drawn as part of the background: no words, nothing to click, taken out of the flow or named so. */
export function isDecor(styles: Styles, el: El): boolean {
  if (/^(header|nav|footer|main|dialog|script|style|template|link|meta|noscript|br|input|button|a|form|iframe|h[1-6]|p)$/.test(el.tag)) return false;
  if (isClosedName(el)) return false;
  const pos = styles.get(el, "position");
  const away = pos === "absolute" || pos === "fixed";
  if (!away && !DECOR_NAME.test(label(el)) && !(el.attrs["aria-hidden"] === "true" && el.tag !== "svg") && !isGlow(styles, el)) return false;
  if ((el.tag === "img" || el.tag === "picture") && !away) return false;
  if (textIn(el) > 2) return false;
  let busy = false;
  walk(el, (e) => { if (/^(a|button|input|form|iframe)$/.test(e.tag)) busy = true; return !busy; });
  return !busy;
}

export function readBackdrop(root: El, styles: Styles, page: URL): Scene {
  const html = root.children.find((c) => c.tag === "html") ?? root;
  const body = html.children.find((c) => c.tag === "body") ?? html;
  const headline = findHeadline(body, styles);
  const scheme = styles.get(html, "color-scheme") ?? styles.get(body, "color-scheme") ?? "";

  let base = /^\s*(only\s+)?dark\b/.test(scheme) && !/light/.test(scheme) ? DARK_CANVAS : WHITE;
  let declared = false;
  let live = false; // canvas / video: painted by a script we don't run
  let tints: Tint[] = [];
  let images: ImageLayer[] = [];
  let lines: Array<{ angle: number; color: Rgba }> = [];
  let texture: SiteBackdrop["pattern"];
  let textureColor: Rgba | undefined;
  let pageGrain = false; // fixed film grain over the whole page
  let behind: SiteBackdrop | null = null;
  const photos: string[] = [];

  const reset = () => { tints = []; images = []; lines = []; texture = undefined; textureColor = undefined; live = false; };
  const addTint = (t: Tint) => { if (tints.length < MAX_TINTS) tints.push(t); };
  const setTexture = (kind: NonNullable<SiteBackdrop["pattern"]>, color?: Rgba) => {
    if (texture && texture !== "grain" && kind === "grain") return;
    texture = kind;
    textureColor = color ?? textureColor;
  };

  const absolute = (raw: string): string | null => {
    try {
      const url = new URL(raw, page);
      return /^https?:$/.test(url.protocol) ? fullRendition(url.toString()) : null;
    } catch {
      return null; // not a URL
    }
  };

  const picture = (raw: string, size: string, opacity: number, cover: boolean, half = false) => {
    if (opacity < 0.015) return;
    if (/^data:/i.test(raw)) {
      let svg = "";
      if (/^data:image\/svg/i.test(raw)) {
        const comma = raw.indexOf(",");
        try { svg = /;base64/i.test(raw.slice(0, comma)) ? Buffer.from(raw.slice(comma + 1), "base64").toString("utf8") : decodeURIComponent(raw.slice(comma + 1)); } catch { svg = raw; }
      }
      if (svg) drawing(svg, size, opacity, cover);
      return;
    }
    const file = raw.split(/[?#]/)[0].split("/").pop()?.toLowerCase() ?? "";
    if (/noise|grain/.test(file)) return setTexture("grain");
    if (/(^|[-_.])grid/.test(file)) return setTexture("grid");
    if (/(^|[-_.])dots?([-_.]|$)/.test(file)) return setTexture("dots");
    if (/\.svg$/.test(file) && /wave|topo|contour/.test(file)) return setTexture("waves");
    if (smallTile(size)) return;
    const url = absolute(raw);
    if (url && images.length < 4) images.push({ url, covers: cover, half, opacity, wash: [], page: behind ?? reduce() });
  };

  /** Inline or data: SVG used as a background layer. */
  const drawing = (svg: string, size: string, opacity: number, cover: boolean) => {
    const s = svg.slice(0, 60_000);
    if (/feTurbulence/i.test(s)) return setTexture("grain");
    if (/<pattern\b/i.test(s) || smallTile(size)) return setTexture(/<circle|<ellipse/i.test(s) ? "dots" : "grid");
    if (!cover && !/feGaussianBlur|blur\(/i.test(s)) return;
    const stops = [...s.matchAll(/stop-color\s*[=:]\s*["']?\s*([^"';>]{3,60})/gi)].slice(0, 12).map((m) => parseCssColor(m[1]));
    const blobs = /feGaussianBlur|blur\(/i.test(s) ? [...s.matchAll(/\sfill\s*=\s*["']([^"']{3,60})["']/gi)].slice(0, 12).map((m) => parseCssColor(m[1])) : [];
    for (const c of [...stops, ...blobs]) if (c && c.a > 0.05) addTint({ shape: "blob", stops: [c], angle: 0, opacity });
  };

  const paint = (el: El, pseudo: string, opacity: number, cover: boolean) => {
    if (pseudo) {
      const content = styles.get(el, "content", pseudo);
      if (!content || /^(none|normal)$/.test(content)) return;
      if (/^(none)$/.test(styles.get(el, "display", pseudo) ?? "") || styles.get(el, "visibility", pseudo) === "hidden") return;
      if (/^["'][^"']{1,}["']$/.test(content)) return; // words or an icon
    }
    if (!pseudo && styles.get(el, "display") === "contents") return; // has no box of its own to paint
    if (/\btext\b/.test(`${styles.get(el, "background-clip", pseudo) ?? ""} ${styles.get(el, "-webkit-background-clip", pseudo) ?? ""}`)) return;
    opacity *= glowStrength(styles, el, pseudo);
    const bg = backgroundOf(styles, el, pseudo);
    const blurred = /blur\(\s*(?!0(px)?\s*\))/.test(styles.get(el, "filter", pseudo) ?? "");
    const c = bg.color;
    if (c && c.a > 0) {
      if (cover && !blurred) {
        if (c.a * opacity >= 0.97) { reset(); base = { ...c, a: 1 }; declared = true; }
        else base = over(c, base, opacity);
      } else if (blurred) addTint({ shape: "blob", stops: [c], angle: 0, opacity });
    }
    for (const layer of [...bg.layers].reverse()) {
      const g = parseGradient(layer.image);
      if (!g) {
        const raw = urlIn(layer.image);
        if (raw) picture(raw, layer.size, opacity, cover);
        continue;
      }
      if (g.repeating || smallTile(layer.size) || g.fine) {
        const ink = g.stops.reduce((m, s) => (deltaE(over(s, base, opacity), base) > deltaE(over(m, base, opacity), base) ? s : m));
        const seen = over(ink, base, opacity);
        if (deltaE(seen, base) < 0.006) continue;
        if (g.type === "radial") setTexture("dots", seen);
        else {
          if (lines.length < MAX_TINTS) lines.push({ angle: g.angle % 180, color: seen });
          setTexture(new Set(lines.map((l) => l.angle)).size > 1 ? "grid" : "lines", seen);
        }
        continue;
      }
      if (g.type === "linear") {
        if (cover && !blurred && opacity > 0.97 && g.stops.every((s) => s.a > 0.97)) {
          const mid = g.stops.reduce((m, s) => ({ r: m.r + s.r / g.stops.length, g: m.g + s.g / g.stops.length, b: m.b + s.b / g.stops.length, a: 1 }), { r: 0, g: 0, b: 0, a: 1 });
          reset();
          base = mid;
          declared = true;
        }
        const tint: Tint = { shape: blurred ? "blob" : "linear", stops: g.stops, at: g.at, angle: g.angle, opacity };
        if (cover && !blurred) for (const i of images) if (i.wash.length < MAX_TINTS) i.wash.push(tint);
        addTint(tint);
      } else addTint({ shape: "blob", stops: g.type === "conic" ? g.stops : [g.stops.reduce((m, s) => (s.a > m.a ? s : m))], angle: 0, opacity });
    }
  };

  const opacityOf = (el: El, pseudo = "") => {
    const v = styles.get(el, "opacity", pseudo);
    if (!v) return 1;
    const n = parseFloat(v) / (v.endsWith("%") ? 100 : 1);
    // Fades in on load: visitors do see it.
    if (n === 0 && !pseudo && (styles.get(el, "animation") || styles.get(el, "animation-name"))) return 1;
    // Or appears once a script has loaded it.
    if (n === 0 && el.tag === "img" && (el.attrs["data-src"] || el.attrs["data-srcset"] || el.attrs["data-lazy-src"])) return 1;
    // Animation libraries write the start of an entrance into the element itself. (A glow that follows the
    // mouse is written the same way, together with its picture, and is not there until the mouse is.)
    if (n <= 0.01 && !pseudo && /(^|;)\s*opacity\s*:/.test(el.attrs.style ?? "") && !/background/.test(el.attrs.style)) return 1;
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
  };

  /** Parked outside the screen (preloaded pictures, skip links). */
  const offscreen = (el: El) => ["left", "top", "right"].some((p) => (px(styles.get(el, p)) ?? 0) <= -900) || (px(styles.get(el, "width")) ?? 9) <= 1;

  /** Full height, about half the width: two pictures side by side fill a hero between them. */
  const isHalf = (el: El) => /^(100%|100[lsd]?vh)/.test(styles.get(el, "height") ?? "") && /^([4-9]\d(\.\d+)?|100)%$/.test(styles.get(el, "width") ?? "");

  const decor = (top: El, filled = false) => {
    let budget = 80;
    const visit = (el: El, opacity: number, inCover: boolean, inHalf: boolean) => {
      if (budget-- <= 0 || styles.get(el, "display") === "none" || styles.get(el, "visibility") === "hidden" || "hidden" in el.attrs || offscreen(el)) return;
      const o = opacity * opacityOf(el);
      if (o < 0.015) return;
      const cover = covers(styles, el, "", inCover);
      const half = cover || inHalf || isHalf(el);
      if (el.tag === "canvas" || el.tag === "video") {
        live = true;
        const still = el.tag === "video" ? absolute(el.attrs.poster || el.attrs["data-poster"] || "data:") : null;
        if (still) photos.push(still);
        return;
      }
      if (el.tag === "svg") { if (el.svg) drawing(el.svg, "", o, cover); return; }
      if (el.tag === "img") {
        const src = sourceOf(el);
        if (src) picture(src, "", o, cover || (inCover && /cover/.test(styles.get(el, "object-fit") ?? "")), half);
        return;
      }
      paint(el, "", o, cover);
      for (const p of ["before", "after"]) paint(el, p, o * opacityOf(el, p), covers(styles, el, p, cover));
      for (const c of el.children) visit(c, o, cover, half);
    };
    visit(top, opacityOf(top) ? 1 : 0, filled, filled);
  };

  // From the page down to the headline: each level paints over the one before.
  const chain: El[] = [];
  for (let p = headline?.parent ?? body.children.find((c) => c.tag === "main") ?? body; p && p !== root; p = p.parent as El) chain.unshift(p);
  // The headline's own section, or the few boxes around it when the page has no sections.
  const section = chain.findLastIndex((el) => el.tag === "section" || (el.tag === "header" && !isPage(el)));
  const hero = section >= 0 ? section : Math.max(0, chain.length - 3);
  for (const [i, el] of chain.entries()) {
    const radius = px(styles.get(el, "border-radius")) ?? 0;
    const width = px(styles.get(el, "max-width")) ?? px(styles.get(el, "width"));
    const card = el !== body && el !== html && ((radius > 4 && width !== null && width < 1000) || isCard(el));
    if (card) break; // the headline sits on a card: what is behind the card is the backdrop
    behind = reduce();
    // <html> only shows its own background when <body> has none; painting both in order gives the same.
    paint(el, "", opacityOf(el) || 1, true);
    overlay(el, "before");
    const next = chain[i + 1] ?? headline;
    // The words may be lifted onto a picture that itself stands in the flow.
    const lifted = !!next && /^(absolute|fixed)$/.test(styles.get(next, "position") ?? "");
    const grid = !!next && /grid$/.test(styles.get(el, "display") ?? "");
    for (const c of el.children) {
      if (c === next) continue;
      if (isDecor(styles, c)) decor(c);
      else if ((lifted || (grid && sameCell(c, next))) && isPicture(c)) decor(c, true);
      else if (i >= hero) glowsIn(c).forEach((g) => decor(g));
    }
  }
  const beside = headline && (pictureBeside() ?? slidePicture());
  if (beside) photos.push(beside);
  // ::after comes last in paint order, so the page's own (often film grain) lies over the hero.
  for (const el of chain.reverse()) overlay(el, "after");
  return { headline, base, declared, backdrop: reduce(), images, photos: [...new Set(photos)].slice(0, 3) };

  /** Glows behind what stands beside the headline (a picture, a card). */
  function glowsIn(el: El): El[] {
    const found: El[] = [];
    let looked = 0;
    walk(el, (e) => {
      if (looked++ > 80 || found.length >= 6 || /^(header|nav|footer|dialog|svg)$/.test(e.tag) || !isShown(styles, e)) return false;
      if (isGlow(styles, e)) found.push(e);
    });
    return found;
  }

  /** Laid into one cell of a grid, one over the other. */
  function sameCell(a: El, b: El): boolean {
    const cell = (el: El) => styles.get(el, "grid-area") ?? [styles.get(el, "grid-row") ?? styles.get(el, "grid-row-start"), styles.get(el, "grid-column") ?? styles.get(el, "grid-column-start")].filter(Boolean).join(" / ");
    return /\d|[a-z]/i.test(cell(a)) && !/auto|span/.test(cell(a)) && cell(a) === cell(b);
  }

  /** Nothing but a picture or a film. */
  function isPicture(el: El): boolean {
    if (/^(header|nav|footer|dialog|script|style|template|noscript|form)$/.test(el.tag) || isClosedName(el) || textIn(el) > 2) return false;
    let found = false;
    walk(el, (e) => { if (/^(img|video)$/.test(e.tag)) found = true; return !found; });
    return found;
  }

  /** The first picture of a slider above the headline. Its slides may all be hidden until a script starts it; how large the file really is shows when it is stored. */
  function slidePicture(): string | null {
    let hit: string | null = null;
    let past = false;
    walk(root, (el) => {
      if (hit || past || (past = el === headline) || /^(nav|footer|dialog|template)$/.test(el.tag) || NO_PHOTO.test(label(el))) return false;
      if (el.tag === "img" && !NO_PHOTO.test(el.attrs.src ?? "") && closest(el, (e) => isSlider(e) && isShown(styles, e))) hit = absolute(sourceOf(el) ?? "data:");
    });
    return hit;
  }

  /** The first large photo in the closest part of the page that holds one next to the headline. */
  function pictureBeside(): string | null {
    for (const part of chain.slice(hero).reverse()) {
      if (isPage(part)) break;
      let looked = 0;
      let hit: string | null = null;
      walk(part, (el) => {
        if (hit || looked++ > 200 || /^(nav|footer|dialog|template)$/.test(el.tag) || (el !== part && isClosedName(el))) return false;
        if (el.tag === "img" && widthOf(el) >= 600 && isShown(styles, el) && !NO_PHOTO.test(`${label(el)} ${el.attrs.src ?? ""}`)) hit = absolute(sourceOf(el) ?? "data:");
      });
      if (hit) return hit;
    }
    return null;
  }

  /** How wide a picture is said to be, by its own attributes; 0 in a small box, which holds a face or a badge however large the file. */
  function widthOf(el: El): number {
    for (let e: El | null = el, up = 0; e && !isPage(e) && up < 5; e = e.parent, up++) if ((px(styles.get(e, "width")) ?? 999) < 300) return 0;
    const offered = [...`${el.attrs.srcset ?? ""} ${el.attrs["data-srcset"] ?? ""}`.slice(0, 20_000).matchAll(/\s(\d{2,5})w/g)].map((m) => Number(m[1]));
    return Math.max(px(el.attrs.width) ?? 0, parseInt(el.attrs["data-image-dimensions"] ?? "0") || 0, ...offered);
  }

  function overlay(el: El, p: "before" | "after") {
    const pos = styles.get(el, "position", p);
    if (pos !== "absolute" && pos !== "fixed") return;
    const had = texture;
    paint(el, p, opacityOf(el, p), covers(styles, el, p, false));
    if (pos === "fixed" && texture === "grain" && had !== "grain") pageGrain = true;
  }

  /** What the layers painted so far amount to. */
  function reduce(): SiteBackdrop {
    if (!texture && pageGrain) texture = "grain";
    const seen: Array<{ tint: Tint; colors: Rgba[] }> = [];
    for (const tint of tints) {
      if (!styles.budget.spend(tint.stops.length * 20)) break;
      const colors = tint.stops.map((s) => over(s, base, tint.opacity));
      const spread = Math.max(...colors.map((c) => deltaE(c, base)), ...colors.map((c) => deltaE(c, colors[0])));
      if (spread >= 0.03) seen.push({ tint, colors });
    }
    const distinct = (list: Rgba[]) => list.reduce<Rgba[]>((out, c) => (out.length < 5 && !out.some((o) => deltaE(o, c) < 0.03) ? [...out, c] : out), []);
    const pattern = texture ? { pattern: texture } : {};
    const solid = (confidence: number): SiteBackdrop => ({ kind: "solid", base: hexOf(base), colors: [], ...pattern, confidence });

    let backdrop: SiteBackdrop;
    if (seen.length === 1 && seen[0].tint.shape === "linear") {
      backdrop = { kind: "linear", base: hexOf(base), colors: distinct(seen[0].colors).map(hexOf), angle: seen[0].tint.angle, ...pattern, confidence: 0.85 };
    } else if (seen.length) {
      const colors = distinct(seen.flatMap((s) => s.colors.filter((c) => deltaE(c, base) >= 0.03)));
      if (colors.length === 1) colors.push(base);
      backdrop = { kind: "mesh", base: hexOf(base), colors: colors.map(hexOf), ...pattern, confidence: 0.8 };
    } else if (texture && texture !== "grain") {
      backdrop = { kind: "pattern", base: hexOf(base), colors: textureColor ? [hexOf(textureColor)] : [], ...pattern, confidence: 0.8 };
    } else backdrop = solid(declared ? 0.95 : styles.rules.length > 20 ? 0.85 : 0.6);
    // The headline sits on something a script draws; the colours under it are only part of the look.
    if (live) backdrop.confidence = Math.min(backdrop.confidence, 0.6);
    return backdrop;
  }
}

/* --------------------------------- Images --------------------------------- */

/** Colour of a covering linear gradient at a point (0..1, 0..1) of its box. */
function washAt(t: Tint): (x: number, y: number) => Rgba {
  const rad = (t.angle * Math.PI) / 180;
  const dx = Math.sin(rad), dy = -Math.cos(rad);
  const reach = (Math.abs(dx) + Math.abs(dy)) / 2 || 1;
  const at = t.at ?? t.stops.map((_, i) => i / (t.stops.length - 1));
  return (x, y) => {
    const p = (((x - 0.5) * dx + (y - 0.5) * dy) / reach + 1) / 2;
    let i = at.findIndex((v) => v >= p);
    if (i < 0) i = at.length - 1;
    if (i === 0) return { ...t.stops[0], a: t.stops[0].a * t.opacity };
    const a = t.stops[i - 1], b = t.stops[i];
    const f = Math.min(1, Math.max(0, (p - at[i - 1]) / (at[i] - at[i - 1] || 1)));
    const m = (u: number, v: number) => u + (v - u) * f;
    // "transparent" is black with no alpha: keep the visible side's colour.
    const from = a.a === 0 ? b : a, to = b.a === 0 ? a : b;
    return { r: m(from.r, to.r), g: m(from.g, to.g), b: m(from.b, to.b), a: m(a.a, b.a) * t.opacity };
  };
}

/** Above this a picture is a photo or illustration (content), not a backdrop. */
const PHOTO = 0.032;
/** Below this next to nothing can be made out in it. */
const FADED = 0.01;

/** Washes of every hue: the corners of the colour cube, half as strong as they can be. */
const HUES = [0, 1, 2, 3, 4, 5, 6, 7].map((i): Rgba => ({ r: i & 4 ? 255 : 0, g: i & 2 ? 255 : 0, b: i & 1 ? 255 : 0, a: 0.5 }));

/** The colours that end up darkest and lightest under a wash: which ones depends on its hue. */
function endsUnder(wash: Rgba, colors: Rgba[]): Rgba[] {
  const seen = colors.map((c) => luminance(hexOf(over(wash, c))));
  let low = 0, high = 0;
  seen.forEach((l, i) => { if (l < seen[low]) low = i; if (l > seen[high]) high = i; });
  return [colors[low], colors[high]];
}

/**
 * How strong a backdrop picture is: its darkest and lightest pixel, others that a card's wash can turn into those, and
 * the even veil of the page's colour that comes closest to what the site lays over it (`seen`, by least squares).
 */
function softness(file: Pixels, seen: Uint8Array, page: Rgba): SoftPicture {
  let dark = page, light = page, along = 0, all = 0;
  const colors = new Map<string, Rgba>();
  for (let k = 0; k < file.data.length; k += 4) {
    const own = over({ r: file.data[k], g: file.data[k + 1], b: file.data[k + 2], a: file.data[k + 3] / 255 }, page);
    colors.set(hexOf(own), own);
    if (k === 0 || lightness(own) < lightness(dark)) dark = own;
    if (k === 0 || lightness(own) > lightness(light)) light = own;
    for (const [o, p, s] of [[own.r, page.r, seen[k]], [own.g, page.g, seen[k + 1]], [own.b, page.b, seen[k + 2]]]) { along += (s - o) * (p - o); all += (p - o) ** 2; }
  }
  const ends = [hexOf(dark), hexOf(light)], own = [...colors.values()];
  const others = new Set(HUES.flatMap((hue) => endsUnder(hue, own)).map(hexOf).filter((c) => !ends.includes(c)));
  return { dark: ends[0], light: ends[1], others: [...others], veil: all ? Math.round(Math.min(1, Math.max(0, along / all)) * 100) / 100 : 0 };
}

/**
 * Downloads the pictures behind the headline and decides what they are: a soft backdrop is kept
 * (kind "image"), a partly transparent glow becomes "mesh" colours, photos are left out.
 */
export async function settleBackdrop(
  scene: Scene,
  load: (url: string) => Promise<Buffer | null>,
  store: (data: Buffer) => Promise<string | null>,
  /** Told about each picture lost to a passing problem. `load` rejects for those; null means "not a usable picture". */
  onFail: (error: unknown) => void = () => {},
  /** Given the photo behind the headline: it never becomes a backdrop, but its owner may want it. */
  onPhoto: (data: Buffer) => void = () => {},
): Promise<SiteBackdrop> {
  const { backdrop, base } = scene;
  const layers = scene.images.slice(-3).reverse(); // topmost first
  let lost: ImageLayer | undefined; // a picture that fills the hero could not be had
  const fail = (layer: ImageLayer, error: unknown) => {
    if (!(error instanceof UnusablePicture)) onFail(error);
    if (layer.covers && layer.opacity > 0.5) lost ??= layer;
  };
  const files = await Promise.all(layers.map((l) => load(l.url).catch((e) => { fail(l, e); return null; })));
  for (let i = 0; i < layers.length; i++) {
    const data = files[i];
    const layer = layers[i];
    if (!data) continue;
    // Decoding has a time limit of its own, which a busy server can miss once.
    const pixels = (await readPixels(data, 64)) ?? (await readPixels(data, 64));
    if (!pixels) {
      fail(layer, new Error("picture not decoded"));
      continue;
    }
    let painted = 0;
    let differs = 0;
    const flat = new Uint8Array(pixels.data.length);
    const washes = layer.wash.map((t) => washAt(t));
    for (let k = 0; k < pixels.data.length; k += 4) {
      const c = { r: pixels.data[k], g: pixels.data[k + 1], b: pixels.data[k + 2], a: pixels.data[k + 3] / 255 };
      let o = over(c, base, layer.opacity);
      const x = ((k / 4) % pixels.w) / Math.max(1, pixels.w - 1);
      const y = Math.floor(k / 4 / pixels.w) / Math.max(1, pixels.h - 1);
      for (const w of washes) o = over(w(x, y), o);
      flat[k] = o.r; flat[k + 1] = o.g; flat[k + 2] = o.b; flat[k + 3] = 255;
      painted += c.a;
      if (deltaE(o, base) > 0.03) differs++;
    }
    const share = painted / (pixels.w * pixels.h);
    const view = { data: flat, w: pixels.w, h: pixels.h };
    const detail = busyness(view);
    const photo = !/\.svg([?#]|$)/i.test(layer.url) && (detail > PHOTO || showsThings(pixels));
    if (photo && isPhoto(pixels)) onPhoto(data);
    if (differs / (pixels.w * pixels.h) < 0.05) continue; // too faint to notice
    // A photo under a shade so deep that only a colour is left of it: visitors see that colour.
    if (photo && layer.covers && detail < FADED) return { ...backdrop, kind: "solid", base: hexOf(average(view, base)), colors: [], confidence: 0.7 };
    if (photo || detail > PHOTO) {
      // A photo filling the hero: the colours under it only support the photo, so the page around it counts.
      if (layer.covers || layer.half) return { ...layer.page, confidence: Math.min(layer.page.confidence, 0.6) };
      continue;
    }
    const colors = blendColors(view, base);
    if (!colors.length) continue;
    if (layer.covers && share > 0.9 && layer.opacity > 0.5) {
      const imageUrl = await store(data).catch((e) => { onFail(e); return null; });
      const spread = lightness(average(view, base));
      const page = Math.abs(spread - lightness(base)) > 0.35 ? average(view, base) : base;
      if (imageUrl) return { kind: "image", base: hexOf(page), colors, imageUrl, soft: softness(pixels, flat, page), ...(backdrop.pattern ? { pattern: backdrop.pattern } : {}), confidence: 0.9 };
    }
    // Glows written in the CSS lie beside the picture's own.
    const own = backdrop.kind === "mesh" ? backdrop.colors : [];
    return { ...backdrop, kind: "mesh", colors: [...new Set([...own, ...colors])].slice(0, 5), confidence: 0.7 };
  }
  // Gradients found in the CSS still stand in for a lost picture. With none, the flat colour under it is
  // known not to be what visitors see: say so, rather than pass a plain card off as the site's look.
  // A section much darker or lighter than its page has the colour of the picture, or of the shade over it,
  // which nobody sees by itself: then the page counts, as it does around a photo.
  if (lost && Math.abs(lightness(base) - lightness(parseCssColor(lost.page.base) ?? base)) > 0.3) return { ...lost.page, confidence: Math.min(lost.page.confidence, 0.45) };
  if (lost) return { ...backdrop, confidence: Math.min(backdrop.confidence, backdrop.kind === "solid" ? 0.45 : 0.6) };
  return backdrop;
}
