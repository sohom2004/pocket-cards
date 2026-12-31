/**
 * The print-friendly version of a card: a flat drawing in millimetres, worked out from the
 * CardSpec whenever it is needed (nothing is stored). It keeps the card's format, colours, type
 * and arrangement, and leaves out everything that only works on a screen: movement, light,
 * translucency, texture behind words.
 *
 * Rules: words sit on plain paper at 7:1 contrast or more and are never under 6.5 pt; lines are
 * at least 0.2 mm; a dark or strongly coloured card turns into light paper with one solid panel
 * of its colour; a logo keeps the colour it was designed against.
 *
 * A card with measured text is first tried in the very arrangement it has on screen
 * (print-front.ts); the arrangements here serve older cards and those whose words need more room.
 *
 * Contents (line):
 *    39  Text
 *    89  Model
 *   136  planPrint: what fits, what moves to the back
 */
import { breakParts, contactLines, isMeasured, monogram, textWidth, type TextStyle } from "@/components/card/fit";
import { onAccentInk } from "@/components/card/inks";
import { cardGeometry } from "@/components/card/shape";
import { getTypography } from "./catalog";
import { contrast, luminance, mix, normalizeHex, readableOn } from "./client/color";
import type { LogoInk } from "./logo-ink";
import { artForPaper } from "./print-art";
import { inkOf, mirrorFront } from "./print-front";
import { inkFor, logoOn, MIN_TYPE, panelInk, PT, r2, rectPath, visible, type PrintImage, type PrintModel, type PrintShape, type PrintText } from "./print-model";
import { drawScene, sceneOf } from "./print-scene";
import { flatten, outlineOf, safeBox, type Rect } from "./print-shape";
import type { CardSpec } from "./types";

export { flatten, safeBox, type Rect };
export { MIN_LINE, MIN_TYPE, PT, type PrintDrawing, type PrintImage, type PrintModel, type PrintShape, type PrintText } from "./print-model";

const MIN_NAME = 9 * PT;
/** The next size to try. Not written out in the loops: there the production build loses the name of MIN_TYPE (tests/built.test.mjs). */
const smaller = (size: number) => Math.max(MIN_TYPE, size - 0.3);

/* ----------------------------------- Text ----------------------------------- */

const measured = new Map<string, Array<{ part: string; w: number; bare: number }>>();
/** Parts of a text with their widths at size 1: a plan tries many sizes of the same few texts. */
function partsOf(text: string, st: TextStyle) {
  const key = `${st.font}|${st.tracking ?? 0}|${text}`;
  let parts = measured.get(key);
  if (!parts) {
    const unit = { ...st, size: 1 };
    parts = breakParts(text.trim()).map((part) => ({ part, w: textWidth(part, unit), bare: textWidth(part.trimEnd(), unit) }));
    if (measured.size > 400) measured.clear();
    measured.set(key, parts);
  }
  return parts;
}

/**
 * Lines of a text in a column. Words break only where an address may break; null when one is wider than
 * the column, except with "hard", which then breaks it between letters.
 */
function fold(text: string, st: TextStyle, width: number, broken: Broken): string[] | null {
  const lines: string[] = [];
  const max = width / st.size;
  let cur = "", at = 0;
  for (const { part, w, bare } of partsOf(text, st)) {
    if (at && at + bare > max) { lines.push(cur.trimEnd()); cur = ""; at = 0; }
    if (bare <= max) { cur += part; at += w; continue; }
    if (broken !== "hard") return null;
    for (const ch of part) {
      const one = textWidth(ch, { ...st, size: 1 });
      if (at && at + one > max) { lines.push(cur); cur = ""; at = 0; }
      cur += ch;
      at += one;
    }
  }
  if (cur.trim()) lines.push(cur.trimEnd());
  return lines;
}

interface Block {
  role: PrintText["role"];
  lines: string[];
  style: Pick<PrintText, "size" | "font" | "weight" | "tracking" | "color">;
  /** Line height in em. */
  leading: number;
  /** Space above, mm. */
  gap: number;
}
const heightOf = (blocks: Block[]) => blocks.reduce((n, b, i) => n + (i ? b.gap : 0) + b.lines.length * b.style.size * b.leading, 0);

/* ----------------------------------- Model ---------------------------------- */

