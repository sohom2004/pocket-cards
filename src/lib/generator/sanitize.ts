/**
 * Conservative allowlist SVG sanitizer (no dependencies).
 *
 * Input: SVG *fragment* markup (no <svg> wrapper needed; a wrapper is unwrapped).
 * Output: re-serialised markup containing only allowlisted elements and
 * attributes. Everything else — including the whole subtree of any
 * non-allowlisted element — is dropped. Attribute values and text are decoded
 * then re-escaped, so entity tricks (`javascript&#58;`) cannot survive.
 */

const ALLOWED_ELEMENTS = new Set([
  "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "defs", "lineargradient", "radialgradient", "stop",
  "clippath", "mask", "pattern", "use", "symbol",
]);

/** Canonical (case-correct) attribute names, keyed by lowercase. */
const ALLOWED_ATTRS: Record<string, string> = Object.fromEntries(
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
  ].map((a) => [a.toLowerCase(), a]),
);

/** CSS properties permitted inside a style attribute. */
const ALLOWED_STYLE_PROPS = new Set(
  Object.values(ALLOWED_ATTRS).filter(
    (a) => /-/.test(a) || ["fill", "stroke", "opacity", "mask", "visibility", "display"].includes(a),
  ),
);

const ID_RE = /^[A-Za-z][\w-]{0,63}$/;

const TOKEN_RE =
  /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>?|<\?[\s\S]*?(?:\?>|$)|<\/\s*([A-Za-z][\w:.-]*)\s*>|<([A-Za-z][\w:.-]*)((?:\s+[^\s=>/"'<]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s=>/"'<]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g;

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "\t", newline: "\n" };
    return named[e.toLowerCase()] ?? m;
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
  const urls = q.match(/url\(([^)]*)\)/g);
  if (urls && !urls.every((u) => /^url\(["']?#[\w-]+["']?\)$/.test(u))) return null;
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

function sanitizeAttrs(raw: string): string {
  let out = "";
  const seen = new Set<string>();
  ATTR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_RE.exec(raw))) {
    const lname = m[1].toLowerCase();
    if (lname.startsWith("on")) continue;
    const canonical = ALLOWED_ATTRS[lname];
    if (!canonical || seen.has(lname)) continue;
    const value = m[2] ?? m[3] ?? m[4];
    if (value === undefined) continue;
    const safe = safeValue(lname, value);
    if (safe === null) continue;
    seen.add(lname);
    out += ` ${canonical}="${escAttr(safe)}"`;
  }
  return out;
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
}

/** Returns sanitized markup ("" if nothing safe remains). */
export function sanitizeSvg(input: string, opts: SanitizeOptions = {}): string {
  const maxLength = opts.maxLength ?? 60000;
  const maxElements = opts.maxElements ?? 600;
  if (typeof input !== "string" || !input) return "";
  const src = input.slice(0, 200000);

  const stack: string[] = []; // open allowed elements (lowercase)
  let skipDepth = 0; // >0 while inside a dropped subtree
  let out = "";
  let count = 0;
  let last = 0;

  const emitText = (t: string) => {
    if (skipDepth > 0 || !t) return;
    // Text only matters inside <text>/<tspan>; elsewhere keep whitespace only.
    const inText = stack.some((s) => s === "text" || s === "tspan");
    if (inText) out += escText(decodeEntities(t));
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
    if (!ALLOWED_ELEMENTS.has(name) || count >= maxElements) {
      if (!isSelf) skipDepth = 1;
      continue;
    }
    count++;
    const tag = CANONICAL_ELEMENT[name] ?? name;
    out += `<${tag}${sanitizeAttrs(attrs ?? "")}${isSelf ? "/>" : ">"}`;
    if (!isSelf) stack.push(name);
    if (out.length > maxLength) break;
  }
  if (out.length <= maxLength) emitText(src.slice(last));
  // Drop dangling </svg> etc. and close anything left open so output is well-formed.
  while (stack.length) {
    const n = stack.pop()!;
    out += `</${CANONICAL_ELEMENT[n] ?? n}>`;
  }
  if (out.length > maxLength) return "";
  return out.replace(/\s{2,}/g, " ").trim();
}

/** Does the input contain anything that looks like script-capable content? */
export function looksMalicious(input: string): boolean {
  const d = decodeEntities(input).toLowerCase();
  const q = squash(d);
  return (
    /<script|<foreignobject|<iframe|<object|<embed|<!entity|<!doctype[^>]*\[|javascript:|vbscript:|@import/.test(q) ||
    /<[^>]*\son[a-z]+\s*=/.test(d) ||
    /href\s*=\s*["']?\s*(?!#)[^"'\s>]/.test(d)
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
