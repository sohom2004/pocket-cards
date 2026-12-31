/**
 * A card with a picture behind its words. A website's soft backdrop (`background.soft`) lies under one even wash of the
 * card's colour, as on the site itself: its colours are known, so the wash is only as strong as the words need.
 *
 * A photo stays clear; the words turn near-white or near-black, and a soft shade of the opposite kind lies behind each
 * block of text only. A photo may have any colour anywhere, so the shade is as strong as the words need on its
 * brightest or darkest possible pixel, and no stronger.
 */
import { getTypography } from "@/lib/catalog";
import type { CardSpec } from "@/lib/types";
import { contrast, luminance, mix, rgba } from "@/lib/client/color";
import { cleanMotion } from "@/lib/motion";
import { hiddenByMotion } from "@/lib/restyle";
import { isMeasured, lineCount, textWidth, type Rect } from "./fit";
import { placeFront, type Part } from "./place";
import type { CardGeometry } from "./shape";

/** A little above 4.5, as colours are rounded on the way to the screen. Marks are large, so 3 is enough for them. */
const READS = 4.75, MARK_READS = 3;
const DARK_INK = "#0a0a0c";
/** How much of the card's own colour the shade takes on: more would need a stronger shade. */
const TINT = 0.14;
/** Finishes that lay a veil over the card's surface (globals.css): the words have to read through it too. */
const VEILS: Partial<Record<CardSpec["finish"], Array<[color: string, opacity: number]>>> = {
  gloss: [["#ffffff", 0.2]],
  "soft-touch": [["#000000", 0.14], ["#ffffff", 0.1]],
};
/** Layouts that use the accent as a ground of its own (a panel, a disc): it stays the card's. */
const ACCENT_GROUND = new Set<CardSpec["layout"]>(["split", "sidebar", "band", "badge"]);

/** The even wash over a background photo: just enough to settle it. The slider for the effect's strength moves it. */
const photoWash = ({ intensity = 0.6 }: CardSpec["background"]) => 0.02 + (1 - Math.max(0, Math.min(1, intensity))) * 0.1;

/**
 * Cards on a photo saved before the shade existed say nothing about the photo and have no measured text. They keep the
 * look their owner chose: the palette's own words on the wash below. Another photo (`withPicture`) brings the shade, and so
 * does one of the newer layouts: words do not read on that wash, and there nobody has chosen to live with it.
 */
const keepsOldLook = (spec: CardSpec) => !isMeasured(spec) && !spec.background.imageTone && !spec.background.soft;
const oldWash = ({ palette: p, background: { intensity } }: CardSpec) => {
  const k = Math.max(0, Math.min(1, intensity ?? 0.6));
  return `linear-gradient(180deg, ${rgba(p.background, 0.72 - k * 0.4)} 0%, ${rgba(p.background, 0.86 - k * 0.3)} 100%)`;
};

/** How much of a pixel can come from the photo, 0 when none is shown or the card is an old one, and whether it lies over the card's own background. */
function photoShare(spec: CardSpec): { share: number; over: boolean } {
  const { effect, imageUrl, imageOpacity = 0, motion: raw } = spec.background;
  if (!imageUrl || keepsOldLook(spec)) return { share: 0, over: false };
  const motion = cleanMotion(raw), hidden = hiddenByMotion(spec.background);
  if (effect === "image" || (motion && !motion.off && motion.family === "zoom")) return { share: hidden.picture ? 0 : 1 - photoWash(spec.background), over: false };
  return { share: hidden.pictureOpacity ? 0 : imageOpacity, over: true };
}
export const onPhoto = (spec: CardSpec) => photoShare(spec).share > 0;
/** Are the words white or near-black whatever the palette says? */
export const setsWordColors = (spec: CardSpec) => onPhoto(spec) && !spec.background.soft;

/**
 * White words? A light card keeps its dark ones on a photo known to be bright, or on one so faint that they
 * read without a shade. Anywhere else they would need a white haze, which looks like a stain; a dark one looks natural.
 */
