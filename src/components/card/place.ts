/**
 * Where every piece of text and the logo of a card's front end up, in mm from its top left corner:
 * the arrangement CardRenderer's flex boxes make from the plan in fit.ts, worked out without a
 * browser. The print version is drawn from it, and moving backgrounds calm down inside it.
 * A change to a layout in CardRenderer belongs here too.
 */
import { getTypography } from "@/lib/catalog";
import type { CardSpec, LogoMark } from "@/lib/types";
import { breakParts, lineCount, MARQUEE, MIN_ROLE_MM, planFront, textWidth, type FrontPlan, type Rect, type TextStyle } from "./fit";
import { wordmarkFace } from "./inks";
import { cardGeometry, type CardGeometry } from "./shape";

export interface Part {
  kind: "logo" | "initials" | "company" | "name" | "role" | "contact" | "tagline";
  /** What it takes up on the card. */
  box: Rect;
  align: "left" | "center" | "right";
  /** Text only: its lines, their size in mm and their height in em. */
  lines: string[];
  size: number;
  leading: number;
  /** The contact set larger than the rest. */
  lead?: boolean;
  /** Stands on the accent panel. */
  panel?: boolean;
}

export interface PlacedFront {
  plan: FrontPlan;
  geo: CardGeometry;
  parts: Part[];
  /** The accent-coloured part of split, sidebar and band layouts. */
  panel: Rect | null;
  /** The short line of the centred layout, the long one of the ledger and the headline. */
  rule: Rect | null;
  /** Ring of light around the mark ("halo" effect). */
  ring: { x: number; y: number; r: number } | null;
  /** The company's name cut by the lower edge (marquee): its middle, base line and the top of its letters. */
  word: { text: string; size: number; x: number; y: number; top: number } | null;
}

/** Where the logo's symbol stands when it is drawn large in `free`, partly beyond the card's edges. */
export function giantBox(m: LogoMark, ratio: number, free: Rect, mirror: boolean): Rect {
  // A mark in several colours is known by its parts: it loses a margin, a one-colour one a corner.
  const [across, down, grow] = m.mono ? [0.74, 0.79, 1.35] : [0.86, 0.84, 1.14];
  const inset = 4.5;
  // Some symbols have nothing where the card would cut them: those stay whole.
  const w = m.whole ? Math.min(free.w - inset, (free.h - inset * 2) * ratio) : Math.min(free.w * grow, free.h * 1.06 * ratio);
  const h = w / ratio, off = Math.max(0, m.whole ? free.w - inset - w : free.w - w * across);
  return { x: mirror ? free.x + free.w - off - w : free.x + off, y: free.y + (m.whole ? free.h - inset - h : Math.max(free.h - h * down, (free.h - h) / 2)), w, h };
}

/** A part before it has a place. */
interface Piece extends Omit<Part, "box" | "align"> { w: number; h: number; /** Space above it, when something stands there. */ gap: number; /** Stands in the middle of a round space this wide. */ slot?: number }

const BODY = 1.25;
const NAME = 1.04;

/** Lines of about the same length, the way `text-wrap: balance` breaks them. */
function balanced(text: string, st: TextStyle, width: number): string[] {
  // A line the plan shrank to fit is exactly as wide as its column.
  width *= 1.001;
  const n = lineCount(text, st, width);
  if (n <= 1 || !Number.isFinite(n)) return [text];
  let lo = width / n / 2, hi = width;
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (lineCount(text, st, mid) <= n) hi = mid; else lo = mid; }
  const lines: string[] = [];
  let cur = "";
  for (const part of breakParts(text)) {
    if (cur && textWidth((cur + part).trimEnd(), st) > hi) { lines.push(cur.trimEnd()); cur = part.trimStart(); } else cur += part;
  }
  return [...lines, cur.trimEnd()];
}

const height = (list: Piece[]) => list.reduce((a, p, i) => a + p.h + (i ? p.gap : 0), 0);

