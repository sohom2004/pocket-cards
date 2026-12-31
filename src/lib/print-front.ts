/**
 * The print front of a card with measured text: every word stands where the screen shows it
 * (place.ts), on plain paper. What the screen paints becomes flat ink clear of the words:
 *   - accent panels stay; the band under the contact lines becomes a bar above them;
 *   - the trade's drawing, the large symbol or the idea of the background keeps its place;
 *   - a dark or strongly coloured card puts its colour behind that drawing, into the frame's
 *     border, or into a strip along the edge.
 * Null when the words do not keep the print rules that way: print-spec.ts then arranges them anew.
 */
import { contactLines, emblemRatio, logoMark, textWidth, type Rect } from "@/components/card/fit";
import { discInk, giantInk, graphicInks, onAccentInk, panelInks, secondInk, wordInk, wordmarkFace } from "@/components/card/inks";
import { ENDS_BEFORE, type Ink } from "@/components/card/motifs";
import { giantBox, placeFront, type Part } from "@/components/card/place";
import { getTypography } from "./catalog";
import { contrast, isNeutral, luminance, mix, normalizeHex, readableOn } from "./client/color";
import type { LogoInk } from "./logo-ink";
import { disc, inkFor, logoOn, MIN_LINE, panelInk, r2, rectPath, visible, type PrintImage, type PrintModel, type PrintShape, type PrintText } from "./print-model";
import { drawScene, movingScene, sceneOf } from "./print-scene";
import { flatten } from "./print-shape";
import type { CardPalette, CardSpec } from "./types";

/** Printed past the cut line, so that no white edge shows. */
const OVER = 3.5;

export interface MirroredFront {
  model: PrintModel;
  /** Supplied details the screen front has no room for, the most important first. */
  hidden: string[];
}

/** What the server measured of a logo stands in until the browser has looked at its colours. */
export function inkOf(spec: CardSpec, logo: LogoInk | null): LogoInk | null {
  const m = logoMark(spec.content);
  if (!m || (logo && !m.flat)) return logo;
  const [x, y, w, h] = m.box;
  // On this card the logo is one flat shape, whatever colours the picture has.
  if (m.flat) return { mono: m.flat, opaque: false, colors: [{ hex: m.flat, share: 1 }], box: { x, y, w, h }, ratio: (m.ratio * h) / w };
  return { ...(m.mono ? { mono: m.mono } : {}), opaque: !!m.boxed, colors: m.mono ? [{ hex: m.mono, share: 1 }] : [], box: { x, y, w, h }, ratio: (m.ratio * h) / w };
}

