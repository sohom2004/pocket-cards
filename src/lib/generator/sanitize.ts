/**
 * Conservative allowlist SVG sanitizer (no dependencies).
 *
 * Input: SVG *fragment* markup (no <svg> wrapper needed; a wrapper is unwrapped).
 * Output: re-serialised markup containing only allowlisted elements and
 * attributes. Everything else — including the whole subtree of any
 * non-allowlisted element — is dropped. Attribute values and text are decoded
 * then re-escaped, so entity tricks (`javascript&#58;`) cannot survive.
 *
 * Contents (line):
 *      19  Allowed elements, attributes and values
 *     206  What a drawing costs a browser
 *     383  sanitizeSvg
 *     481  looksMalicious, validatePath
 */

import { ACROSS, diagonal, DOWN, PLAIN_NUMBER, readBox, readDashes, readPath, readPoints, readTransform, SHAPE, STRETCHED, toNumber, type Box } from "./svg-numbers";

const ALLOWED_ELEMENTS = new Set([
  "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "defs", "lineargradient", "radialgradient", "stop",
  "clippath", "mask", "pattern", "use", "symbol",
]);

/** Canonical (case-correct) attribute names, keyed by lowercase. */
const ALLOWED_ATTRS = new Map<string, string>(
  [
    "id", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr",
    "width", "height", "d", "points", "pathLength", "transform", "viewBox", "preserveAspectRatio",
    "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-linecap",
    "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit",
    "stroke-opacity", "opacity", "clip-rule", "clip-path", "mask", "visibility", "display",
    "vector-effect", "shape-rendering", "paint-order", "mix-blend-mode",
    "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "spreadMethod",
    "patternUnits", "patternContentUnits", "patternTransform", "clipPathUnits",
    "maskUnits", "maskContentUnits",
    "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "word-spacing",
    "text-anchor", "dominant-baseline", "alignment-baseline", "baseline-shift",
    "dx", "dy", "rotate", "textLength", "lengthAdjust",
    "href", "xlink:href", "style",
  ].map((a): [string, string] => [a.toLowerCase(), a]),
);

/** CSS properties permitted inside a style attribute. */
const ALLOWED_STYLE_PROPS = new Set(
  [...ALLOWED_ATTRS.values()].filter(
    (a) => /-/.test(a) || ["fill", "stroke", "opacity", "mask", "visibility", "display"].includes(a),
  ),
);

const ID_RE = /^[A-Za-z][\w-]{0,63}$/;

const TOKEN_RE =
  /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>?|<\?[\s\S]*?(?:\?>|$)|<\/\s*([A-Za-z][\w:.-]*)\s*>|<([A-Za-z][\w:.-]*)((?:\s+[^\s=>/"'<]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s<>"']+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s=>/"'<]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "\t", newline: "\n" };
    const name = e.toLowerCase();
    return Object.hasOwn(named, name) ? named[name] : m;
  });
}

