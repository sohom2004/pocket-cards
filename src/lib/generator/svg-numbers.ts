/**
 * Numbers that decide how long a browser is busy. It ignores what it cannot read and falls back on another
 * value, by rules of its own. So they are read here, and only what was understood is written, as plain
 * numbers: the count below and the browser then see the same drawing.
 */
export const SHAPE = /^(path|rect|circle|ellipse|line|polyline|polygon)$/;
export const ACROSS = /^(x|x1|x2|cx|rx|width)$/;
export const DOWN = /^(y|y1|y2|cy|ry|height)$/;
const NUMBER = "[-+]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[-+]?\\d+)?";
/** In path data "5." is a number too. */
const PATH_NUMBER = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?";
export const PLAIN_NUMBER = new RegExp(`^${NUMBER}$`, "i");
/** What separates numbers in a drawing. "\s" would also take spaces that a browser refuses. */
const GAP = "[ \\t\\n\\f\\r,]";
const SPACE = "[ \\t\\n\\f\\r]";
const LENGTH = new RegExp(`^(${NUMBER})(px|in|cm|mm|q|pt|pc|em|rem|%)?$`, "i");
const PIXELS: Record<string, number> = { px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 96 / 72, pc: 16, em: 16, rem: 16 };

/** `stretched`: without a size of its own the drawing fills the place it is shown in, so nobody knows it here. */
export interface Box { w: number; h: number; stretched?: boolean }
/** Larger than any place a drawing is shown in, in pixels. */
export const STRETCHED: Box = { w: 5000, h: 5000, stretched: true };
/** What percentages refer to when they are not of the width or of the height. */
export const diagonal = (box: Box) => Math.hypot(box.w, box.h) / Math.SQRT2;

export function toNumber(v: string, whole: number): number | null {
  const m = v.replace(/^calc\(\s*([\d.]+(?:px)?)\s*\)$/i, "$1").match(LENGTH);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "%" ? whole / 100 : m[2] ? PIXELS[m[2].toLowerCase()] : 1);
  return Math.abs(n) <= 1e9 ? Number(n.toPrecision(8)) : null;
}

/** Finer dashes than this part of the drawing's shorter side look like a solid line, and are made this large. */
const FINEST_DASH = 1 / 10_000;
/** Longer than any line on a card; browsers cut numbers off somewhere above this. */
const LONGEST_DASH = 10_000_000;

/** The dashes and gaps of a stroke-dasharray, none for a solid line; "inherit" when it asks for that; null when it is not valid. `exact`: they keep their size. */
export function readDashes(value: string, box: Box, exact: boolean): number[] | "inherit" | null {
  const v = value.replace(/\s+/g, " ").trim().toLowerCase();
  if (/^(inherit|unset|revert|revert-layer)$/.test(v)) return "inherit";
  if (v === "none" || v === "initial") return [];
  const list = v.replace(/calc\( ?([\d.]+(?:px)?) ?\)/g, "$1").split(/ ?, ?| /).map((part) => toNumber(part, diagonal(box)));
  if (!list.every((n) => n !== null && n >= 0)) return null;
  const dashes = (list as number[]).map((n) => Math.min(n, LONGEST_DASH));
  const mean = dashes.reduce((a, b) => a + b, 0) / dashes.length;
  if (!mean) return [];
  const finer = (Math.min(box.w, box.h) * FINEST_DASH) / mean;
  if (!Number.isFinite(finer)) return null;
  return finer > 1 && !exact ? dashes.map((n) => Number((n * finer).toPrecision(8))) : dashes;
}