function lightWords(spec: CardSpec): boolean {
  const { palette: p, background: b } = spec;
  if (luminance(p.ink) > luminance(p.background)) return true;
  if (b.imageTone === "light") return false;
  const { share, over } = photoShare(spec);
  return share > 0 && !(over && contrast(DARK_INK, mix(p.background, "#000000", share)) >= READS);
}
/** Tinted with whichever of the card's two main colours is on its side. */
function shadeColor(spec: CardSpec): string {
  const { ink, background } = spec.palette, dark = lightWords(spec);
  return mix(dark ? "#000000" : "#ffffff", luminance(ink) < luminance(background) === dark ? ink : background, TINT);
}
/** The even layer over a picture that is the background itself. */
export function washPaint(spec: CardSpec): string {
  // The effect without its picture is a gradient in the card's colours, which needs no help from the words.
  if (!spec.background.imageUrl || keepsOldLook(spec)) return oldWash(spec);
  const soft = softWash(spec);
  return soft ? rgba(spec.palette.background, soft.wash) : rgba(shadeColor(spec), photoWash(spec.background));
}

/** The accent as foil lettering uses it on a photo: a hint of it, as the letters have to read. */
const foilAccent = (ink: string, accent: string) => mix(ink, accent, 0.35);

type Paint = [color: string, opacity: number];
/** Everything the words are painted with, and how solid. */
function paintsOf(spec: CardSpec, ink: string, shade: string): Paint[] {
  const { accent, accent2 = accent } = spec.palette, words: Paint[] = [[ink, 1]];
  // Older cards draw their contact lines a little transparent (FrontLegacy).
  if (!isMeasured(spec)) words.push([ink, 0.8]);
  // The two ends of the foil the name is painted with, and the shine of spot gloss (globals.css).
  if (spec.finish === "foil") words.push([mix(ink, foilAccent(ink, accent), 0.55), 1], [mix(ink, foilAccent(ink, accent2), 0.3), 1]);
  if (spec.finish === "spot-gloss") words.push([mix(ink, shade, 0.2), 1]);
  return words;
}

/** Do these words read on `ground`, also through the finish's veil? `lighter`: they are meant to be lighter than it. */
function read(spec: CardSpec, words: Paint[], ground: string, lighter: boolean, target = READS): boolean {
  const on = (g: string) => words.every(([paint, opacity]) => { const seen = mix(g, paint, opacity); return luminance(seen) > luminance(g) === lighter && contrast(seen, g) >= target; });
  return on(ground) && (VEILS[spec.finish] ?? []).every(([veil, opacity]) => on(mix(ground, veil, opacity)));
}

/** The least amount from `from` to 1 that is enough, where more is never worse. */
function least(from: number, enough: (amount: number) => boolean): number {
  if (enough(from)) return from;
  let lo = from, hi = 1;
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (enough(mid)) hi = mid; else lo = mid; }
  return hi;
}

/**
 * The wash of the card's colour over a website's soft backdrop: as strong as the site's own, stronger where the name
 * needs it, and as the effect's slider goes down. `grounds` are the hardest colours it leaves under the words. Null for a photo.
 */
function softWash(spec: CardSpec): { wash: number; grounds: string[] } | null {
  const { palette: p, background: b } = spec, { share, over } = photoShare(spec);
  if (!b.soft || share <= 0) return null;
  const { dark, light, others = [], veil } = b.soft;
  // Laid over another effect, the picture is as strong as its own slider says.
  const at = (wash: number) => [dark, light, ...others].map((c) => mix(over ? mix(p.background, c, share) : c, p.background, wash));
  const asked = over ? 0 : 1 - (1 - veil) * Math.max(0, Math.min(1, b.intensity));
  const words = paintsOf(spec, p.ink, p.background), lighter = luminance(p.ink) > luminance(p.background);
  // Words that are weak on the card's plain colour cannot do better than there.
  const target = Math.min(READS, contrast(p.ink, p.background) * 0.96);
  const wash = least(asked, (w) => at(w).every((ground) => read(spec, words, ground, lighter, target)));
  return { wash, grounds: at(wash) };
}

