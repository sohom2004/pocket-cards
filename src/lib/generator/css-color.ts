/** CSS colour values (every syntax sites really use) to sRGB with alpha. No deps; safe on untrusted input. */
import { rgbToHex } from "./color";

/** r, g, b: 0..255; a: 0..1 */
export interface Rgba { r: number; g: number; b: number; a: number }

const NAMES =
  "aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32".split(" ");
const NAMED = new Map<string, string>();
for (let i = 0; i < NAMES.length; i += 2) NAMED.set(NAMES[i], NAMES[i + 1]);

/** Split on `sep` outside parentheses and quotes. " " splits on any whitespace. Linear. */
export function splitTop(s: string, sep: "," | " " | "/" | ";"): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") i++;
    else if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && (c === sep || (sep === " " && /\s/.test(c)))) {
      if (sep !== " " || i > start) out.push(s.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = s.slice(start).trim();
  if (last || sep !== " ") out.push(last);
  return out;
}

/** The address in the first url(…) of a value. */
export function urlIn(value: string): string | undefined {
  const at = value.search(/url\(/i);
  if (at === -1) return undefined;
  const rest = value.slice(at + 4).trimStart();
  const quoted = rest[0] === '"' || rest[0] === "'" ? rest.indexOf(rest[0], 1) : -1;
  if (quoted > 0) return rest.slice(1, quoted).trim() || undefined;
  const end = rest.indexOf(")");
  return end === -1 ? undefined : rest.slice(0, end).trim() || undefined;
}

/** "name(args)" → [name, args], or null. */
export function fnCall(s: string): [string, string] | null {
  const i = s.indexOf("(");
  if (i < 1 || !s.endsWith(")")) return null;
  return [s.slice(0, i).trim().toLowerCase(), s.slice(i + 1, -1).trim()];
}

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

/** number / percentage / angle; `ref` is what 100% means. */
function num(t: string | undefined, ref = 1): number {
  if (!t || t === "none") return 0;
  const n = parseFloat(t);
  if (t.endsWith("%")) return (n / 100) * ref;
  if (t.endsWith("turn")) return n * 360;
  if (t.endsWith("rad")) return (n * 180) / Math.PI;
  return n;
}

const toGamma = (v: number) => 255 * clamp(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const toLinear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);

export function fromOklab(L: number, A: number, B: number, a = 1): Rgba {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return {
    r: toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    a,
  };
}

export function toOklab(c: { r: number; g: number; b: number }): [number, number, number] {
  const r = toLinear(c.r), g = toLinear(c.g), b = toLinear(c.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function fromLab(L: number, A: number, B: number, a: number): Rgba {
  const fy = (L + 16) / 116, fx = fy + A / 500, fz = fy - B / 200;
  const f = (t: number) => (t ** 3 > 0.008856 ? t ** 3 : (116 * t - 16) / 903.3);
  const x = 0.96422 * f(fx), y = L > 8 ? fy ** 3 : L / 903.3, z = 0.82521 * f(fz); // D50
  return {
    r: toGamma(3.1338561 * x - 1.6168667 * y - 0.4906146 * z),
    g: toGamma(-0.9787684 * x + 1.9161415 * y + 0.033454 * z),
    b: toGamma(0.0719453 * x - 0.2289914 * y + 1.4052427 * z),
    a,
  };
}

function fromHsl(h: number, s: number, l: number, a: number): Rgba {
  const f = (n: number) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return { r: f(0), g: f(8), b: f(4), a };
}

/** Works out calc() / min() / max() / clamp() inside colour arguments. "" when it is not plain arithmetic. */
function reduceCalc(args: string): string {
  let i = 0;
  let steps = 0;
  let pct = false;
  const ws = () => { while (args[i] === " ") i++; };
  const list = (): number[] => {
    const out = [sum()];
    for (ws(); args[i] === ","; ws()) { i++; out.push(sum()); }
    i++; // ")"
    return out;
  };
  const atom = (): number => {
    if (steps++ > 300) return NaN;
    ws();
    if (args[i] === "(") { i++; return list()[0]; }
    const f = args.slice(i, i + 6).match(/^(calc|min|max|clamp)\(/)?.[1];
    if (f) {
      i += f.length + 1;
      const v = list();
      return f === "min" ? Math.min(...v) : f === "max" ? Math.max(...v) : f === "clamp" ? Math.max(v[0], Math.min(v[1], v[2])) : v[0];
    }
    const n = args.slice(i, i + 40).match(/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(%|deg)?/);
    if (!n) return NaN;
    if (n[1] === "%") pct = true;
    i += n[0].length;
    return parseFloat(n[0]);
  };
  const product = (): number => {
    let v = atom();
    for (ws(); args[i] === "*" || args[i] === "/"; ws()) v = args[i++] === "*" ? v * atom() : v / atom();
    return v;
  };
  const sum = (): number => {
    let v = product();
    for (ws(); args[i] === "+" || args[i] === "-"; ws()) v = args[i++] === "+" ? v + product() : v - product();
    return v;
  };
  let out = "";
  while (i < args.length) {
    if (/^(calc|min|max|clamp)\(/.test(args.slice(i, i + 6))) {
      pct = false;
      const v = atom();
      if (!Number.isFinite(v)) return "";
      out += v.toFixed(5) + (pct ? "%" : "");
    } else out += args[i++];
  }
  return out;
}

/** Parse one resolved CSS colour (no var()). Null for anything that is not a concrete colour. */
export function parseCssColor(input: string | undefined | null, depth = 0): Rgba | null {
  if (!input || input.length > 400 || depth > 4) return null;
  const s = input.trim().toLowerCase();
  const hex = s.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/)?.[1] ?? NAMED.get(s);
  if (hex) {
    const h = hex.length < 6 ? [...hex].map((c) => c + c).join("") : hex;
    const p = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: p(0), g: p(2), b: p(4), a: h.length === 8 ? p(6) / 255 : 1 };
  }
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const call = fnCall(s);
  if (!call) return null;
  const [fn, args] = call;
  if (fn === "color-mix") return colorMix(args, depth);
  if (fn === "light-dark") return parseCssColor(splitTop(args, ",")[0], depth + 1);
  const plain = /\b(calc|min|max|clamp)\(/.test(args) ? reduceCalc(args) : args;
  if (!plain || /^from\s/.test(plain) || plain.includes("(")) return null; // relative colours
  const [main, slash] = plain.split("/");
  const p = main.split(/[\s,]+/).filter(Boolean);
  const space = fn === "color" ? p.shift() : undefined;
  if (p.length < 3 || p.slice(0, 3).some((t) => t !== "none" && Number.isNaN(parseFloat(t)))) return null;
  const a = clamp(slash !== undefined ? num(slash.trim()) : p[3] !== undefined ? num(p[3]) : 1);
  if (Number.isNaN(a)) return null;
  const polar = (c: number) => [c * Math.cos((num(p[2]) * Math.PI) / 180), c * Math.sin((num(p[2]) * Math.PI) / 180)] as const;
  switch (fn) {
    case "rgb": case "rgba":
      return { r: clamp(num(p[0], 255), 0, 255), g: clamp(num(p[1], 255), 0, 255), b: clamp(num(p[2], 255), 0, 255), a };
    case "hsl": case "hsla": {
      const pc = (t: string) => clamp(parseFloat(t) / 100);
      return fromHsl(num(p[0]), pc(p[1]), pc(p[2]), a);
    }
    case "oklch": return fromOklab(num(p[0]), ...polar(num(p[1], 0.4)), a);
    case "oklab": return fromOklab(num(p[0]), num(p[1], 0.4), num(p[2], 0.4), a);
    case "lch": return fromLab(num(p[0], 100), ...polar(num(p[1], 150)), a);
    case "lab": return fromLab(num(p[0], 100), num(p[1], 125), num(p[2], 125), a);
    case "color": {
      const [r, g, b] = [num(p[0]), num(p[1]), num(p[2])];
      if (space === "srgb-linear") return { r: toGamma(r), g: toGamma(g), b: toGamma(b), a };
      return { r: 255 * clamp(r), g: 255 * clamp(g), b: 255 * clamp(b), a }; // srgb; display-p3 is close enough
    }
    default: return null;
  }
}

function colorMix(args: string, depth: number): Rgba | null {
  const parts = splitTop(args, ",");
  if (parts.length !== 3) return null;
  const side = (t: string) => {
    const bits = splitTop(t, " ");
    const pct = bits.find((b) => /^[\d.]+%$/.test(b));
    return { c: parseCssColor(bits.filter((b) => b !== pct).join(" "), depth + 1), p: pct ? parseFloat(pct) / 100 : undefined };
  };
  const x = side(parts[1]);
  const y = side(parts[2]);
  if (!x.c || !y.c) return null;
  const p = x.p ?? (y.p !== undefined ? 1 - y.p : 0.5);
  const q = y.p ?? 1 - p;
  if (p + q <= 0) return null;
  const scale = Math.min(1, p + q);
  const w = p / (p + q);
  const a = x.c.a * w + y.c.a * (1 - w);
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  // Premultiplied, in OKLab whatever space was asked for: close enough for a palette.
  const A = toOklab(x.c), B = toOklab(y.c);
  const m = (i: number) => (A[i] * x.c!.a * w + B[i] * y.c!.a * (1 - w)) / a;
  return fromOklab(m(0), m(1), m(2), a * scale);
}

/** Paint `c` (with extra opacity) over an opaque hex. */
export function over(c: Rgba, base: Rgba, opacity = 1): Rgba {
  const a = c.a * opacity;
  return { r: c.r * a + base.r * (1 - a), g: c.g * a + base.g * (1 - a), b: c.b * a + base.b * (1 - a), a: 1 };
}

export const hexOf = (c: Rgba) => rgbToHex(c);

type Lab = [number, number, number];
/** deltaE() of colours that are already in OKLab, for comparing one with many. */
export const labDistance = (x: Lab, y: Lab) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);

/** Perceptual distance (OKLab): 0.02 is just visible, 0.1 is clearly another colour. */
export const deltaE = (a: Rgba, b: Rgba): number => labDistance(toOklab(a), toOklab(b));

/** OKLab lightness 0..1. */
export const lightness = (c: Rgba) => toOklab(c)[0];
