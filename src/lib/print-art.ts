/**
 * Which parts of a custom shape's drawing belong on paper. The drawing was made for a screen: glows,
 * fades and see-through layers are dropped, and so is any part that would run behind the words.
 * Parts are kept or dropped whole, never cut, and when most of a drawing goes the rest goes too:
 * loose pieces look like a mistake.
 */
import { flatten, type Rect } from "./print-shape";

type Matrix = [number, number, number, number, number, number];
interface Level { m: Matrix; opacity: number; fill: string; stroke: string; width: number; effect: boolean }

const times = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const numbers = (s: string) => (s.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);

function transformOf(text: string): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const [, name, args] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const [a = 0, b, c, d = 0, e = 0, f = 0] = numbers(args);
    const turn = (deg: number): Matrix => { const r = (deg * Math.PI) / 180; return [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]; };
    if (name === "translate") m = times(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === "scale") m = times(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (name === "rotate") m = times(times(times(m, [1, 0, 0, 1, b ?? 0, c ?? 0]), turn(a)), [1, 0, 0, 1, -(b ?? 0), -(c ?? 0)]);
    else if (name === "matrix") m = times(m, [a, b ?? 0, c ?? 0, d, e, f]);
  }
  return m;
}

/** Points that span an element, or null when it is not a plain shape. */
function pointsOf(tag: string, get: (name: string) => string): Array<[number, number]> | null {
  const n = (name: string) => Number.parseFloat(get(name)) || 0;
  const box = (x: number, y: number, w: number, h: number): Array<[number, number]> => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  if (tag === "rect") return box(n("x"), n("y"), n("width"), n("height"));
  if (tag === "circle") return box(n("cx") - n("r"), n("cy") - n("r"), 2 * n("r"), 2 * n("r"));
  if (tag === "ellipse") return box(n("cx") - n("rx"), n("cy") - n("ry"), 2 * n("rx"), 2 * n("ry"));
  if (tag === "line") return [[n("x1"), n("y1")], [n("x2"), n("y2")]];
  if (tag === "path") return flatten(get("d"));
  if (tag === "polygon" || tag === "polyline") { const v = numbers(get("points")); return v.flatMap((x, i) => (i % 2 ? [] : [[x, v[i + 1] ?? 0] as [number, number]])); }
  return null;
}

/** The markup that may be printed, or null. `scale` turns drawing units into mm; `words` are in mm. */
export function artForPaper(markup: string, scale: { x: number; y: number }, words: Rect[]): string | null {
  const art = markup.replace(/<!--[\s\S]*?-->/g, "").replace(/<(defs|linearGradient|radialGradient|filter|mask|pattern|clipPath|style|text|title|desc)\b(?:[^>]*\/>|[\s\S]*?<\/\1>)/gi, "");
  const levels: Level[] = [{ m: [1, 0, 0, 1, 0, 0], opacity: 1, fill: "#000", stroke: "none", width: 1, effect: false }];
  const out: string[] = [];
  let kept = 0, crowded = 0;
  for (const [whole, close, name, attrs, self] of art.matchAll(/<(\/?)([a-zA-Z]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g)) {
    const tag = name.toLowerCase();
    if (close) {
      if (tag === "g" && levels.length > 1) { levels.pop(); out.push(whole); }
      continue;
    }
    const style = attrs.match(/\sstyle\s*=\s*["']([^"']*)/i)?.[1] ?? "";
    const get = (k: string) => style.match(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`, "i"))?.[1].trim() ?? attrs.match(new RegExp(`\\s${k}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"))?.slice(1).find((v) => v !== undefined) ?? "";
    const up = levels[levels.length - 1];
    const part = (k: string) => { const v = Number.parseFloat(get(k)); return Number.isFinite(v) ? v : 1; };
    const here: Level = {
      m: times(up.m, transformOf(get("transform"))),
      opacity: up.opacity * part("opacity"),
      fill: get("fill") || up.fill,
      stroke: get("stroke") || up.stroke,
      width: Number.parseFloat(get("stroke-width")) || up.width,
      effect: up.effect || /^url/.test(get("filter")) || /^url/.test(get("mask")),
    };
    // What is kept is printed solid, without references to what was removed.
    const solid = whole.replace(/\s(?:(?:fill-|stroke-)?opacity|filter|mask|clip-path)\s*=\s*("[^"]*"|'[^']*')/gi, "").replace(/(?:(?:fill-|stroke-)?opacity|filter|mask|clip-path)\s*:[^;"']*;?/gi, "");
    if (tag === "g") {
      if (!self) { levels.push(here); out.push(solid.replace(/\s(?:fill|stroke)\s*=\s*["']url[^"']*["']/gi, "")); }
      continue;
    }
    const shape = pointsOf(tag, get);
    if (!shape?.length) continue;
    const seen = (paint: string, k: string) => paint !== "none" && here.opacity * part(k) >= 0.4;
    const filled = tag !== "line" && seen(here.fill, "fill-opacity"), lined = seen(here.stroke, "stroke-opacity");
    if (here.effect || (!filled && !lined) || (filled && /^url/.test(here.fill)) || (lined && /^url/.test(here.stroke))) continue;
    const at = shape.map(([x, y]) => [(here.m[0] * x + here.m[2] * y + here.m[4]) * scale.x, (here.m[1] * x + here.m[3] * y + here.m[5]) * scale.y]);
    const edge = 1.2 + (lined ? (here.width * Math.max(scale.x, scale.y)) / 2 : 0);
    const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
    const x0 = Math.min(...xs) - edge, x1 = Math.max(...xs) + edge, y0 = Math.min(...ys) - edge, y1 = Math.max(...ys) + edge;
    if (words.some((r) => r.x < x1 && x0 < r.x + r.w && r.y < y1 && y0 < r.y + r.h)) { crowded++; continue; }
    kept++;
    out.push(solid.replace(/\s*\/?>$/, "/>"));
  }
  while (levels.pop() && levels.length) out.push("</g>");
  return kept && kept >= crowded ? out.join("") : null;
}