/** Colour of the shade and how much of it the words need over any photo. Null when they need none. */
export function photoShade(spec: CardSpec): { color: string; strength: number } | null {
  const { share, over } = photoShare(spec);
  if (share <= 0 || spec.background.soft) return null;
  const light = lightWords(spec), color = shadeColor(spec), words = paintsOf(spec, photoInk(spec), color);
  // The photo's pixel that is hardest for these words.
  const worst = mix(over ? spec.palette.background : color, light ? "#ffffff" : "#000000", share);
  const strength = least(0, (s) => read(spec, words, mix(worst, color, s), light));
  return strength ? { color, strength } : null;
}

const photoInk = (spec: CardSpec) => (lightWords(spec) ? "#ffffff" : DARK_INK);

/** `color` moved towards `ink` until it is `good`. */
function towards(ink: string, color: string, good: (color: string) => boolean): string {
  let out = color;
  for (let t = 0.05; !good(out) && t <= 1; t += 0.05) out = mix(color, ink, t);
  return out;
}

/** Foil lettering's accents on a picture. Some layouts use the accent as a ground too, where it stays the card's, so they go by names of their own (globals.css). */
export function foilOnPicture(spec: CardSpec): Record<string, string> {
  if (spec.finish !== "foil" || !onPhoto(spec)) return {};
  const { accent, accent2 = accent } = spec.palette, { ink } = wordPalette(spec);
  return { "--foil-accent": foilAccent(ink, accent), "--foil-accent2": foilAccent(ink, accent2) };
}

/** The palette a card's words are drawn with: on a photo near-white or near-black, which need the least shade; on a soft backdrop its own, the smaller words closer to the name's colour. */
export function wordPalette(spec: CardSpec): CardSpec["palette"] {
  if (!onPhoto(spec)) return spec.palette;
  const soft = softWash(spec), { accent, accent2 = accent } = spec.palette;
  const ink = soft ? spec.palette.ink : photoInk(spec), background = soft ? spec.palette.background : shadeColor(spec);
  const words = { ...spec.palette, ink, muted: soft ? towards(ink, spec.palette.muted, (c) => soft.grounds.every((g) => read(spec, [[c, 1]], g, luminance(ink) > luminance(background)))) : ink, background };
  if (ACCENT_GROUND.has(spec.layout)) return words;
  if (spec.finish === "foil") return { ...words, accent: foilAccent(ink, accent), accent2: foilAccent(ink, accent2) };
  let grounds = soft?.grounds;
  if (!grounds) {
    // The ground on which the ink just reads is what a mark may stand on.
    let ground = background;
    for (let t = 0.02; contrast(mix(background, ink, t), ink) >= READS; t += 0.02) ground = mix(background, ink, t);
    grounds = [ground];
  }
  const stands = (c: string) => grounds.every((g) => contrast(c, g) >= MARK_READS);
  return { ...words, accent: towards(ink, accent, stands), accent2: towards(ink, accent2, stands) };
}

/** Large initials carry the shade along their own shapes: a block behind them would cover a third of the picture. */
export function markGlow(spec: CardSpec): string | undefined {
  const shade = photoShade(spec);
  return shade ? [0.6, 1.8].map((r) => `drop-shadow(0 0 calc(var(--mm) * ${r}) ${rgba(shade.color, shade.strength)})`).join(" ") : undefined;
}

/* ------------------------------ Where it lies ------------------------------ */

/** How far a word may stand from where place.ts puts it: in mm, and as a part of its width, which is an estimate. */
const SLACK = 0.7, DRIFT = 0.06;
/** Blocks this close are one, in mm. */
const NEAR = 2.2;
/** ...unless one shape around both would cover this much more of the photo. */
const FILLS = 1.15;
/** Layouts with their contacts side by side. */
const ROWS = new Set<CardSpec["layout"]>(["centered", "frame"]);

const middle = (w: number, h: number, cx: number, cy: number): Rect => ({ x: cx - w / 2, y: cy - h / 2, w, h });