function initials(name: string, company?: string): string {
  const parts = (name || company || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Where the panel (or the motif on a light card) goes, and which way the text runs. */
type Side = "right" | "left" | "top" | "none";
/** How far words may be broken: whole details on a line, over more lines, all details
 * running on in one paragraph, or (last) between letters. */
type Broken = "no" | "yes" | "loose" | "flow" | "hard";

/** One way to fill a side. The planner tries them in order until the words fit. */
interface Attempt {
  side: "front" | "back";
  /** With the panel, picture or initials; without, words get the whole card. */
  decor: boolean;
  /** Front: what is said beside the name. */
  title?: string;
  company?: string;
  contacts: string[];
  tagline?: string;
  logo: boolean;
  /** Words longer than a line may be broken between letters. */
  hard?: boolean;
  /** Back: what the front had no room for. */
  extras: string[];
}

export interface PrintPlan {
  front: PrintModel;
  back: PrintModel;
  /** Details that are on the back because the front had no room for them. */
  moved: string[];
  /** Details that fit on neither side. */
  omitted: string[];
}

const LOGO = "logo";
const plans = new WeakMap<CardSpec, { logo: LogoInk | null; plan: PrintPlan }>();

/**
 * Both sides together. Every supplied detail is printed: first smaller and tighter, then without the
 * panel, then with the least important details on the back. `omitted` is what even that cannot hold.
 */
export function planPrint(spec: CardSpec, logo: LogoInk | null = null): PrintPlan {
  const hit = plans.get(spec);
  if (hit && hit.logo === logo) return hit.plan;
  const c = spec.content;
  // The line that leads stands first, so it is the last to go.
  const contacts = contactLines(c), core = [c.email, c.phone, c.lead === "website" ? c.website : undefined].map((v) => v?.trim()).filter(Boolean).length;
  const tagline = c.tagline?.trim() || undefined, title = c.title?.trim() || undefined, company = c.company?.trim() || undefined;

  // Each step gives one more detail to the back, the least important first.
  let step: Attempt = { side: "front", decor: true, title, company, contacts, tagline, logo: !!c.logoUrl, extras: [] };
  const steps = [step];
  const give = (value: string, change: Partial<Attempt>) => { step = { ...step, ...change, extras: [value, ...step.extras] }; steps.push(step); };
  if (tagline) give(tagline, { tagline: undefined });
  while (step.contacts.length > core) give(step.contacts[step.contacts.length - 1], { contacts: step.contacts.slice(0, -1) });
  if (step.logo) give(LOGO, { logo: false });
  while (step.contacts.length) give(step.contacts[step.contacts.length - 1], { contacts: step.contacts.slice(0, -1) });
  if (company) give(company, { company: undefined });
  if (title) give(title, { title: undefined });

  const ink = inkOf(spec, logo), plan = asOnScreen(spec, ink, steps[steps.length - 1]) ?? arrange(spec, ink, steps);
  plans.set(spec, { logo, plan });
  return plan;
}

/** The front in the screen's own arrangement, with the back holding the rest; null when that breaks a rule or loses a detail. */
function asOnScreen(spec: CardSpec, logo: LogoInk | null, step: Attempt): PrintPlan | null {
  const mirrored = isMeasured(spec) ? mirrorFront(spec, logo) : null;
  if (!mirrored) return null;
  const { model: front, hidden } = mirrored, ask: Attempt = { ...step, side: "back", extras: hidden };
  const back = draw(spec, ask, logo) ?? draw(spec, { ...ask, decor: false }, logo);
  return back && !back.cut.length ? { front, back, moved: hidden, omitted: [] } : null;
}

/** The front with as many of the details as it can hold, and the back with the rest. */
function arrange(spec: CardSpec, logo: LogoInk | null, steps: Attempt[]): PrintPlan {
  const step = steps[steps.length - 1];
  let front: PrintModel | null = null, moved: string[] = [];
  // A word is torn apart only when no arrangement on either side can keep it whole.
  for (const s of [...steps, ...steps.map((x) => ({ ...x, decor: false, hard: true }))]) {
    front = (s.decor ? draw(spec, s, logo) : null) ?? draw(spec, { ...s, decor: false }, logo);
    if (!front) continue;
    // The photo of a badge card takes the logo's place on the panel.
    const unseen = s.logo && !front.images.some((i) => i.kind === "logo");
    moved = unseen ? [...s.extras, LOGO] : s.extras;
    break;
  }
  front ??= draw(spec, { ...step, decor: false }, logo, true)!;

  const backWith = (extras: string[]) => {
    const s: Attempt = { ...step, side: "back", extras };
    return draw(spec, s, logo) ?? draw(spec, { ...s, decor: false }, logo, !extras.length);
  };
  let back = backWith(moved);
  let kept = moved;
  if (!back) {
    // Not everything fits: as much as possible, the most important first.
    kept = [];
    back = backWith(kept)!;
    for (const x of moved) {
      const more = backWith([...kept, x]);
      if (more) { back = more; kept = [...kept, x]; }
    }
  }
  const omitted = moved.filter((x) => !kept.includes(x));
  return { front, back, moved: kept, omitted: [...omitted, ...back.cut] };
}

export function toPrint(spec: CardSpec, side: "front" | "back" = "front", logo: LogoInk | null = null): PrintModel {
  return planPrint(spec, logo)[side];
}

const NEAREST: Partial<Record<string, string>> = { band: "classic", figure: "classic", ledger: "classic", headline: "stacked", frame: "centered", marquee: "stacked" };

/** Draws one side as asked, or returns null when the words do not fit. `last` accepts any fit at all. */
function draw(spec: CardSpec, ask: Attempt, logo: LogoInk | null, last = false): PrintModel | null {
  const { side, decor } = ask;
  const geo = cardGeometry(spec);
  const { wMm: w, hMm: h } = geo;
  const c = spec.content;
  const type = getTypography(spec.typography);
  const p = { ground: normalizeHex(spec.palette.background, "#ffffff"), ink: normalizeHex(spec.palette.ink), accent: normalizeHex(spec.palette.accent), accent2: normalizeHex(spec.palette.accent2 ?? spec.palette.accent) };
  const straight = geo.shape === "rect";
  const custom = geo.shape === "custom";
  const round = geo.shape === "circle";
  const small = Math.min(w, h) <= 42;
  const tall = h > w * 1.1;

  const light = luminance(p.ground) >= 0.6;
  const paper = light ? p.ground : "#ffffff";
  const ink = inkFor(contrast(p.ink, paper) >= 7 ? p.ink : p.ground, paper, 7);
  const soft = inkFor(mix(ink, paper, 0.22), paper, 7);
  // New cards show their background's idea on the front; a logo on the back stands on plain colour.
  const kind = side === "back" && c.logoUrl && isMeasured(spec) ? "none" : sceneOf(spec);
  const style = spec.back?.enabled === false ? "qr" : (spec.back?.style ?? "qr");

  // The nearest of the older layouts, for a card that cannot be printed just as it looks on screen.
  let layout: string = NEAREST[spec.layout] ?? spec.layout;
  if (round || custom) layout = "centered";
  // Cards that had a solid block of accent keep it; the logo was drawn for that colour.
  // On the back the logo goes onto that colour too, since nothing says it shows on any other.
  const accented = !custom && (layout === "split" || layout === "sidebar");
  const block = accented && (side === "front" || (!!c.logoUrl && !round && style !== "text" && style !== "pattern"));
  const blockInk = isMeasured(spec) ? panelInk(p.accent, p.ground, paper, logo, !!c.logoUrl) : p.accent;
  const mark_ = c.logoUrl ? logoOn(logo, [block ? blockInk : p.ground, p.accent, p.ground, "#ffffff", "#0b0b0d"], [p.ink, p.ground, p.accent], block && isMeasured(spec) ? onAccentInk({ ...spec.palette, accent: blockInk }) : undefined) : null;
  const backing = mark_?.ground ?? (block ? blockInk : p.ground);
  const panelled = decor && !custom && (block || !light);
  const where: Side = custom ? "none" : side === "back" ? (tall || round ? "top" : "left") : layout === "split" || layout === "sidebar" ? (tall ? "top" : "left") : layout === "centered" || layout === "badge" || tall ? "top" : layout === "stacked" && !small ? "top" : "right";
  // A round back needs all its width for the code.
  const share = side === "back" ? (panelled && !round ? 0.3 : 0) : layout === "sidebar" && !tall ? 0.17 : layout === "split" ? 0.36 : where === "top" ? (tall ? 0.34 : light ? 0.28 : 0.36) : 0.32;

  const outlineMm = outlineOf(geo.path);
  const pad = small ? 3.6 : 5;
  const inset = (m: number): Rect => (straight ? { x: m, y: m, w: w - 2 * m, h: h - 2 * m } : safeBox(outlineMm, w, h, Math.min(3, m * 0.7)));
  const safe = inset(pad);
  const full: Rect = { x: 0, y: 0, w, h };
  const shapes: PrintShape[] = [];
  const images: PrintImage[] = [];
  const texts: PrintText[] = [];
  const cut: string[] = [];
  const model: PrintModel = { w, h, outline: geo.path, straight, paper, shapes, images, texts, cut };

  /* The feature area: panel, photo or motif. Text never enters it. */
  const hasMotif = kind !== "none";
  const qrBack = side === "back" && style === "qr";
  let feature: Rect | null = !decor || where === "none" || !(panelled || (hasMotif && side === "front")) || share === 0 ? null
    : where === "top" ? { x: 0, y: 0, w, h: h * share }
    : { x: where === "left" ? 0 : w * (1 - share), y: 0, w: w * share, h };
  if (qrBack && small && feature) feature = where === "left" ? { ...feature, w: w * 0.12 } : { ...feature, h: h * 0.12 };
  // Without a logo, a panel shows the background's idea; layouts built on initials keep them.
  const initialled = layout === "monogram" || layout === "split" || layout === "badge" || side === "back" || !hasMotif;
  const { motion, colors: seenColors } = spec.background;
  const own = ((motion && !motion.off ? motion.colors : undefined) ?? seenColors ?? []).filter((x) => /^#[0-9a-f]{6}$/i.test(x));

  const mark = (box: Rect, on: string, share_ = 0.6) => {
    const text = isMeasured(spec) ? monogram(c.name, c.company) : initials(c.name, c.company);
    if (!text) return;
    const unit = textWidth(text, { font: type.display, size: 1 });
    const size = Math.max(MIN_TYPE, Math.min(box.h * share_, (box.w * 0.72) / unit));
    const color = [p.accent, p.ink, readableOn(on, p.ground, p.ink, "#0b0b0d", "#ffffff")].find((x) => contrast(x, on) >= 4.5) ?? readableOn(on, "#000000", "#ffffff");
    put({ text, role: "mark", x: box.x + box.w / 2, y: box.y + box.h / 2 + size * 0.355, anchor: "middle", size, font: "display", weight: type.displayWeight, tracking: 0, color, on });
  };
  const put = (t: Omit<PrintText, "box">) => {
    const tw = textWidth(t.text, { font: t.font === "display" ? type.display : type.body, size: t.size, tracking: t.tracking });
    texts.push({ ...t, x: r2(t.x), y: r2(t.y), size: r2(t.size * 1000) / 1000, box: { x: t.x - (t.anchor === "middle" ? tw / 2 : t.anchor === "end" ? tw : 0), y: t.y - t.size * 0.8, w: tw, h: t.size * 1.05 } });
  };
  /** The visible part of the logo fills the box; an empty margin in the file does not count. */
  const putLogo = (box: Rect, align: PrintImage["align"], paint?: string) => {
    const image: PrintImage = { href: c.logoUrl!, kind: "logo", box, fit: "contain", align, ...(paint ? { paint } : {}) };
    if (logo) {
      const { x, y, w: vw, h: vh } = logo.box, k = Math.min(box.w / (vw * logo.ratio), box.h / vh);
      const sw = vw * logo.ratio * k, sh = vh * k;
      const sx = box.x + (align === "left" ? 0 : align === "right" ? box.w - sw : (box.w - sw) / 2), sy = box.y + (box.h - sh) / 2;
      image.box = { x: sx, y: sy, w: sw, h: sh };
      image.whole = { x: sx - x * logo.ratio * k, y: sy - y * k, w: logo.ratio * k, h: k };
    }
    images.push(image);
  };
  /** Part of the card's safe area that lies in `r`. */
  const inSafe = (r: Rect, by = 0): Rect => {
    const x = Math.max(r.x + by, safe.x), y = Math.max(r.y + by, safe.y);
    return { x, y, w: Math.max(1, Math.min(r.x + r.w - by, safe.x + safe.w) - x), h: Math.max(1, Math.min(r.y + r.h - by, safe.y + safe.h) - y) };
  };

  if (feature) {
    const on = panelled ? backing : paper;
    const photo = kind === "photo" && !block && side === "front";
    if (panelled && !photo) shapes.push({ d: rectPath(feature), fill: backing });
    // A pale block on white paper needs an edge.
    if (panelled && !photo && contrast(backing, paper) < 1.25) shapes.push({ d: rectPath(where === "top" ? { x: 0, y: feature.h - 1, w, h: 1 } : { x: where === "left" ? feature.w - 1 : feature.x, y: 0, w: 1, h }), fill: light ? ink : p.ground });
    if (photo) images.push({ href: spec.background.imageUrl!, kind: "photo", box: feature, fit: "cover", align: "center" });
    else if (hasMotif && !block && !(kind === "swirl" && initialled)) { // rings and initials would tangle
      // A picture made of lines needs its brightest colours; colour bands keep the original order.
      const bold = [...own].sort((a, b) => contrast(b, on) - contrast(a, on));
      const inks = own.length >= 2 ? (kind === "swirl" ? [bold[0], bold[2] ?? bold[1], bold[3] ?? bold[1]] : own.slice(0, 5)) : [p.accent, p.accent2, mix(p.accent, on, 0.45)];
      const seen = inks.filter((x) => contrast(x, on) > 1.12);
      if (!seen.length) seen.push(mix(ink, on, 0.6));
      if (seen.length < 2) seen.push(mix(seen[0], on, 0.5));
      // A logo or monogram printed on the panel needs calm around it: the drawing steps back.
      const calm = panelled && (!!c.logoUrl || initialled);
      shapes.push(...drawScene(kind, feature, calm ? seen.map((x) => mix(x, on, 0.6)) : seen, on, { w, h }));
    }
  }

  /* What stands on the panel. */
  const logoOnPanel = !!feature && panelled && !!c.logoUrl && !(qrBack && small);
  if (feature && panelled && !(qrBack && small)) {
    const spot = inSafe(feature, 3);
    const portraitUrl = side === "front" && layout === "badge" ? c.avatarUrl : undefined;
    if (portraitUrl) {
      const d = Math.min(spot.w, spot.h);
      images.push({ href: portraitUrl, kind: "portrait", box: { x: spot.x + (spot.w - d) / 2, y: spot.y + (spot.h - d) / 2, w: d, h: d }, fit: "cover", align: "center", round: true });
    } else if (c.logoUrl) {
      const bw = Math.min(spot.w, where === "top" ? 38 : 26), bh = Math.min(spot.h, where === "top" ? 13 : 16);
      const box = { x: where === "top" && layout === "stacked" && side === "front" ? spot.x : spot.x + (spot.w - bw) / 2, y: spot.y + (spot.h - bh) / 2, w: bw, h: bh };
      if (hasMotif && !block) shapes.push({ d: rectPath({ x: box.x - 1.5, y: box.y - 1.5, w: box.w + 3, h: box.h + 3 }), fill: backing, clip: feature });
      if (kind === "photo" && !block) {
        // A photo cannot carry a logo safely: it gets its own plate over the picture.
        shapes.pop();
        shapes.push({ d: rectPath({ x: box.x - 1.5, y: box.y - 1.5, w: box.w + 3, h: box.h + 3 }), fill: backing });
      }
      putLogo(box, where === "top" && layout === "stacked" && side === "front" ? "left" : "center", mark_?.paint);
    } else if (kind !== "photo" && initialled) mark(spot, backing, layout === "monogram" || layout === "split" ? 0.62 : 0.5);
  }

  /** The column that is left for words, `m` mm from the edge. */
  const columnAt = (m: number): Rect => {
    const s = inset(m), col = { ...s }, gap = small ? 3 : 4.5;
    if (!feature) return col;
    if (where === "top") { col.y = Math.max(s.y, feature.h + (small ? 2.4 : 4)); col.h = s.y + s.h - col.y; }
    else if (where === "left") { col.x = Math.max(s.x, feature.w + gap); col.w = s.x + s.w - col.x; }
    else col.w = Math.max(10, Math.min(s.x + s.w, feature.x - gap) - s.x);
    return col;
  };
  const column = columnAt(pad);
  /** A logo among the words: on the paper itself if it shows there, else on a plate of the colour it had. */
  const paperLogo = !c.logoUrl ? null : (() => {
    if (logo?.mono) return { ...logoOn(logo, [paper], [p.ink, p.ground]), plate: false };
    const on = logo && !logo.opaque && visible(logo, paper) >= 0.85 ? paper : light && !block && !logo ? paper : backing;
    return { ground: on, paint: undefined, plate: on !== paper };
  })();
  const logoInText = (box: Rect, align: PrintImage["align"]) => {
    // The plate stays inside the box, so nothing beside it is touched.
    const inner = paperLogo!.plate ? { x: box.x + 1.2, y: box.y + 0.9, w: box.w - 2.4, h: box.h - 1.8 } : box;
    if (paperLogo!.plate) shapes.push({ d: rectPath(box), fill: paperLogo!.ground });
    putLogo(inner, paperLogo!.plate ? "center" : align, paperLogo!.paint);
  };

  const middle = layout === "centered" || layout === "badge";
  const body = (size: number, color: string, extra: Partial<Block["style"]> = {}) => ({ size, font: "body" as const, weight: 500, tracking: 0, color, ...extra });
  const nameStyle = (size: number): Block["style"] => ({ size, font: "display", weight: type.displayWeight, tracking: type.displayTracking, color: ink });
  const nameLines = (size: number, width: number, broken: Broken) => fold(c.name, { font: type.display, size, tracking: Math.max(0, type.displayTracking) }, width, broken);
  const place = (blocks: Block[], x: number, y: number, anchor: PrintText["anchor"]) => {
    let at = y;
    blocks.forEach((b, i) => {
      if (i) at += b.gap;
      for (const text of b.lines) { put({ ...b.style, text, role: b.role, x, y: at + b.style.size * (b.leading / 2 + 0.33), anchor, on: paper }); at += b.style.size * b.leading; }
    });
    return at;
  };
  /** Line height of details; closer when room is short. */
  let lead = 1.3;
  /** Details one under the other, or null when one needs more than `max` lines. */
  const list = (values: string[], width: number, size: number, broken: Broken, max: number, air = 0.16): Block[] | null => {
    const out: Block[] = [];
    for (const v of broken === "flow" && values.length ? [values.join(" · ")] : values) {
      const lines = fold(v, { font: type.body, size }, width, broken);
      if (!lines || lines.length > max) return null;
      out.push({ role: "contact", lines, style: body(size, ink), leading: lead, gap: size * (air + (lines.length > 1 ? 0.2 : 0)) });
    }
    return out;
  };
  interface Foot { cols: Array<{ dx: number; blocks: Block[] }>; h: number }
  /** The same in one column or in two. */
  const feet = (values: string[], width: number, size: number, broken: Broken, max: number, two: boolean): Foot | null => {
    const one = list(values, width, size, broken, max);
    let best: Foot | null = one && { cols: [{ dx: 0, blocks: one }], h: heightOf(one) };
    if (!two || values.length < 2 || width < 44) return best;
    for (const part of [0.5, 0.6, 0.4]) {
      const lw = (width - 3) * part, rw = width - 3 - lw;
      for (let n = 1; n < values.length; n++) {
        const l = list(values.slice(0, n), lw, size, broken, max), r = list(values.slice(n), rw, size, broken, max);
        const fh = l && r ? Math.max(heightOf(l), heightOf(r)) : Infinity;
        if (l && r && fh < (best?.h ?? Infinity) - 0.2) best = { cols: [{ dx: 0, blocks: l }, { dx: lw + 3, blocks: r }], h: fh };
      }
    }
    return best;
  };
  const placeFeet = (f: Foot, x: number, y: number, anchor: PrintText["anchor"]) => f.cols.forEach((col) => place(col.blocks, x + col.dx, y, anchor));

  if (!(side === "back" ? backFace() : frontFace())) return null;

  // Without its panel a coloured card still shows its colour: a band in the margin, or an outline.
  const bare = !decor && (accented || !light);
  if (bare && straight) shapes.push({ d: rectPath({ x: 0, y: 0, w, h: 1.6 }), fill: accented ? p.accent : p.ground });
  if (bare && !straight && !custom && !(round && side === "back")) shapes.push({ d: geo.path, stroke: accented ? p.accent : p.ground, width: 2 });
  if (!light && (custom || (round && side === "back"))) shapes.push({ d: geo.path, stroke: p.ground, width: 2.6 });
  if (custom && side === "front" && spec.customShape?.artwork) {
    const box = spec.customShape.viewBox ?? { w: geo.W, h: geo.H };
    const markup = artForPaper(spec.customShape.artwork, { x: w / box.w, y: h / box.h }, [...texts.map((t) => t.box), ...images.map((i) => i.box)]);
    if (markup) model.art = { markup, box };
  }
  return model;

  function frontFace(): boolean {
    const { title, company, contacts, tagline } = ask;
    const role = [title, company].filter(Boolean).join(" · ");
    const withLogo = ask.logo && !logoOnPanel;
    let portrait: { url: string; d: number } | null = null;
    let text = columnAt(pad);
    if (layout === "badge" && !panelled && c.avatarUrl) portrait = { url: c.avatarUrl, d: decor ? Math.min(18, column.h * 0.36) : Math.min(11, column.h * 0.24) };
    else if (decor && !withLogo && layout === "monogram" && !panelled && !hasMotif && !small && !tall) {
      const box = { x: w * 0.62, y: safe.y, w: safe.x + safe.w - w * 0.62, h: safe.h };
      mark(box, paper, 0.6);
      text = { ...text, w: Math.min(text.w, box.x - text.x - 2) };
    }
    const mm = text.w === column.w;
    const start = Math.max(MIN_NAME, Math.min(small ? 5 : layout === "stacked" ? 7.4 : 5.8, column.h * 0.3));

    // A running paragraph is hard to scan: lesser details go to the back before it comes to that.
    const plainList = contacts.some((x) => x !== c.email?.trim() && x !== c.phone?.trim());
    // Whole lines first, with the name shrinking and everything moving closer; only then broken lines.
    for (const broken of (last || ask.hard ? ["hard"] : decor ? ["no", "yes"] : ["no", "yes", "loose", ...(plainList ? [] : ["flow"])]) as Broken[]) for (const f of [1, 0.85, 0.7, 0.55, 0.4, 0.2, 0]) {
      const size = MIN_TYPE + (7.5 * PT - MIN_TYPE) * Math.min(1, f * 1.4), nameSize = MIN_NAME + (start - MIN_NAME) * f, air = 0.55 + 0.45 * f;
      lead = f > 0.3 ? 1.3 : 1.2;
      const col = mm && f === 0 ? columnAt(Math.min(pad, 3)) : text;
      const maxName = broken === "no" || decor ? 2 : broken === "hard" ? Infinity : 3, maxRole = broken === "no" ? (col.w < 48 ? 3 : 2) : broken === "hard" ? Infinity : 5, maxLine = broken === "no" ? 1 : broken === "yes" ? 2 : broken === "loose" ? 4 : Infinity;
      for (const beside of small && !tall && !middle ? [0.54, 0.46, 0.38, 0] : [0]) for (const corner of withLogo && !middle && !decor ? [true, false] : [false]) {
        // The logo stands above the name, or beside it in the corner when height is scarce.
        const lw = withLogo ? (corner ? Math.min(20, col.w * 0.27) : Math.min(col.w * 0.7, 32)) : 0;
        const lh = withLogo ? (corner ? Math.min(9, col.h * 0.4) : Math.min(small ? 6 : 8.5, col.h * 0.24)) : 0;
        const above = portrait ? portrait.d + 2 : withLogo && !corner ? lh + (small ? 2 : 3) * air : 0;
        const leftW = beside ? col.w * beside : col.w, rightW = beside ? col.w * (0.96 - beside) : col.w;
        const headW = corner && !beside ? leftW - lw - 3 : leftW;
        if (corner && beside) continue;
        const head: Block[] = [];
        if (c.name.trim()) {
          const lines = nameLines(nameSize, headW, broken);
          if (!lines || lines.length > maxName) continue;
          head.push({ role: "name", lines, style: nameStyle(nameSize), leading: 1.1, gap: 0 });
        }
        if (role) {
          // Capitals are a third wider: they go when room is short.
          const upper = type.uppercaseLabels && f > 0.3, spaced = upper ? { tracking: 0.08 * f } : {};
          const lines = fold(upper ? role.toUpperCase() : role, { font: type.body, size, ...spaced }, headW, broken);
          if (!lines || lines.length > maxRole) continue;
          head.push({ role: "title", lines, style: body(size, soft, spaced), leading: 1.3, gap: size * 0.45 * air });
        }
        if (tagline) {
          const lines = fold(tagline, { font: type.body, size }, headW, broken);
          if (!lines || lines.length > (broken === "hard" ? 9 : 3)) continue;
          head.push({ role: "tagline", lines, style: body(size, soft), leading: 1.3, gap: size * 0.7 * air });
        }
        const foot = feet(contacts, rightW, size, broken, maxLine, !middle && !beside && f < 0.8);
        if (!foot) continue;
        const has = contacts.length > 0;
        const hh = Math.max(heightOf(head), corner ? lh : 0), rule = middle && has && f > 0.3 ? 5 : 0;
        const between = has && !beside ? (middle ? rule || 1.6 : 2.6 * air) : 0;
        const need = beside ? Math.max(hh + above, foot.h) : above + hh + between + foot.h;
        if (need > col.h && !(last && f === 0)) continue;

        const x = middle ? col.x + col.w / 2 : col.x, anchor = middle ? "middle" as const : "start" as const;
        const bottom = col.y + col.h;
        const top = middle || layout === "split" ? col.y + Math.max(0, col.h - need) / 2 : col.y;
        if (portrait) images.push({ href: portrait.url, kind: "portrait", box: { x: x - (middle ? portrait.d / 2 : 0), y: top, w: portrait.d, h: portrait.d }, fit: "cover", align: "center", round: true });
        if (withLogo) logoInText({ x: corner ? col.x + col.w - lw : middle ? x - lw / 2 : x, y: top, w: lw, h: lh }, corner ? "right" : middle ? "center" : "left");
        if (middle || (layout === "split" && !beside)) {
          const end = Math.max(place(head, x, top + above, anchor), top + above + hh);
          if (rule) shapes.push({ d: rectPath({ x: x - 4.5, y: end + rule / 2 - 0.15, w: 9, h: 0.3 }), fill: contrast(p.accent, paper) > 1.5 ? p.accent : ink });
          placeFeet(foot, x, end + between, anchor);
        } else if (beside) {
          place(head, x, layout === "corner" ? col.y + above : bottom - hh, anchor);
          placeFeet(foot, col.x + col.w, bottom - foot.h, "end");
        } else {
          // Name low on the card in layouts built that way, high in the others.
          const low = !corner && (layout === "stacked" || layout === "monogram");
          place(head, x, low ? Math.max(col.y + above, bottom - foot.h - between - hh) : col.y + above, anchor);
          const right = layout === "corner" && foot.cols.length === 1;
          placeFeet(foot, right ? col.x + col.w : x, bottom - foot.h, right ? "end" : anchor);
        }
        return true;
      }
    }
    return false;
  }

  function backFace(): boolean {
    const extras = ask.extras.filter((x) => x !== LOGO);
    const col = ask.extras.length ? columnAt(Math.min(pad, decor ? 4 : 3)) : column;
    if (!decor) lead = 1.2;
    // The front had no room for the logo and nothing here shows it yet.
    const lh = ask.extras.includes(LOGO) && !logoOnPanel && style !== "logo" ? Math.min(7, col.h * 0.24) : 0;
    const area: Rect = lh ? { ...col, y: col.y + lh + 2, h: col.h - lh - 2 } : col;
    const cx = area.x + area.w / 2;
    let logoPlaced = false;
    if (!(style === "qr" ? codeFace() : otherFace())) return false;
    if (lh && !logoPlaced) logoInText({ x: middle || round || tall ? cx - 14 : col.x, y: col.y, w: 28, h: lh }, middle || round || tall ? "center" : "left");
    return true;

    function codeFace(): boolean {
      // The code image has a margin of one module; scanners want four. The rest is a white box around it.
      const least = (Math.min(w, h) < 30 || custom ? 12.2 : 17.2) / 0.85;
      const site = contactLines({ name: "", socials: [], website: c.website })[0] ?? c.company;
      const sided = extras.length ? (tall || round || area.w < least + 24 ? [false, true] : [true, false]) : [small && !tall];
      // Name and address are courtesies here, they are on the front as well: they give way to what is not.
      const courtesy = [c.name.trim(), site].filter((v): v is string => !!v);
      for (const said of extras.length ? [2, 1, 0] : [2]) for (const broken of ["no", "yes", "loose", "flow", "hard"] as const) for (const beside of sided) for (const k of [1, 0.75, 0.5, 0.25, 0]) {
        const most = Math.max(least, Math.min(32, area.w * (beside ? 0.46 : 1), area.h - (beside ? 0 : 10)));
        const q = last && k === 0 ? Math.min(least, area.w, area.h) : least + (most - least) * k, size = MIN_TYPE + (7.5 * PT - MIN_TYPE) * k;
        if (q > area.h || q > area.w) continue;
        // Beside the code words have the whole height: a logo only stands above the code.
        const width = beside ? area.w - q - 3 : area.w, room = beside ? col.h : area.h - q - 1.6;
        const blocks: Block[] = [];
        if (said > 0 && courtesy[0] && c.name.trim()) {
          const s = Math.max(MIN_TYPE, extras.length ? 3 : Math.min(beside ? 4.2 : 4, (width / textWidth(c.name, { font: type.display, size: 1 })) * 0.99));
          const lines = nameLines(s, width, broken);
          if (!lines || lines.length > 3) { if (extras.length) continue; } else blocks.push({ role: "name", lines, style: { ...nameStyle(s), tracking: 0 }, leading: 1.15, gap: 0 });
        }
        if (said > 1 && site && !extras.includes(site)) {
          const lines = fold(site, { font: type.body, size }, width, broken);
          if (lines && lines.length <= (extras.length ? 1 : 2)) blocks.push({ role: "note", lines, style: body(size, soft), leading: 1.3, gap: size * 0.3 });
        }
        const rest = feet(extras, width, size, broken, broken === "no" ? 1 : broken === "yes" ? 3 : broken === "loose" ? 6 : Infinity, !(custom || round));
        if (!rest) continue;
        const gap = blocks.length && extras.length ? size * 0.55 : 0, tall_ = heightOf(blocks) + gap + rest.h;
        if (tall_ > room) { if (extras.length || k > 0 || broken !== "hard") continue; blocks.length = 0; }
        const used = beside ? q : q + (blocks.length || extras.length ? 1.6 + tall_ : 0);
        const x = beside ? area.x : cx - q / 2, y = area.y + (area.h - used) / 2, quiet = q * 0.075;
        model.qr = { box: { x, y, w: q, h: q }, code: { x: x + quiet, y: y + quiet, w: q - 2 * quiet, h: q - 2 * quiet } };
        const centred = !beside && rest.cols.length === 1, tx = beside ? x + q + 3 : centred ? cx : area.x;
        const at = beside ? col.y + (col.h - tall_) / 2 : y + q + 1.6;
        if (beside && lh) { logoInText({ x, y: col.y, w: q, h: lh }, "center"); logoPlaced = true; }
        const end = place(blocks, tx, at, centred ? "middle" : "start");
        placeFeet(rest, tx, end + gap, centred ? "middle" : "start");
        return true;
      }
      return false;
    }

    function otherFace(): boolean {
      // Logo and initials are on the front already: they give way to details that are not.
      const alone = !decor && extras.length > 0 && style !== "text" && !(style === "logo" && ask.extras.includes(LOGO));
      let rest: Foot | null = { cols: [], h: 0 };
      if (extras.length) {
        for (const [broken, max] of [["no", 1], ["yes", 3], ["loose", 6], ["flow", Infinity], ["hard", Infinity]] as const) {
          rest = feet(extras, area.w, MIN_TYPE, broken, max, !(custom || round));
          if (rest && rest.h + (alone ? 0 : 11) <= area.h) break;
          rest = null;
        }
        if (!rest) return false;
      }
      const main: Rect = { ...area, h: area.h - (extras.length ? rest!.h + 3 : 0) };
      const centred = rest!.cols.length < 2;
      if (main.h < 8 && alone) {
        placeFeet(rest!, centred ? cx : area.x, area.y + (area.h - rest!.h) / 2, centred ? "middle" : "start");
        return true;
      }
      if (extras.length) placeFeet(rest!, centred ? cx : area.x, main.y + main.h + 3, centred ? "middle" : "start");
      if (style === "logo") {
        const line = (value: string | undefined, big: number, box: Rect): boolean => {
          if (!value?.trim()) return false;
          const display = big > 3;
          for (let s = big; ; s = smaller(s)) {
            const lines = fold(value, { font: display ? type.display : type.body, size: s }, box.w, s === MIN_TYPE ? "hard" : "no");
            const fits = lines && lines.length <= 3 && lines.length * s * 1.25 <= box.h;
            if (!fits && s > MIN_TYPE) continue;
            if (!fits) return false;
            const b: Block = { role: display ? "name" : "company", lines, style: display ? { ...nameStyle(s), tracking: 0 } : body(s, soft), leading: 1.25, gap: 0 };
            place([b], cx, box.y + (box.h - heightOf([b])) / 2, "middle");
            return true;
          }
        };
        if (c.logoUrl && !logoOnPanel) {
          const under = main.h >= 16 ? 7 : 0, bw = Math.min(main.w * 0.72, 46), bh = Math.min((main.h - under) * 0.62, 22);
          logoInText({ x: cx - bw / 2, y: main.y + (main.h - under - bh) / 2, w: bw, h: bh }, "center");
          if (under) line(c.company, 7.5 * PT, { ...main, y: main.y + (main.h - under + bh) / 2 + 1.5, h: under });
        } else if (!line(c.company, 6, main)) line(c.name, 6, main);
        return true;
      }
      if (style === "text") {
        const words = spec.back?.text?.trim() || c.tagline || c.company || c.name;
        for (let s = 5.2; ; s = smaller(s)) {
          const lines = fold(words, { font: type.display, size: s }, main.w, s > MIN_TYPE ? "no" : "hard") ?? [];
          const room = Math.floor(main.h / (s * 1.32));
          if ((!lines.length || lines.length > room) && s > MIN_TYPE) continue;
          if (lines.length > room && !last) return false;
          if (lines.length > room) cut.push(lines.slice(room).join(" "));
          place([{ role: "note", lines: lines.slice(0, room), style: { size: s, font: "display", weight: Math.min(600, type.displayWeight), tracking: 0, color: ink }, leading: 1.32, gap: 0 }], cx, main.y + (main.h - Math.min(room, lines.length) * s * 1.32) / 2, "middle");
          return true;
        }
      }
      if (decor && !panelled && hasMotif && kind !== "photo" && !extras.length) shapes.push(...drawScene(kind, full, own.length >= 2 ? own : [p.accent, p.accent2, mix(p.accent, paper, 0.5)], paper, { w, h }));
      else mark(main, paper, 0.46);
      return true;
    }
  }
}

/** Rough share of the card covered with solid ink, 0..1. */
export function inkCoverage(m: PrintModel): number {
  let area = 0;
  for (const s of m.shapes) if (s.fill && /^M[\d. -]+h[\d.-]+v[\d.-]+h/.test(s.d)) { const [, hw, vh] = s.d.match(/h(-?[\d.]+)v(-?[\d.]+)h/)!; area += Math.abs(Number(hw) * Number(vh)) * (1 - luminance(s.fill)); }
  return Math.min(1, area / (m.w * m.h) + (1 - luminance(m.paper)) * 0.5);
}