const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escAttr = (s: string) => escText(s).replace(/"/g, "&quot;");

/** Strip control chars & whitespace so `java\tscript:` style tricks are visible to checks. */
const squash = (s: string) => s.replace(/[\u0000- \u007f-\u009f\s]+/g, "").toLowerCase();

function safeValue(name: string, raw: string): string | null {
  const v = decodeEntities(raw);
  if (v.length > 4000) return null;
  const q = squash(v);
  if (/(javascript|vbscript|livescript|data):|expression\(|@import|behaviou?r:|-moz-binding|\\/.test(q)) return null;
  if (/[<>]/.test(v)) return null;
  // url() allowed only to local fragments.
  if (/(image|src|image-set|cross-fade|element|paint)\(/.test(q)) return null;
  if (q.replace(/url\((["']?)#[\w-]+\1\)/g, "").includes("url(")) return null; // also one that is never closed
  if (name === "href" || name === "xlink:href") return /^#[\w-]{1,64}$/.test(v.trim()) ? v.trim() : null;
  if (name === "id") return ID_RE.test(v) ? v : null;
  if (name === "style") return safeStyle(v);
  // Presentation/geometry values never need quotes, '=' or ';' (font-family may quote names).
  if (name === "font-family" ? /[=;]/.test(v) : /["'=;`]/.test(v)) return null;
  return v;
}

function safeStyle(v: string): string | null {
  const out: string[] = [];
  for (const decl of v.split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim();
    if (!ALLOWED_STYLE_PROPS.has(prop) || !val) continue;
    if (/[{}]/.test(val)) continue;
    out.push(`${prop}:${val}`);
  }
  return out.length ? out.join(";") : null;
}

/** One spelling for a reference, so that what is counted is what a browser reads. */
const plainUrls = (v: string) => v.replace(/url\(\s*(["']?)\s*(#[\w-]+)\s*\1\s*\)/gi, "url($2)");

/** Elements whose width and height say how large their contents are shown. */
const FRAME = /^(use|symbol|pattern)$/;

/** The attributes that are kept, as written and as a browser will read them. */
interface Kept {
  out: string;
  id?: string;
  /** By lowercase name, with the declarations of a style attribute one by one. */
  values: Map<string, string>;
  /** The attributes that say how long an outline is, in units of the drawing. */
  numbers: Map<string, number>;
  /** Its own dashes, none for a solid line; undefined when it has those of the elements around it. */
  dashes?: number[];
  /** How long the line of a path or polygon is at most, and of how many separate lines it is made. */
  length: number;
  lines: number;
  /** The most its transform makes anything longer. */
  zoom: number;
}

/**
 * `box` is what percentages refer to; `dashed`: the drawing has dashes somewhere, "exact" when nobody
 * knows here how fine they look: without a size of its own, or with lines that state their length.
 */
function sanitizeAttrs(name: string, raw: string, box: Box, dashed: boolean | "exact"): Kept {
  const kept: Kept = { out: "", values: new Map(), numbers: new Map(), length: 0, lines: 1, zoom: 1 };
  const seen = new Set<string>();
  let own: ReturnType<typeof readDashes> = null;
  let styled: ReturnType<typeof readDashes> = null;
  const add = (canonical: string, value: string) => { kept.out += ` ${canonical}="${escAttr(value)}"`; };
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(raw))) {
    const lname = m[1].toLowerCase();
    if (lname.startsWith("on")) continue;
    const canonical = ALLOWED_ATTRS.get(lname);
    if (!canonical || seen.has(lname)) continue;
    const value = m[2] ?? m[3] ?? m[4];
    if (value === undefined) continue;
    const checked = safeValue(lname, value);
    if (checked === null) continue;
    let safe = plainUrls(checked);
    seen.add(lname);
    if (lname === "stroke-dasharray") {
      own = readDashes(safe, box, dashed === "exact");
      continue;
    }
    // It keeps dashes at their size however much the drawing is enlarged, so nobody could tell how many there are.
    if (lname === "vector-effect" && dashed) continue;
    if (lname === "style") {
      const all = safe.split(";").map((decl) => [decl.slice(0, decl.indexOf(":")), decl.slice(decl.indexOf(":") + 1)]);
      for (const [k, v] of all) if (k === "stroke-dasharray") styled = readDashes(v.replace(/!\s*important\s*$/i, ""), box, dashed === "exact") ?? styled;
      const rest = all.filter(([k]) => k !== "stroke-dasharray" && !(k === "vector-effect" && dashed));
      for (const [k, v] of rest) kept.values.set(`style ${k}`, `${kept.values.get(`style ${k}`) ?? ""} ${v}`);
      if (rest.length) add(canonical, rest.map(([k, v]) => `${k}:${v}`).join(";"));
      continue;
    }
    if (lname === "d" || lname === "points") {
      const { end, length, lines } = lname === "d" ? readPath(safe) : readPoints(safe);
      if (!end) continue;
      if (safe.slice(end).trim()) safe = safe.slice(0, end);
      kept.length = length;
      kept.lines = lines;
    } else if (lname === "pathlength" || (SHAPE.test(name) && (ACROSS.test(lname) || DOWN.test(lname) || lname === "r")) || (FRAME.test(name) && /^(width|height)$/.test(lname))) {
      const n = toNumber(safe.trim(), ACROSS.test(lname) ? box.w : DOWN.test(lname) ? box.h : diagonal(box));
      if (n === null || (lname === "pathlength" && n <= 0)) continue;
      kept.numbers.set(lname, n);
      // A percentage of an unknown size stays one; it is counted at its largest. One in a pattern may be of what it fills.
      const share = (box.stretched || name === "pattern") && safe.trim().match(/^([\d.]+)%$/);
      if (share) safe = `${Number(share[1])}%`;
      else if (!PLAIN_NUMBER.test(safe)) safe = String(n);
    }
    if (/transform$/.test(lname)) {
      const by = readTransform(safe);
      if (by === null) continue;
      if (lname !== "gradienttransform") kept.zoom *= by;
    }
    if (lname === "viewbox" && !readBox(safe)) continue;
    // Which of the two sets its size would be anybody's guess.
    if (name === "pattern" && lname.endsWith("href")) continue;
    if (lname === "id") kept.id = safe;
    kept.values.set(lname, safe);
    add(canonical, safe);
  }
  if (name === "text") {
    // Nobody can tell how long the outlines of letters are.
    if (dashed) add("stroke-dasharray", "none");
  } else if (/^(g|use|symbol)$/.test(name) || SHAPE.test(name)) {
    const dashes = styled ?? own;
    if (dashes && dashes !== "inherit") {
      kept.dashes = dashes;
      add("stroke-dasharray", dashes.join(" ") || "none");
    }
  }
  return kept;
}

const CANONICAL_ELEMENT: Record<string, string> = {
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  clippath: "clipPath",
};

export interface SanitizeOptions {
  /** Max output length (chars). Default 60k. */
  maxLength?: number;
  /** Max number of elements kept. Default 600. */
  maxElements?: number;
  /** The box it is drawn in (its viewBox). */
  box?: Box;
}

/** Deeper nesting than any drawing program writes; renderers give up near 256. */
const MAX_DEPTH = 200;
/**
 * What a drawing may cost a browser on top of drawing each written element once, in microseconds: repeated
 * parts and dashes. The weights below were measured in Chrome on a desktop computer and are close to the
 * worst case of their kind.
 */
const MAX_EXTRA_COST = 250_000;
const EXTRA_COST_PER_ELEMENT = 20; // 0.4 s for the 20,000 elements of an upload
/** A longer line than this many times the shorter side of the drawing costs more than was measured. */
const FARTHEST = 3_000;
/** The same for letters, whose size is not read: the most they are enlarged. */
const LARGEST_LETTERS = 500;
const ELEMENT = 26;
/** A gradient, for every shape painted with it. */
const GRADIENT = 10;
/** And that much more when the shape it paints is as large as the drawing. */
const GRADIENT_ALL_OVER = 190;
/** Each use of a mask or pattern is painted on a surface of its own. */
const SURFACE = 390;
const TILES = 4000; // a pattern, when its tiles are shown large
/** A group that is faded or blended as a whole gets one too, and they add up when such groups are nested. */
const LAYER = 300;
/** One character of path data, points or text: outlines that cross themselves and turned or mixed letters cost this much. */
const CHARACTER = 3;
/** One dash or gap. A few characters can ask for a million. */
const DASH = 2;

/** An element that was written out, and what it points at. */
interface Drawn {
  own: number;
  /** Length of its outline, at most, in the units of its dashes. */
  outline: number;
  lines: number;
  /** The dashes it sets itself (none: solid), and those it gets from the elements around it. */
  dashes?: number[];
  around: number[];
  /** The length of a shape itself, and the most that this element enlarges what it shows. */
  length: number;
  zoom: number;
  /** Its contents are in parts of the shape that uses it. */
  relative: boolean;
  gradient: boolean;
  /** 1 for something that is coloured itself. */
  painted: number;
  /** What percentages inside it refer to. */
  box: Box;
  /** `shown` by a <use>, which passes its own settings on; or used as a paint, mask or clip. */
  refs: Array<{ id: string; shown: boolean; paint: boolean; stroke: boolean }>;
  inner: Drawn[];
}

function weigh(name: string, { values, numbers, dashes, length, lines, zoom }: Kept, parent: Drawn, whole: Box): Drawn {
  const node: Drawn = { own: ELEMENT, outline: 0, lines: 0, dashes, around: parent.dashes ?? parent.around, length: 0, zoom, relative: false, gradient: name.endsWith("gradient"), painted: SHAPE.test(name) || /^t(ext|span)$/.test(name) ? 1 : 0, box: parent.box, refs: [], inner: [] };
  if (node.gradient) node.own = GRADIENT;
  else if (name === "stop") node.own = 0;
  else if (name === "mask") node.own = SURFACE;
  else if (name === "pattern") node.own = TILES;
  const n = (k: string) => Math.abs(numbers.get(k) ?? 0);
  if (name === "rect") node.outline = 2 * (n("width") + n("height"));
  else if (name === "circle") node.outline = 2 * Math.PI * n("r");
  else if (name === "ellipse") node.outline = 2 * Math.PI * Math.max(n("rx"), n("ry"));
  else if (name === "line") node.outline = Math.abs((numbers.get("x1") ?? 0) - (numbers.get("x2") ?? 0)) + Math.abs((numbers.get("y1") ?? 0) - (numbers.get("y2") ?? 0));
  else if (SHAPE.test(name)) node.outline = length;
  node.length = /^t(ext|span)$/.test(name) ? (FARTHEST / LARGEST_LETTERS) * Math.min(whole.w, whole.h) : node.outline;
  // Dashes are counted along this length instead of the real one.
  if (node.outline && numbers.has("pathlength")) node.outline = n("pathlength");
  if (node.outline) node.lines = lines;
  let layered = false;
  for (const [key, v] of values) {
    const k = key.replace("style ", "");
    // Whatever the attribute and the notation, a reference has "#name" in it. A colour that happens to be a name counts too.
    for (const r of v.matchAll(/#([\w-]+)/g)) node.refs.push({ id: r[1], shown: k.endsWith("href"), paint: k === "fill" || k === "stroke", stroke: k === "stroke" });
    if (k === "d" || k === "points") node.own += v.length * CHARACTER;
    else if ((k === "opacity" && Number(v) !== 1) || (k === "mix-blend-mode" && v.trim() !== "normal")) layered = /^(g|use|symbol|text|tspan)$/.test(name);
    else if (name === "symbol" && k === "viewbox") node.box = readBox(v) ?? node.box;
  }
  if (layered) node.own += LAYER;
  const units = (k: string) => values.get(k)?.trim();
  node.relative = [units("patterncontentunits"), units("clippathunits"), units("maskcontentunits")].includes("objectBoundingBox");
  if (FRAME.test(name)) {
    // Shown in the box of whatever is around the <use>. Counted from the whole drawing it is never too small.
    const inside = name === "use" ? whole : readBox(values.get("viewbox") ?? "");
    if (name === "pattern") {
      const parts = units("patternunits") !== "userSpaceOnUse";
      const side = (k: string, all: number) => Math.abs(toNumber(values.get(k)?.trim() ?? "", parts ? 1 : all) ?? 0);
      if (inside) {
        node.relative = parts;
        node.zoom *= Math.max(side("width", whole.w) / inside.w, side("height", whole.h) / inside.h);
      }
    } else if (inside) {
      const larger = name === "symbol" ? Math.max(1, n("width") / whole.w, n("height") / whole.h) : 1;
      node.zoom *= name === "symbol" ? larger * Math.max(1, whole.w / inside.w, whole.h / inside.h) : Math.max(1, n("width") / whole.w, n("height") / whole.h);
    }
  }
  return node;
}

/**
 * What the drawing really costs. A few lines of <use> (or masks, patterns, clips) pointing at groups
 * of <use> multiply at every level and can freeze the browser of everyone who sees the card.
 * Infinity for a drawing that contains itself, or that enlarges a shape so far that the count no longer holds.
 */
function drawingCost(top: Drawn, byId: Map<string, Drawn>): number {
  const all = top.box.w * top.box.h;
  // Every separate line may start anywhere in the pattern, and meet all of its small dashes before a large one.
  const dashed = (length: number, lines: number, pattern: number[]) =>
    length > 0 && pattern.length ? (length / pattern.reduce((a, b) => a + b, 0) + lines) * pattern.length * DASH : 0;
  // `open`, `lines`: the outlines that take their dashes from whatever they are shown in.
  // `reach`: the longest shape, as large as it is shown. `painted`: how many elements take the paint of whatever is around them,
  // `spread`: the area they cover at most. `gradients`, `area`: the same for those painted with a gradient.
  interface Cost { cost: number; open: number; lines: number; reach: number; painted: number; spread: number; gradients: number; area: number }
  const itself: Cost = { cost: Infinity, open: 0, lines: 0, reach: 0, painted: 0, spread: 0, gradients: 0, area: 0 };
  const known = new Map<Drawn, Cost>();
  const size = (n: Drawn, depth: number): Cost => {
    const hit = known.get(n);
    if (hit) return hit;
    if (depth > 1000) return itself;
    known.set(n, itself); // until it is counted: met again before that, it is inside itself
    let cost = n.own;
    let { outline: open, lines, length: reach, painted } = n;
    let spread = reach ** 2 / 4, gradients = 0, area = 0;
    for (const i of n.inner) {
      const c = size(i, depth + 1);
      cost += c.cost;
      open += c.open;
      lines += c.lines;
      reach = Math.max(reach, c.reach);
      painted += c.painted;
      spread += c.spread;
      gradients += c.gradients;
      area += c.area;
    }
    // What is shown first: a paint on the same element colours that too.
    for (const { id, shown, paint, stroke } of [...n.refs].sort((a, b) => Number(b.shown) - Number(a.shown))) {
      const to = byId.get(id);
      if (!to) continue;
      const c = size(to, depth + 1);
      const times = paint ? Math.max(1, painted) : 1;
      cost += (c.cost + (shown ? 0 : dashed(c.open, c.lines, to.around))) * times;
      gradients += (c.gradients + (to.gradient ? 1 : 0)) * times;
      // How wide a line is drawn is not read: it may cover everything.
      area += c.area * times + (to.gradient ? (stroke ? times * all : spread) : 0);
      // Parts of a group: how large that is, is not known.
      reach = Math.max(reach, to.relative && c.reach ? c.reach * (n.length || Infinity) : c.reach);
      if (!shown) continue;
      open += c.open;
      lines += c.lines;
      painted += c.painted;
      spread += c.spread;
    }
    const larger = { reach: reach * n.zoom, spread: spread * n.zoom ** 2, area: area * n.zoom ** 2, painted, gradients };
    const sum = n.dashes ? { cost: cost + dashed(open, lines, n.dashes), open: 0, lines: 0, ...larger } : { cost, open, lines, ...larger };
    known.set(n, sum);
    return sum;
  };
  const sum = size(top, 0);
  if (!(sum.reach <= FARTHEST * Math.min(top.box.w, top.box.h))) return Infinity;
  return sum.cost + GRADIENT_ALL_OVER * Math.min(sum.gradients, sum.area / all);
}

/** Returns sanitized markup ("" if nothing safe remains, or if it would take a browser too long). */
export function sanitizeSvg(input: string, opts: SanitizeOptions = {}): string {
  const maxLength = opts.maxLength ?? 60000;
  const maxElements = opts.maxElements ?? 600;
  if (typeof input !== "string" || !input) return "";
  const src = input.slice(0, 200000);

  const stack: string[] = []; // open allowed elements (lowercase)
  let skipDepth = 0; // >0 while inside a dropped subtree
  let out = "";
  let count = 0;
  let texts = 0; // open <text> and <tspan>
  let last = 0;
  let written = 0; // the cost of every element once
  const top: Drawn = { own: 0, outline: 0, lines: 0, around: [], length: 0, zoom: 1, relative: false, gradient: false, painted: 0, box: opts.box ?? { ...STRETCHED, stretched: !/<symbol/i.test(src) }, refs: [], inner: [] };
  const dashed = /stroke-dasharray/i.test(decodeEntities(src)) && (!opts.box || /pathlength/i.test(src) ? "exact" : true);
  const open = [top]; // as `stack`
  const byId = new Map<string, Drawn>();

  const emitText = (t: string) => {
    if (skipDepth > 0 || !t) return;
    // Text only matters inside <text>/<tspan>; elsewhere keep whitespace only.
    if (texts) {
      const letters = decodeEntities(t);
      open[open.length - 1].own += letters.length * CHARACTER;
      written += letters.length * CHARACTER;
      out += escText(letters);
    }
    else if (/^\s+$/.test(t)) out += " ";
  };

  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(src))) {
    emitText(src.slice(last, m.index));
    last = TOKEN_RE.lastIndex;
    const [, closeName, openName, attrs, selfClose] = m;
    if (closeName !== undefined) {
      const name = closeName.toLowerCase();
      if (skipDepth > 0) {
        skipDepth--;
        continue;
      }
      const idx = stack.lastIndexOf(name);
      if (idx === -1) continue;
      while (stack.length > idx) {
        const n = stack.pop()!;
        open.pop();
        if (n === "text" || n === "tspan") texts--;
        out += `</${CANONICAL_ELEMENT[n] ?? n}>`;
      }
      continue;
    }
    if (openName === undefined) continue; // comment, doctype, PI, CDATA → dropped
    const name = openName.toLowerCase();
    const isSelf = selfClose === "/";
    if (skipDepth > 0) {
      if (!isSelf) skipDepth++;
      continue;
    }
    if (name === "svg") continue; // unwrap outer <svg>, keep children
    if (!ALLOWED_ELEMENTS.has(name) || count >= maxElements || stack.length >= MAX_DEPTH) {
      if (!isSelf) skipDepth = 1;
      continue;
    }
    count++;
    const tag = CANONICAL_ELEMENT[name] ?? name;
    const kept = sanitizeAttrs(name, attrs ?? "", open[open.length - 1].box, dashed);
    out += `<${tag}${kept.out}${isSelf ? "/>" : ">"}`;
    const node = weigh(name, kept, open[open.length - 1], top.box);
    written += node.own;
    open[open.length - 1].inner.push(node);
    if (kept.id && !byId.has(kept.id)) byId.set(kept.id, node);
    if (!isSelf) {
      stack.push(name);
      open.push(node);
      if (name === "text" || name === "tspan") texts++;
    }
    if (out.length > maxLength) break;
  }
  if (out.length <= maxLength) emitText(src.slice(last));
  // Drop dangling </svg> etc. and close anything left open so output is well-formed.
  while (stack.length) {
    const n = stack.pop()!;
    out += `</${CANONICAL_ELEMENT[n] ?? n}>`;
  }
  if (out.length > maxLength || drawingCost(top, byId) > written + Math.max(MAX_EXTRA_COST, maxElements * EXTRA_COST_PER_ELEMENT)) return "";
  // The card stands in a page with others: a name that is not in this drawing could be found in theirs.
  return out.replace(/ (?:xlink:)?href="#([\w-]+)"|url\(#([\w-]+)\)/g, (m, link?: string, url?: string) => (byId.has(link ?? url!) ? m : link ? "" : "none")).replace(/\s{2,}/g, " ").trim();
}

/** Does `what` follow `opening` before the next ">"? The same as /opening[^>]*what/, but in one pass. */
const inTag = (s: string, opening: string, what: RegExp) =>
  s.split(">").some((part) => {
    const at = part.indexOf(opening);
    return at !== -1 && what.test(part.slice(at + opening.length));
  });

/** Does the input contain anything that looks like script-capable content? */
export function looksMalicious(input: string): boolean {
  const d = decodeEntities(input).toLowerCase();
  const q = squash(d);
  return (
    /<script|<foreignobject|<iframe|<object|<embed|<!entity|javascript:|vbscript:|@import/.test(q) ||
    inTag(q, "<!doctype", /\[/) ||
    inTag(d, "<", /\son[a-z]+\s*=/) ||
    /href\s*=\s*(?:["']\s*)?(?!#)[^"'\s>]/.test(d)
  );
}

const PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/;

/** Validate a custom card outline path `d`. */
export function validatePath(d: unknown, maxLength = 8000): d is string {
  if (typeof d !== "string") return false;
  const s = d.trim();
  if (!s || s.length > maxLength) return false;
  if (!PATH_RE.test(s)) return false;
  if (!/^[Mm]/.test(s)) return false;
  if (!/[Zz]\s*$/.test(s)) return false;
  // must contain some numbers and not be absurd
  const nums = s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  if (nums.length < 4) return false;
  return nums.every((n) => Math.abs(parseFloat(n)) < 1e5);
}