/** Reads path data the way a browser does: how long the line is at most, of how many separate lines it is made, and where the part that can be read ends. */
export function readPath(d: string): { end: number; length: number; lines: number } {
  const number = new RegExp(`[\\s,]*(${PATH_NUMBER})`, "iy");
  const flag = /[\s,]*([01])/y;
  const command = /[\s,]*([mlhvcsqtaz])/iy;
  let at = 0;
  const take = (re: RegExp): string | null => {
    re.lastIndex = at;
    const m = re.exec(d);
    if (m) at = re.lastIndex;
    return m && m[1];
  };
  let end = 0;
  let length = 0;
  let lines = 0;
  let x = 0, y = 0, startX = 0, startY = 0;
  let bendX = 0, bendY = 0, bent = ""; // the last control point, for S and T
  for (let c = take(command); c; c = take(command)) {
    if (!end && c.toLowerCase() !== "m") break;
    let kind = c.toLowerCase();
    if (kind === "z") {
      length += Math.hypot(startX - x, startY - y);
      x = startX; y = startY; bent = "";
      lines++; // a line may go on from here
      end = at;
      continue;
    }
    // One command letter may be followed by any number of sets.
    for (let first = true; ; first = false) {
      const n: number[] = [];
      const wanted = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7 }[kind]!;
      while (n.length < wanted) {
        const v = take(kind === "a" && (n.length === 3 || n.length === 4) ? flag : number);
        if (v === null) break;
        n.push(Number(v));
      }
      if (n.length < wanted) {
        // Without a set the letter goes too; after one, whatever follows must be the next letter.
        if (first || n.length) return { end, length, lines };
        break;
      }
      const relative = c === c.toLowerCase();
      const px = relative ? x : 0, py = relative ? y : 0;
      const toX = kind === "v" ? x : px + n[kind === "h" ? 0 : wanted - 2], toY = kind === "h" ? y : py + n[wanted - 1];
      const stops: Array<[number, number]> = [];
      if (kind === "c") stops.push([px + n[0], py + n[1]], [px + n[2], py + n[3]]);
      else if (kind === "s") stops.push(bent === "c" ? [2 * x - bendX, 2 * y - bendY] : [x, y], [px + n[0], py + n[1]]);
      else if (kind === "q") stops.push([px + n[0], py + n[1]]);
      else if (kind === "t") stops.push(bent === "q" ? [2 * x - bendX, 2 * y - bendY] : [x, y]);
      if (kind === "a") {
        const chord = Math.hypot(toX - x, toY - y), rx = Math.abs(n[0]), ry = Math.abs(n[1]);
        if (!rx || !ry) length += chord;
        else if (rx === ry && !n[3]) length += (chord * Math.PI) / 2;
        else if (chord) length += 2 * Math.PI * Math.max(rx, ry) * Math.max(1, chord / 2 / Math.min(rx, ry));
      } else if (kind !== "m") {
        let fromX = x, fromY = y;
        for (const [a, b] of [...stops, [toX, toY]]) {
          length += Math.hypot(a - fromX, b - fromY);
          fromX = a; fromY = b;
        }
      }
      bent = /[cs]/.test(kind) ? "c" : /[qt]/.test(kind) ? "q" : "";
      if (stops.length) [bendX, bendY] = stops[stops.length - 1];
      x = toX; y = toY;
      if (kind === "m") { lines++; startX = x; startY = y; kind = "l"; }
      end = at;
    }
  }
  return { end, length, lines };
}

/** The same for the points of a polygon, which is closed. */
export function readPoints(v: string): { end: number; length: number; lines: number } {
  const pair = new RegExp(`[\\s,]*(${PATH_NUMBER})[\\s,]*(${PATH_NUMBER})`, "iy");
  let end = 0, length = 0;
  let first: [number, number] | null = null;
  let last: [number, number] = [0, 0];
  for (let m = pair.exec(v); m; m = pair.exec(v)) {
    const at: [number, number] = [Number(m[1]), Number(m[2])];
    if (first) length += Math.hypot(at[0] - last[0], at[1] - last[1]);
    first ??= at;
    last = at;
    end = pair.lastIndex;
  }
  return { end, lines: 1, length: length + (first ? Math.hypot(first[0] - last[0], first[1] - last[1]) : 0) };
}

const STEP = new RegExp(`${SPACE}*(matrix|translate|scale|rotate|skewX|skewY)${SPACE}*\\(([^()]*)\\)${SPACE}*(,?)${SPACE}*`, "y");
const STEP_NUMBERS: Record<string, number[]> = { matrix: [6], translate: [1, 2], scale: [1, 2], rotate: [1, 3], skewX: [1], skewY: [1] };

/** The most a transform makes anything longer; null when it is not valid. */
export function readTransform(v: string): number | null {
  let by = 1;
  STEP.lastIndex = 0;
  for (let at = 0; at < v.length; at = STEP.lastIndex) {
    const m = STEP.exec(v);
    if (!m) return null;
    const n = (m[2].match(new RegExp(PATH_NUMBER, "gi")) ?? []).map(Number);
    // "0" for each number; at most one comma may stand between two of them, none at an end.
    const list = m[2].replace(new RegExp(PATH_NUMBER, "gi"), "0").replace(new RegExp(SPACE, "g"), "");
    if (!STEP_NUMBERS[m[1]].includes(n.length) || !/^0(,?0)*$/.test(list) || (m[3] && STEP.lastIndex === v.length)) return null;
    if (m[1] === "scale") by *= Math.max(...n.map(Math.abs));
    else if (m[1] === "matrix") by *= Math.hypot(...n.slice(0, 4));
    else if (m[1].startsWith("skew")) by *= 1 + Math.abs(Math.tan((n[0] * Math.PI) / 180));
  }
  return Number.isFinite(by) ? by : null;
}

/** The width and height of a viewBox; null when a browser would not take it, such as for "Infinity". */
export function readBox(viewBox: string): Box | null {
  const sides = viewBox.split(new RegExp(`${GAP}+`)).filter(Boolean);
  if (sides.length !== 4 || !sides.every((n) => PLAIN_NUMBER.test(n) && Math.abs(Number(n)) <= 1e9)) return null;
  const [w, h] = sides.slice(2).map(Number);
  return w > 0 && h > 0 ? { w, h } : null;
}