export function mirrorFront(spec: CardSpec, logo: LogoInk | null): MirroredFront | null {
  const placed = placeFront(spec);
  const { plan, geo, parts } = placed;
  const { wMm: w, hMm: h } = geo;
  const { layout, s, free } = plan;
  if (spec.customShape || !plan.fits) return null;
  const c = spec.content, type = getTypography(spec.typography), mark = logoMark(c);
  const p: CardPalette = { ...spec.palette };
  for (const k of ["background", "ink", "accent"] as const) p[k] = normalizeHex(p[k]);
  const light = luminance(p.background) >= 0.6;
  const paper = light ? p.background : "#ffffff";
  const ink = inkFor(contrast(p.ink, paper) >= 7 ? p.ink : p.background, paper, 7), soft = inkFor(mix(ink, paper, 0.22), paper, 7);
  /** Lines and small marks: the accent if it can be seen on paper. */
  const tint = contrast(p.accent, paper) >= 1.6 ? p.accent : contrast(p.background, paper) >= 1.6 ? p.background : ink;
  const badge = contrast(p.accent, paper) >= 1.6 ? discInk(p) : tint;
  /** A two-line name may end in the accent, as on screen, as deep as small print needs it. */
  const second = secondInk(spec) && layout === "headline" ? inkFor(p.accent, paper, 7) : ink;
  const straight = geo.shape === "rect";
  const shapes: PrintShape[] = [], images: PrintImage[] = [], texts: PrintText[] = [];
  const model: PrintModel = { w, h, outline: geo.path, straight, paper, shapes, images, texts, cut: [] };
  /** Areas with ink that words on paper must stay out of. */
  const inked: Rect[] = [];
  const fill = (r: Rect, color: string) => { shapes.push({ d: rectPath(r), fill: color }); inked.push(r); };

  /* What the logo stands on, and its colour. */
  const logoParts = parts.filter((x) => x.kind === "logo");
  const putLogo = (box: Rect, paint: string | undefined, symbol = plan.emblem): PrintImage => {
    const image: PrintImage = { href: c.logoUrl!, kind: "logo", box, fit: "contain", align: "center", ...(paint ? { paint } : {}) };
    const part = (symbol && mark?.emblem) || mark?.box;
    if (part) image.whole = { x: box.x - (part[0] / part[2]) * box.w, y: box.y - (part[1] / part[3]) * box.h, w: box.w / part[2], h: box.h / part[3] };
    images.push(image);
    return image;
  };

  /* The large ink: panel, drawing, symbol, scene. */
  const scene = sceneOf(spec);
  const seen = ((spec.background.motion && !spec.background.motion.off ? spec.background.motion.colors : undefined) ?? spec.background.colors ?? []).filter((x) => /^#[0-9a-f]{6}$/i.test(x));
  const moving = !!spec.background.motion && !spec.background.motion.off;
  const bled = (r: Rect): Rect => {
    const x = r.x <= 0.01 ? -OVER : r.x, y = r.y <= 0.01 ? -OVER : r.y;
    return { x, y, w: (r.x + r.w >= w - 0.01 ? w + OVER : r.x + r.w) - x, h: (r.y + r.h >= h - 0.01 ? h + OVER : r.y + r.h) - y };
  };
  const draw = (area: Rect, colors: Ink, l: boolean) => {
    const id = spec.motif!;
    if (id === "logo") return;
    // What runs off the card runs on into the bleed; what ends before the edge stays where it is on screen.
    const far = bled(area), ends = ENDS_BEFORE[id] ?? "";
    const box = { ...(ends.includes("x") ? { x: area.x, w: area.w } : { x: far.x, w: far.w }), ...(ends.includes("y") ? { y: area.y, h: area.h } : ends === "t" ? { y: area.y, h: far.y + far.h - area.y } : { y: far.y, h: far.h }) };
    model.drawing = { id, box, clip: area, l, t: area.y <= 0.01, mirror: layout === "figure" && plan.landscape && spec.motifSide === "left", ...colors };
    inked.push(area);
  };

  let panel = placed.panel;
  let panelColor = p.accent;
  if (panel && layout !== "band") {
    panelColor = panelInk(p.accent, p.background, paper, logo, !!c.logoUrl);
    const on = c.logoUrl ? logoOn(logo, [panelColor, p.background, "#ffffff", "#0b0b0d"], [p.ink, p.background], onAccentInk({ ...p, accent: panelColor })) : { ground: panelColor, paint: undefined };
    panelColor = on.ground;
    fill(panel, panelColor);
    if (contrast(panelColor, paper) < 1.25) shapes.push({ d: rectPath(panel.w < w ? { x: panel.w - 0.4, y: 0, w: 0.4, h } : { x: 0, y: panel.h - 0.4, w, h: 0.4 }), fill: tint });
    if (plan.hero === "motif" && free) { draw(free, panelColor === p.accent ? panelInks(p) : graphicInks(p), true); }
    for (const x of logoParts) putLogo(x.box, on.paint);
  } else {
    if (panel) {
      const top = Math.min(...parts.filter((x) => x.panel).map((x) => x.box.y), h - 1);
      panel = { ...panel, h: Math.max(1, Math.min(2.4, (top - panel.y) * 0.6)) };
      if (contrast(panelColor, paper) < 1.6) panelColor = tint;
      fill(panel, panelColor);
    }
    const drawn = !!free && (!!spec.motif || scene !== "none");
    // Movement or a photo is what the card is about: without a clear area for it, the words have to make room.
    if ((moving || scene === "photo") && !drawn) return null;
    if (free && drawn) {
      const area = free, on = light ? paper : p.background;
      if (!light && scene !== "photo") fill(area, on);
      if (spec.motif === "logo") {
        const ratio = mark && emblemRatio(mark);
        if (mark && ratio) {
          const at = giantBox(mark, ratio, area, layout === "figure" && plan.landscape && spec.motifSide === "left");
          const image = putLogo(at, mark.mono || mark.flat ? giantInk({ ...p, background: on }) : undefined, true);
          const lim = bled(area), x = Math.max(at.x, lim.x), y = Math.max(at.y, lim.y);
          image.box = { x, y, w: Math.min(at.x + at.w, lim.x + lim.w) - x, h: Math.min(at.y + at.h, lim.y + lim.h) - y };
          if (mark.mono && mark.pixels && mark.pixels < 300) image.pixels = mark.pixels;
          else if (mark.shadow) image.shadow = true;
          inked.push(area);
        }
      } else if (spec.motif) draw(area, graphicInks(p), layout === "figure" && !plan.landscape);
      else {
        const lines = scene === "photo" ? movingScene(spec) : scene;
        if (scene === "photo") images.push({ href: spec.background.imageUrl!, kind: "photo", box: area, fit: "cover", align: "center", wash: { color: p.background, opacity: r2(0.72 - 0.4 * spec.background.intensity) } });
        // Colour areas keep the site's order; lines need the colours that show, the clearest first.
        const flat = lines === "bands" || lines === "folds", list = flat ? seen : [...seen].sort((a, b) => contrast(b, on) - contrast(a, on));
        if (lines) shapes.push(...drawScene(lines, area, list.length > 2 ? (flat ? list : [list[0], list[Math.floor(list.length * 0.3)], list[Math.floor(list.length * 0.5)]]) : [list[0] ?? p.accent, mix(list[0] ?? p.accent, on, 0.35), p.accent2 ?? p.accent], on, { w, h }));
        inked.push(area);
      }
    } else if (placed.word) {
      const { text, size, x, y, top } = placed.word;
      // The letters keep the colour they stand on: on a dark card that is a panel along the lower edge.
      if (!light) shapes.push({ d: rectPath({ x: 0, y: top - 1.7, w, h: h - top + 1.7 }), fill: p.background });
      texts.push({ role: "word", text, x, y: r2(y), anchor: "middle", size, font: "display", weight: type.displayWeight, tracking: -0.03, color: inkFor(wordInk(p), light ? paper : p.background, 3), on: light ? paper : p.background, box: { x: 0, y: top, w, h: h - top } });
      inked.push({ x: 0, y: top - (light ? 0 : 1.7), w, h: h - top + 1.7 });
    } else if (!light) edge();
    for (const x of logoParts) logoOnPaper(x);
  }

  /** The card's outline, `by` mm smaller on every side. */
  function inset(by: number, reverse = false): string {
    const points = flatten(geo.path).map(([x, y]) => `${r2(w / 2 + (x / 10 - w / 2) * (1 - (2 * by) / w))} ${r2(h / 2 + (y / 10 - h / 2) * (1 - (2 * by) / h))}`);
    return `M${(reverse ? points.reverse() : points).join("L")}Z`;
  }

  /** The colour of a card without any drawing: in the border of a frame, else in a strip along one side. */
  function edge() {
    if (layout === "frame") {
      const m = 2.9 * s;
      // The hole runs the other way round than the border, so it stays empty.
      const o = straight ? OVER : 0;
      if (straight) shapes.push({ d: `M${-o} ${-o}L${w + o} ${-o}L${w + o} ${h + o}L${-o} ${h + o}Z${inset(m, true)}`, fill: p.background });
      else shapes.push({ d: geo.path, stroke: p.background, width: 2 * m });
      return;
    }
    if (!straight) { shapes.push({ d: geo.path, stroke: p.background, width: 3.2 }); return; }
    if (layout === "monogram") {
      const hero = parts.filter((x) => x.kind === "initials" || x.kind === "logo").sort((a, b) => b.box.h - a.box.h)[0], rest = parts.filter((q) => q !== hero);
      if (hero && !plan.landscape) { const y = hero.box.y + hero.box.h + 1.5; if (rest.every((q) => q.box.y > y + 2)) { fill({ x: 0, y: 0, w, h: y }, p.background); return; } }
      else if (hero) { const x = Math.max(hero.box.x - 4.5, ...rest.map((q) => q.box.x + q.box.w + 3)); if (x < hero.box.x - 1.5) { fill({ x, y: 0, w: w - x, h }, p.background); return; } }
    }
    fill(layout === "centered" || layout === "badge" || geo.portrait ? { x: 0, y: 0, w, h: Math.min(2.6, plan.padY * 0.45) } : { x: 0, y: 0, w: Math.min(2.6, plan.padX * 0.45), h }, p.background);
  }

  /** The ground at a place: a panel drawn so far, else paper. */
  function groundAt(b: Rect): string {
    const under = shapes.filter((x) => x.fill && !x.clip && !x.stroke).filter((x) => { const q = x.d.match(/^M(-?[\d.]+) (-?[\d.]+)h([\d.]+)v([\d.]+)h/); return q && +q[1] <= b.x && +q[2] <= b.y && +q[1] + +q[3] >= b.x + b.w && +q[2] + +q[4] >= b.y + b.h; }).at(-1);
    return under?.fill ?? paper;
  }

  function logoOnPaper(x: Part) {
    const on = groundAt(x.box);
    if (logo?.mono && !logo.opaque && !light && on === paper && isNeutral(logo.mono)) { putLogo(x.box, ink); return; }
    if (logo?.mono && !logo.opaque) { putLogo(x.box, logoOn(logo, [on], [on === paper ? ink : p.ink, p.ink, p.background]).paint); return; }
    if (on === p.background || (logo && !logo.opaque && visible(logo, on) >= 0.85) || logo?.opaque) { putLogo(x.box, undefined); return; }
    // It was made for the card's own colour: a tab of it, hung from the nearest edge.
    // Below it, no more than half the way to the next words.
    const m = 3, b = x.box, below = parts.filter((q) => q !== x && q.box.y >= b.y + b.h && q.box.x < b.x + b.w + m).map((q) => (q.box.y - b.y - b.h) / 2);
    const tab: Rect = { x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + m + Math.min(m, ...below) };
    if (straight && layout !== "badge") {
      if (b.x <= plan.padX + 0.1) { tab.w += tab.x; tab.x = 0; }
      if (b.y <= plan.padY + 0.1) { tab.h += tab.y; tab.y = 0; }
    }
    shapes.push({ d: rectPath(tab), fill: p.background });
    putLogo(b, undefined);
  }

  /* Lines that belong to the layout. */
  if (placed.rule) shapes.push({ d: rectPath({ ...placed.rule, h: Math.max(MIN_LINE, placed.rule.h) }), fill: tint });
  if (layout === "frame") {
    for (const [k, width] of [[2.9 * s, 0.32], [2.9 * s + 0.8, MIN_LINE]]) shapes.push({ d: inset(k), stroke: tint, width });
  }
  if (placed.ring) {
    const { x, y, r } = placed.ring;
    if (layout === "badge" && c.avatarUrl) images.push({ href: c.avatarUrl, kind: "portrait", box: { x: x - r, y: y - r, w: 2 * r, h: 2 * r }, fit: "cover", align: "center", round: true });
    else if (layout === "badge" && plan.hero === "initials") shapes.push({ d: disc(x, y, r), fill: badge });
    shapes.push({ d: disc(x, y, r + (layout === "badge" ? 0.9 : 0)), stroke: tint, width: layout === "badge" ? 0.3 : 0.5 });
  }

  /* Words. */
  const upper = type.uppercaseLabels;
  const say = (x: Part, text: string, i: number, t: Omit<PrintText, "text" | "box" | "x" | "y" | "anchor" | "size" | "on"> & { on?: string }, left = x.box.x) => {
    const tw = textWidth(text, { font: t.font === "display" ? type.display : type.body, size: x.size, tracking: t.tracking });
    const at = x.align === "left" ? left : x.align === "right" ? x.box.x + x.box.w : left + (x.box.x + x.box.w - left) / 2;
    const y = x.box.y + x.size * (x.leading * (i + 0.5) + 0.33);
    texts.push({ on: paper, ...t, text, x: r2(at), y: r2(y), anchor: x.align === "left" ? "start" : x.align === "right" ? "end" : "middle", size: x.size, box: { x: at - (x.align === "left" ? 0 : x.align === "right" ? tw : tw / 2), y: y - x.size * 0.8, w: tw, h: x.size * 1.05 } });
  };
  // A company known only from its logo is written out as well, where the title's line has room.
  const named = parts.some((x) => x.kind === "company") || plan.role.some((r) => c.company && r.includes(c.company));
  let companySaid = named || !!placed.word || !c.company?.trim();
  for (const x of parts) {
    if (x.kind === "name") x.lines.forEach((l, i) => say(x, l, i, { role: "name", font: "display", weight: type.displayWeight, tracking: type.displayTracking, color: i ? second : ink }));
    else if (x.kind === "role") {
      let lines = x.lines;
      const tracking = upper ? 0.14 : 0.02, style = { font: type.body, size: x.size, tracking, upper };
      if (!companySaid && lines.length === 1 && plan.role.length === 1) {
        const both = `${lines[0]} · ${c.company!.trim()}`, right = Math.min(w - plan.padX, ...inked.filter((r) => r.y < x.box.y + x.box.h && x.box.y < r.y + r.h && r.x > x.box.x).map((r) => r.x - 2.4), ...parts.filter((q) => q !== x && q.box.y < x.box.y + x.box.h && x.box.y < q.box.y + q.box.h && q.box.x > x.box.x).map((q) => q.box.x - 3));
        const room = x.align === "center" ? w - 2 * plan.padX : right - x.box.x;
        if (textWidth(both, style) <= room) { lines = [both]; companySaid = true; }
      }
      lines.forEach((l, i) => say(x, upper ? l.toUpperCase() : l, i, { role: "title", font: "body", weight: 500, tracking, color: soft }));
    } else if (x.kind === "contact") x.lines.forEach((l, i) => say(x, l, i, { role: "contact", font: "body", weight: x.lead ? 600 : 500, tracking: 0, color: ink }));
    else if (x.kind === "tagline") x.lines.forEach((l, i) => say(x, l, i, { role: "tagline", font: "body", weight: 500, tracking: 0, color: soft }));
    else if (x.kind === "company") {
      const face = wordmarkFace(spec.typography, !!spec.content.logoMark), z = x.size, indent = z * { serif: 0, plain: 0, bar: 0.84, square: 1.3, ring: 1.27 }[face], my = x.box.y + x.box.h / 2;
      if (face === "bar") shapes.push({ d: rectPath({ x: x.box.x, y: x.box.y, w: z * 0.24, h: x.box.h }), fill: tint });
      if (face === "square") shapes.push({ d: rectPath({ x: x.box.x, y: my - z * 0.35, w: z * 0.7, h: z * 0.7 }), fill: tint });
      if (face === "ring") shapes.push({ d: disc(x.box.x + z * 0.36, my, z * 0.27), stroke: tint, width: Math.max(MIN_LINE, z * 0.18) });
      x.lines.forEach((l, i) => say(x, l, i, { role: "company", font: face === "serif" ? "display" : "body", weight: face === "serif" ? 600 : 700, tracking: face === "serif" ? 0.01 : 0, color: ink }, x.box.x + indent));
    } else if (x.kind === "initials" && !(layout === "badge" && c.avatarUrl)) {
      const on = layout === "badge" ? badge : groundAt({ x: x.box.x, y: x.box.y + x.box.h / 2, w: x.box.w, h: 0 });
      const color = [p.accent, p.ink].find((q) => contrast(q, on) >= 4.5) ?? inkFor(on === paper ? p.accent : readableOn(on, p.background, "#000000", "#ffffff"), on, 4.5);
      say(x, x.lines[0], 0, { role: "mark", font: "display", weight: type.displayWeight, tracking: -0.03, color, on });
    }
  }
  // The strip of a sidebar carries the web address on screen: small type goes onto paper.
  const upright = plan.vertical && !placeUpright(plan.vertical) ? [plan.vertical] : [];

  function placeUpright(text: string): boolean {
    const size = plan.contactSize, column = w - plan.padX - (plan.panel + 5 * s);
    if (textWidth(text, { font: type.body, size }) > column) return false;
    const last = parts.filter((x) => x.kind === "contact").at(-1), first = parts.find((x) => x.kind === "contact"), step = size * 1.57;
    const bottom = last ? last.box.y + last.box.h : h - plan.padY;
    const above = Math.max(0, ...parts.filter((x) => !x.panel && x.kind !== "contact").map((x) => x.box.y + x.box.h));
    if ((first?.box.y ?? bottom) - step < above + 1.5) return false;
    // The other lines move up, so the block still ends where it did.
    for (const t of texts) if (t.role === "contact") { t.y = r2(t.y - step); t.box.y -= step; }
    say({ kind: "contact", align: "left", lines: [text], size, leading: 1.25, box: { x: plan.panel + 5 * s, y: bottom - size * 1.25, w: column, h: size * 1.25 } }, text, 0, { role: "contact", font: "body", weight: 500, tracking: 0, color: ink });
    return true;
  }

  if (!clear(model, inked)) return null;
  const all = contactLines(c), front = new Set(plan.contacts);
  const hidden = [...all.filter((l) => !front.has(l) && (l !== plan.vertical || upright.length)), ...(companySaid ? [] : [c.company!.trim()]), ...(c.tagline?.trim() && !plan.showTagline ? [c.tagline.trim()] : []), ...(c.logoUrl && !images.some((i) => i.kind === "logo") ? ["logo"] : [])];
  // Whoever is handed the front alone must be able to write and call.
  if ([c.email, c.phone].some((x) => x?.trim() && hidden.includes(x.trim()))) return null;
  return { model, hidden };
}

const touch = (a: Rect, b: Rect, by = 0) => a.x < b.x + b.w + by && b.x < a.x + a.w + by && a.y < b.y + b.h + by && b.y < a.y + a.h + by;

/** Words stay on the card, off its edge, off every drawing and off each other. */
function clear(m: PrintModel, inked: Rect[]): boolean {
  const points = flatten(m.outline).map(([x, y]) => [x / 10, y / 10]);
  const inside = (px: number, py: number) => {
    let odd = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [ax, ay] = points[i], [bx, by] = points[j];
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) odd = !odd;
    }
    return odd;
  };
  /** Real distance to the outline: round corners take less room than square ones would. */
  const near = (b: Rect, e: number) => points.some(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length], dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy;
    const off = (px: number, py: number) => Math.hypot(Math.max(b.x - px, 0, px - b.x - b.w), Math.max(b.y - py, 0, py - b.y - b.h));
    if (off(ax, ay) < e) return true;
    return long > 0 && [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].some(([px, py]) => {
      const k = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / long));
      return Math.hypot(ax + dx * k - px, ay + dy * k - py) < e;
    });
  });
  return m.texts.every((t, i) => {
    if (t.role === "word") return true;
    const b = t.box, e = t.role === "mark" ? 1.2 : 2;
    if (!inside(b.x + b.w / 2, b.y + b.h / 2) || near(b, e)) return false;
    if (t.role === "mark") return true;
    if (inked.some((r) => touch(b, r)) || m.images.some((im) => touch(b, im.box))) return false;
    const core = (r: Rect): Rect => ({ ...r, y: r.y + r.h * 0.15, h: r.h * 0.7 });
    return m.texts.slice(i + 1).every((o) => !touch(core(b), core(o.box)));
  });
}