export function placeFront(spec: CardSpec, geometry?: CardGeometry): PlacedFront {
  const geo = geometry ?? cardGeometry(spec), plan = planFront(spec, geo), { area } = plan, placed = placeIn(spec, plan);
  if (!area.card) return placed;
  const { x, y } = area.card, { parts, panel, rule, ring, word } = placed;
  const moved = <T extends { x: number; y: number }>(r: T): T => ({ ...r, x: r.x + x, y: r.y + y });
  // A panel that ends with the area goes on to the edge of the card.
  const side = (at: number, len: number, from: number, end: number, full: number): [number, number] => { const a = at < 0.01 ? 0 : at + from, b = at + len > end - 0.01 ? full : at + len + from; return [a, b - a]; };
  const across = panel && side(panel.x, panel.w, x, area.wMm, geo.wMm), down = panel && side(panel.y, panel.h, y, area.hMm, geo.hMm);
  return {
    ...placed, geo,
    parts: parts.map((p) => ({ ...p, box: moved(p.box) })),
    panel: across && down && { x: across[0], y: down[0], w: across[1], h: down[1] },
    rule: rule && moved(rule), ring: ring && moved(ring), word: word && { ...moved(word), top: word.top + y },
  };
}

function placeIn(spec: CardSpec, plan: FrontPlan): PlacedFront {
  const geo = plan.area;
  const { layout, s, padX, padY, landscape, tier } = plan;
  const { wMm: W, hMm: H } = geo;
  const c = spec.content;
  const typo = getTypography(spec.typography);
  const em = 2.35 * s;
  const parts: Part[] = [];
  let panel: Rect | null = null, rule: Rect | null = null, ring: PlacedFront["ring"] = null, word: PlacedFront["word"] = null;
  const halo = spec.background.effect === "halo";
  const inner = W - padX * 2;

  /* pieces */
  const nameStyle: TextStyle = { font: typo.display, size: plan.name, tracking: typo.displayTracking };
  const name = (width: number, leading = NAME): Piece[] => {
    if (!c.name.trim()) return [];
    const lines = plan.nameLines ?? balanced(c.name, nameStyle, width);
    return [{ kind: "name", lines, size: plan.name, leading, w: Math.min(width, Math.max(...lines.map((l) => textWidth(l, nameStyle)))), h: lines.length * plan.name * leading, gap: 0 }];
  };
  const body = (kind: Part["kind"], text: string, size: number, width: number, gap: number, extra: Partial<TextStyle> = {}): Piece => {
    const st: TextStyle = { font: typo.body, size, ...extra };
    const lines = balanced(text, st, width);
    return { kind, lines, size, leading: BODY, w: Math.min(width, Math.max(...lines.map((l) => textWidth(l, st)))), h: lines.length * size * BODY, gap };
  };
  const role = (width: number, gap = 1.18 * s): Piece[] => plan.role.map((r, i) => body("role", r, plan.roleSize, width, i ? 0 : gap, { upper: typo.uppercaseLabels, tracking: typo.uppercaseLabels ? 0.14 : 0.02 }));
  const tagline = (width: number): Piece[] => (plan.showTagline ? [body("tagline", c.tagline!, plan.contactSize, width, plan.contactSize * 0.7)] : []);
  const contacts = (width: number, gap: number): Piece[] => plan.contacts.map((l, i) => {
    const lead = plan.lead?.text === l;
    return { ...body("contact", l, lead ? plan.lead!.size : plan.contactSize, width, i ? plan.contactSize * 0.32 : gap), ...(lead ? { lead } : {}) };
  });
  /** Width of a contact column beside something else. One with a broken line in it takes all it may have, which tells in the narrow rows of custom shapes. */
  const columnOf = (list: Piece[]) => (geo.card && list.some((p) => p.lines.length > 1) ? plan.contactWidth + 0.5 : Math.max(0, ...list.map((p) => p.w)));
  const header = (width: number, gap = 0): Piece[] => {
    if (halo && (c.logoUrl || plan.initials)) return [{ kind: c.logoUrl ? "logo" : "initials", lines: c.logoUrl ? [] : [plan.initials], size: Math.max(MIN_ROLE_MM, 4.6 * s * 0.78), leading: 1.3, w: 9.2 * s, h: 9.2 * s, gap, slot: 9.2 * s }];
    if (plan.logo && plan.hero !== "logo") return [{ kind: "logo", lines: [], size: 0, leading: 1, w: plan.logo.w, h: plan.logo.h, gap }];
    if (!plan.wordmark) return [];
    const face = wordmarkFace(spec.typography, !!c.logoMark), size = plan.headerSize * (face === "serif" ? 1.12 : 1);
    const ornament = size * ({ serif: 0, plain: 0, bar: 0.84, square: 1.3, ring: 1.27 }[face]);
    // Its bold letters run wide: in a narrow row that decides whether they take a second line.
    const p = body("company", plan.wordmark, size, width - ornament, gap, face === "serif" ? { font: typo.display, tracking: 0.01 } : geo.card ? { tracking: 0.05 } : {});
    return [{ ...p, w: p.w + ornament }];
  };

  /* placing */
  const put = (p: Piece, x: number, y: number, align: Part["align"], on = false) => {
    let box = { x: x - (align === "center" ? p.w / 2 : align === "right" ? p.w : 0), y, w: p.w, h: p.h };
    if (p.slot) {
      ring = { x: box.x + p.w / 2, y: y + p.h / 2, r: p.slot / 2 };
      const w = p.kind === "logo" ? p.slot * 0.65 : textWidth(p.lines[0], { font: typo.display, size: p.size, tracking: -0.03 }), h = p.kind === "logo" ? w : p.size * p.leading;
      box = { x: ring.x - w / 2, y: ring.y - h / 2, w, h };
      align = "center";
    }
    parts.push({ kind: p.kind, box, align, lines: p.lines, size: p.size, leading: p.leading, ...(p.lead ? { lead: true } : {}), ...(on ? { panel: true } : {}) });
  };
  /** One under the other from `y`; returns where the next one would start. */
  const stack = (list: Piece[], x: number, y: number, align: Part["align"] = "left") => {
    list.forEach((p, i) => { if (i) y += p.gap; put(p, x, y, align); y += p.h; });
    return y;
  };
  /** Contacts side by side in centred or left-aligned rows; returns their height. */
  const rows = (width: number): { h: number; draw: (x: number, y: number, align: "left" | "center", on?: boolean) => void } => {
    const list = contacts(width, 0), out: Piece[][] = [], cg = plan.contactSize * 1.1, rg = plan.contactSize * 0.25;
    let at = 0;
    for (const p of list) {
      const last = out[out.length - 1];
      if (!last || p.lead || last[0].lead || at + cg + p.w > width) { out.push([p]); at = p.w; } else { last.push(p); at += cg + p.w; }
    }
    const h = out.reduce((a, r, i) => a + Math.max(...r.map((p) => p.h)) + (i ? rg : 0), 0);
    return { h, draw: (x, y, align, on) => {
      for (const r of out) {
        let cx = align === "center" ? x - (r.reduce((a, p) => a + p.w, 0) + cg * (r.length - 1)) / 2 : x;
        for (const p of r) { put(p, cx, y, "left", on); cx += p.w + cg; }
        y += Math.max(...r.map((p) => p.h)) + rg;
      }
    } };
  };
  /** The large mark of a layout, centred on a point. */
  const hero = (x: number, y: number, on: boolean) => {
    if (plan.hero === "logo" && plan.logo) put({ kind: "logo", lines: [], size: 0, leading: 1, ...plan.logo, gap: 0 }, x, y - plan.logo.h / 2, "center", on);
    else if (plan.hero === "initials") {
      const w = textWidth(plan.initials, { font: typo.display, size: plan.heroSize, tracking: -0.03 }), h = plan.heroSize * 1.3;
      put({ kind: "initials", lines: [plan.initials], size: plan.heroSize, leading: 1.3, w, h, gap: 0 }, x, y - h / 2, "center", on);
    }
  };

  const has = plan.contacts.length > 0, bottom = H - padY;
  switch (layout) {
    case "centered": {
      const top = tier === "tiny" ? [] : header(inner), line = tier !== "tiny" && (has || plan.role.length > 0);
      const main = [...name(inner), ...role(inner), ...tagline(inner)], foot = rows(inner);
      const above = height(top) + (top.length ? 1.1 * em : 0), under = line ? em + 0.22 + (has ? 0.9 * em : 0) : has ? 0.6 * em : 0;
      let y = (H - above - height(main) - under - foot.h) / 2;
      stack(top, W / 2, y, "center");
      y = stack(main, W / 2, y + above, "center");
      if (line) rule = { x: W / 2 - 4.5 * s, y: y + em, w: 9 * s, h: 0.22 };
      foot.draw(W / 2, y + under, "center");
      break;
    }
    case "split": {
      panel = landscape ? { x: 0, y: 0, w: plan.panel, h: H } : { x: 0, y: 0, w: W, h: plan.panel };
      hero(landscape ? panel.w / 2 + geo.padX * 0.35 : W / 2, panel.h / 2, true);
      const x = landscape ? plan.panel + 5.5 * s : padX, list = [...name(plan.column), ...role(plan.column), ...contacts(plan.column, 2.8 * s)];
      stack(list, x, ((landscape ? 0 : plan.panel) + H - height(list)) / 2);
      break;
    }
    case "corner": {
      stack([...name(inner), ...role(inner)], padX, padY);
      const list = contacts(inner, 0);
      stack(list, W - padX, bottom - height(list), "right");
      break;
    }
    case "stacked": {
      const list = contacts(plan.contactWidth, 0), beside = geo.portrait ? 0 : columnOf(list) + 3 * s;
      const top = tier === "tiny" ? [] : header(inner - beside), right = top.length > 0 && !geo.portrait;
      const y = stack(top, padX, padY);
      stack(list, right ? W - padX : padX, right || !top.length ? padY : y + 3 * s, right ? "right" : "left");
      const main = [...role(inner, 0), ...name(inner, 1).map((p) => ({ ...p, gap: 1.9 * s })), ...tagline(inner)];
      stack(main, padX, bottom - height(main));
      break;
    }
    case "monogram": {
      if (landscape) {
        const w = plan.hero === "logo" && plan.logo ? plan.logo.w : textWidth(plan.initials, { font: typo.display, size: plan.heroSize, tracking: -0.03 });
        hero(W - Math.max(5.2, geo.padX + 4) - w / 2, H / 2, false);
      } else hero(W / 2, padY + (plan.hero === "logo" && plan.logo ? plan.logo.h / 2 : plan.heroSize * 0.4), false);
      const top = landscape && tier !== "tiny" ? header(plan.column) : [], main = [...name(plan.column), ...role(plan.column), ...contacts(plan.column, 2.35 * s)];
      stack(top, padX, padY);
      // A halo card counts as having a header even where there is no room for one.
      stack(main, padX, !landscape || top.length ? bottom - height(main) : halo ? padY : (H - height(main)) / 2);
      break;
    }
    case "sidebar": {
      panel = { x: 0, y: 0, w: plan.panel, h: H };
      hero(plan.panel / 2 + (geo.shape === "pill" && !geo.portrait ? geo.padX * 0.25 : 0), plan.markMid ? H / 2 : padY * 0.8 + (halo ? 4.3 : 3.25) * s, true);
      if (halo) { const { box } = parts[0] ?? {}; if (box) ring = { x: box.x + box.w / 2, y: box.y + box.h / 2, r: 4.3 * s }; }
      const x = plan.panel + 5 * s, w = plan.column, main = [...name(w), ...role(w), ...tagline(w)], list = contacts(w, 0);
      stack(main, x, has ? padY : (H - height(main)) / 2);
      stack(list, x, bottom - height(list));
      break;
    }
    case "badge": {
      const side = tier !== "regular" && landscape, d = plan.badge, gap = (side ? 4 : 2.6) * s;
      const w0 = side ? inner - d - gap : inner, main = [...name(w0), ...role(w0), ...contacts(w0, 1.9 * s)];
      const w = Math.max(0, ...main.map((p) => p.w)), h = height(main);
      const x = side ? (W - d - gap - w) / 2 + d / 2 : W / 2, y = side ? H / 2 : (H - d - gap - h) / 2 + d / 2;
      hero(x, y, false);
      ring = { x, y, r: d / 2 };
      if (side) stack(main, x + d / 2 + gap, (H - h) / 2);
      else stack(main, W / 2, y + d / 2 + gap, "center");
      break;
    }
    case "band": {
      panel = { x: 0, y: H - plan.panel, w: W, h: plan.panel };
      stack(header(plan.column), padX, padY);
      const main = [...name(plan.column), ...role(plan.column), ...tagline(plan.column)], foot = rows(inner);
      stack(main, padX, H - plan.panel - 3 * s - height(main));
      foot.draw(geo.shape === "pill" ? W / 2 : padX, H - plan.panel + (plan.panel - geo.padY * 0.6 - foot.h) / 2, geo.shape === "pill" ? "center" : "left", true);
      break;
    }
    case "frame": {
      const top = header(inner), main = [...name(inner), ...role(inner), ...tagline(inner)], foot = rows(inner), hh = height(top), hm = height(main);
      if (geo.shape === "circle") {
        // Without a header its empty place still takes a gap.
        const above = hh || has ? hh + 3 * s : 0, y = (H - above - hm - (has ? foot.h + 3 * s : 0)) / 2;
        stack(top, W / 2, y, "center");
        const end = stack(main, W / 2, y + above, "center");
        foot.draw(W / 2, end + 3 * s, "center");
      } else {
        stack(top, W / 2, padY, "center");
        stack(main, W / 2, has ? padY + hh + (H - padY * 2 - hh - hm - foot.h) / 2 : hh ? bottom - hm : (H - hm) / 2, "center");
        foot.draw(W / 2, bottom - foot.h, "center");
      }
      break;
    }
    case "ledger": {
      const top = header(inner), main = name(inner, 1);
      const left = role(landscape && has ? inner - plan.contactWidth - 4 * s : inner, 0), right = contacts(plan.contactWidth, 0);
      const under = landscape ? Math.max(height(left), height(right)) : height(left) + (left.length && right.length ? 2 * s : 0) + height(right);
      const h = height(main) + 4 * s + 0.4 + under;
      let y = stack(main, padX, top.length ? bottom - h : (H - h) / 2);
      stack(top, padX, padY);
      rule = { x: padX, y: y + 2 * s, w: inner, h: 0.4 };
      y += 4 * s + 0.4;
      const end = stack(left, padX, y);
      if (landscape) stack(right, W - padX - plan.contactWidth, y);
      else stack(right, padX, end + (left.length ? 2 * s : 0));
      break;
    }
    case "headline": {
      const right = contacts(plan.contactWidth, 0), column = landscape ? Math.min(inner * 0.42, geo.card ? inner - columnOf(right) - 3 * s : inner) : inner;
      const top = header(geo.card ? column : inner), main = name(inner, 0.98), left = [...top, ...role(column, top.length ? 1.18 * s : 0)];
      if (!left.length && !right.length) { stack(main, padX, (H - height(main)) / 2); break; }
      stack(main, padX, padY);
      if (landscape) {
        if (right.length && !plan.logo) rule = { x: padX, y: bottom - Math.max(height(left), height(right)) - 2 * s - 0.35, w: inner, h: 0.35 };
        stack(left, padX, bottom - height(left)); stack(right, W - padX, bottom - height(right), "right");
      }
      else { const y = bottom - height(left) - height(right) - (left.length && right.length ? 2.4 * s : 0); stack(left, padX, y); stack(right, padX, bottom - height(right)); }
      break;
    }
    case "figure": {
      const x = landscape && spec.motifSide === "left" ? W - padX - plan.column : padX, from = landscape ? padY : H * 0.46;
      const top = header(plan.column), list = contacts(plan.column, top.length ? 3 * s : 0), main = [...name(plan.column, 1), ...role(plan.column), ...(top.length ? list : [])];
      stack(top, x, from);
      if (top.length) stack(main, x, bottom - height(main));
      else { stack(main, x, has ? from : (from + bottom - height(main)) / 2); stack(list, x, bottom - height(list)); }
      break;
    }
    case "marquee": {
      const top = H - (plan.word?.size ?? 0) * MARQUEE.shown, list = contacts(inner, 0);
      stack([...name(inner, 1), ...role(inner)], padX, padY);
      stack(list, padX, top - 3.4 - height(list));
      if (plan.word) word = { ...plan.word, x: W / 2, y: H + plan.word.size * MARQUEE.cut, top };
      break;
    }
    default: {
      const beside = tier !== "regular" && landscape, w = beside ? plan.column : inner;
      const top = beside && tier === "tiny" ? [] : header(w), list = contacts(beside ? plan.contactWidth : inner, 0), main = [...name(w), ...role(w), ...(landscape ? [] : tagline(w))];
      stack(top, padX, padY);
      // Without a header the name of a compact card moves up into its place.
      const end = stack(main, padX, beside ? (tier === "tiny" || top.length ? bottom - height(main) : padY) : padY + (top.length ? height(top) + 4.2 * s : 0));
      stack(list, beside ? W - padX : padX, beside ? bottom - height(list) : Math.max(end, bottom - height(list)), beside ? "right" : "left");
      if (!beside && landscape) { const t = tagline(inner * 0.44); stack(t, W - padX, bottom - height(t), "right"); }
    }
  }
  return { plan, geo, parts, panel, rule, ring, word };
}