/** The words on the back, which stand in its middle (CardRenderer, Back). Null for the whole card. */
function backBlocks(spec: CardSpec, geo: CardGeometry): Rect[] | null {
  const { content: c, back } = spec, { wMm: W, hMm: H } = geo, min = Math.min(W, H), s = Math.max(0.6, Math.min(1.08, min / 54));
  // The smallest cards set the back in a row; there is hardly a place without words on them.
  if (min <= 30) return null;
  const type = getTypography(spec.typography), column = W - 2 * (5 * s + geo.padX), name = { font: type.display, tracking: type.displayTracking }, em = 2.35 * s;
  const fit = (text: string, size: number, width: number, font: { font: string; tracking?: number; upper?: boolean }) => {
    // Widths are estimates: a text that only just fits on its lines gets room for one more.
    const n = Math.min(lineCount(text, { ...font, size }, width * 0.92), 5), all = textWidth(text, { ...font, size });
    return { w: (n > 1 ? width : Math.min(width, all)) + 2, h: n * size * 1.25 };
  };
  const label = { font: type.body, upper: type.uppercaseLabels, tracking: type.uppercaseLabels ? 0.14 : 0.02 };
  switch (back?.style) {
    case "text": { const t = fit(back.text || c.tagline || c.company || c.name, 1.7 * em, column * 0.88, name); return [middle(t.w, t.h, W / 2, H / 2)]; }
    case "logo": return [middle(Math.max(W * 0.5, c.company ? fit(c.company, em, column, label).w : 0), min * 0.4 + (c.company ? 7 * s : 0), W / 2, H / 2)];
    case "pattern": return [];
    default: {
      const q = Math.min(H * 0.5, W * 0.46, 30), n = fit(c.name, 1.25 * em, column, name), under = c.website || c.company, u = under ? fit(under, em, column, label) : { w: 0, h: 0 }, h = n.h + u.h + (under ? em * 0.4 : 0);
      // The code stands on paper of its own.
      return [middle(Math.max(n.w, u.w), h, W / 2, H / 2 + (q + 2.6 * s) / 2)];
    }
  }
}

/** The blocks of words and marks that stand on the photo, in mm. Null when their place is not known. */
export function wordBlocks(spec: CardSpec, geo: CardGeometry, side: "front" | "back"): Rect[] | null {
  if (side === "back") return backBlocks(spec, geo);
  if (!isMeasured(spec)) return null;
  const { parts, plan, word } = placeFront(spec, geo);
  // Words on the colour panel and the badge's disc have a ground of their own, large initials a glow (markGlow).
  const bare = parts.filter((x) => !x.panel && !((x.kind === "initials" || x.kind === "logo") && spec.layout === "badge") && !(x.kind === "initials" && spec.layout === "monogram"));
  const inRows = bare.filter((x) => x.kind === "contact" && ROWS.has(spec.layout)), blocks = bare.filter((x) => !inRows.includes(x)).map((x) => roomFor(x, geo.wMm - 2 * plan.padX));
  if (inRows.length) {
    // The browser may break the rows at another place: room for all of them side by side.
    const b = around(inRows.map((x) => x.box)), w = Math.max(b.w, Math.min(geo.wMm - 2 * plan.padX, inRows.reduce((sum, x) => sum + x.box.w + plan.contactSize * 1.1, 0)));
    blocks.push({ x: b.x + b.w / 2 - w / 2 - SLACK, y: b.y - SLACK / 2, w: w + 2 * SLACK, h: b.h + SLACK });
  }
  return joined([...blocks, ...(word ? [{ x: 0, y: word.top, w: geo.wMm, h: geo.hMm - word.top }] : [])]);
}

/** Where a part may end up. An address the plan breaks may still fit on one line in the browser, at most `most` wide. */
function roomFor({ kind, box, align, lines, size }: Part, most: number): Rect {
  const whole = kind === "contact" && lines.length > 1 ? box.w * (lines.join("").length / Math.max(...lines.map((l) => l.length))) : box.w;
  const w = Math.max(box.w, Math.min(most, whole)) + (kind === "logo" ? 0 : box.w * DRIFT), more = w - box.w;
  const x = box.x - (align === "right" ? more : align === "center" ? more / 2 : 0);
  // Letters reach out of a tight line, most of all in a large name.
  const above = SLACK / 2 + (kind === "name" ? size * 0.12 : 0);
  return { x: x - SLACK, y: box.y - above, w: w + 2 * SLACK, h: box.h + 2 * above };
}

const around = (list: Rect[]): Rect => {
  const x = Math.min(...list.map((r) => r.x)), y = Math.min(...list.map((r) => r.y));
  return { x, y, w: Math.max(...list.map((r) => r.x + r.w)) - x, h: Math.max(...list.map((r) => r.y + r.h)) - y };
};

/** Lines that stand together get one shape: a shade that follows each line's length looks like a stain. */
function joined(blocks: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (let next of [...blocks].sort((a, b) => a.y - b.y)) {
    const area = (r: Rect) => r.w * r.h;
    const near = (r: Rect) => area(around([next, r])) < (area(next) + area(r)) * FILLS && next.y - (r.y + r.h) < NEAR && r.y - (next.y + next.h) < NEAR && next.x < r.x + r.w && r.x < next.x + next.w;
    for (let i = out.findIndex(near); i >= 0; i = out.findIndex(near)) next = around([next, ...out.splice(i, 1)]);
    out.push(next);
  }
  return out;
}

/** Softness of the shade's edge in mm, and how much the blurred shape is lifted so that it is full before its middle. */
const SOFT = 2.2, LIFT = 2;
/** A gap to the card's edge up to this wide is shaded too: it would look like a bright rim. */
const RIM = 4;

/** Share of a wide blurred edge that is reached `at` softnesses inside it (normal distribution, Zelen & Severo). */
function reached(at: number): number {
  const t = 1 / (1 + 0.33267 * Math.abs(at)), tail = 0.39894 * Math.exp((-at * at) / 2) * t * (0.4361836 + t * (-0.1201676 + t * 0.937298));
  return at > 0 ? 1 - tail : tail;
}

/** The block, grown until the shade is full at its corners once it is blurred, and on to a near edge of the card. */
function grown({ x, y, w, h }: Rect, { wMm: W, hMm: H }: CardGeometry): Rect {
  let g = 0;
  const along = (len: number) => reached(g / SOFT) - reached(-(len + g) / SOFT);
  while (along(w) * along(h) * LIFT < 1 && g < 3 * SOFT) g += 0.2;
  const from = (at: number) => (at < RIM ? -2 * SOFT : at - g), to = (at: number, size: number) => (size - at < RIM ? size + 2 * SOFT : at + g);
  const [x0, y0] = [from(x), from(y)];
  return { x: x0, y: y0, w: to(x + w, W) - x0, h: to(y + h, H) - y0 };
}

export function PhotoShade({ spec, geo, side, uid }: { spec: CardSpec; geo: CardGeometry; side: "front" | "back"; uid: string }) {
  const soft = photoShare(spec).over && softWash(spec);
  // Where the picture is the background itself, the wash lies right over it, under any movement (washPaint).
  if (soft) return <div className="pc-layer" aria-hidden style={{ background: rgba(spec.palette.background, soft.wash) }} />;
  const shade = photoShade(spec);
  if (!shade) return null;
  const blocks = wordBlocks(spec, geo, side), { wMm: W, hMm: H } = geo;
  if (!blocks) return <div className="pc-layer" aria-hidden style={{ background: rgba(shade.color, shade.strength) }} />;
  return (
    <div className="pc-trim" aria-hidden>
      <svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ display: "block", overflow: "visible" }}>
        <filter id={`${uid}-soft`} filterUnits="userSpaceOnUse" x={-W} y={-H} width={3 * W} height={3 * H} colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation={SOFT} />
          <feComponentTransfer><feFuncA type="linear" slope={LIFT} /></feComponentTransfer>
        </filter>
        <g opacity={Math.round(shade.strength * 1000) / 1000}>
          <g fill={shade.color} filter={`url(#${uid}-soft)`}>{blocks.map((b, i) => <rect key={i} {...rounded(grown(b, geo))} />)}</g>
        </g>
      </svg>
    </div>
  );
}

function rounded({ x, y, w, h }: Rect) {
  const r = (v: number) => Math.round(v * 100) / 100;
  return { x: r(x), y: r(y), width: r(w), height: r(h) };
}
