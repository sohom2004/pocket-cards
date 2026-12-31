/** Measuring outlines: the points of an SVG path, and the room for words inside it. */

export interface Rect { x: number; y: number; w: number; h: number }

/** Points along an SVG path (M L H V C S Q T A Z, absolute and relative). */
export function flatten(d: string): Array<[number, number]> {
  const t = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const out: Array<[number, number]> = [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, cmd = "";
  const num = () => Number(t[i++]) || 0;
  const to = (nx: number, ny: number) => { x = nx; y = ny; out.push([x, y]); };
  const cubic = (a: number, b: number, c: number, e: number, f: number, g: number) => {
    const x0 = x, y0 = y;
    for (let k = 1; k <= 12; k++) { const u = k / 12, v = 1 - u; to(v ** 3 * x0 + 3 * v * v * u * a + 3 * v * u * u * c + u ** 3 * f, v ** 3 * y0 + 3 * v * v * u * b + 3 * v * u * u * e + u ** 3 * g); }
    cx = c; cy = e;
  };
  while (i < t.length && out.length < 6000) {
    if (/[a-zA-Z]/.test(t[i])) cmd = t[i++];
    const lower = cmd.toLowerCase(), rel = cmd === lower, bx = rel ? x : 0, by = rel ? y : 0;
    if (lower === "z") { to(sx, sy); if (i < t.length && !/[a-zA-Z]/.test(t[i])) i++; continue; }
    if (lower === "m") { to(bx + num(), by + num()); sx = x; sy = y; cmd = rel ? "l" : "L"; }
    else if (lower === "l") to(bx + num(), by + num());
    else if (lower === "h") to(bx + num(), y);
    else if (lower === "v") to(x, by + num());
    else if (lower === "c") cubic(bx + num(), by + num(), bx + num(), by + num(), bx + num(), by + num());
    else if (lower === "s") cubic(2 * x - cx, 2 * y - cy, bx + num(), by + num(), bx + num(), by + num());
    else if (lower === "q" || lower === "t") {
      const qx = lower === "q" ? bx + num() : 2 * x - cx, qy = lower === "q" ? by + num() : 2 * y - cy, ex = bx + num(), ey = by + num(), x0 = x, y0 = y;
      cubic(x0 + (2 / 3) * (qx - x0), y0 + (2 / 3) * (qy - y0), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
      cx = qx; cy = qy;
    } else if (lower === "a") {
      let rx = Math.abs(num()), ry = Math.abs(num());
      const phi = (num() * Math.PI) / 180, large = num(), sweep = num(), ex = bx + num(), ey = by + num(), x0 = x, y0 = y;
      if (!rx || !ry || (ex === x0 && ey === y0)) { to(ex, ey); continue; }
      const c = Math.cos(phi), s = Math.sin(phi), px = (c * (x0 - ex) + s * (y0 - ey)) / 2, py = (-s * (x0 - ex) + c * (y0 - ey)) / 2;
      const grow = Math.max(1, Math.sqrt((px / rx) ** 2 + (py / ry) ** 2));
      rx *= grow; ry *= grow;
      const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * py) ** 2 + (ry * px) ** 2) - 1)), mx = (k * rx * py) / ry, my = (-k * ry * px) / rx;
      const a0 = Math.atan2((py - my) / ry, (px - mx) / rx), a1 = Math.atan2((-py - my) / ry, (-px - mx) / rx);
      let sweepBy = a1 - a0;
      if (sweep && sweepBy < 0) sweepBy += 2 * Math.PI;
      if (!sweep && sweepBy > 0) sweepBy -= 2 * Math.PI;
      for (let n = 1; n <= 16; n++) { const a = a0 + (sweepBy * n) / 16, ux = rx * Math.cos(a) + mx, uy = ry * Math.sin(a) + my; to(c * ux - s * uy + (x0 + ex) / 2, s * ux + c * uy + (y0 + ey) / 2); }
      to(ex, ey);
    } else i++;
  }
  return out;
}

export type Outline = Array<[number, number]>;
/** Points of a card's edge in mm. The same array for the same path, which `safeBox` remembers its answers by. */
export function outlineOf(path: string): Outline {
  let points = outlines.get(path);
  if (!points) {
    points = flatten(path).map(([x, y]) => [x / 10, y / 10]);
    if (outlines.size > 8) outlines.clear();
    outlines.set(path, points);
  }
  return points;
}
const outlines = new Map<string, Outline>();

type Edge = [ax: number, ay: number, bx: number, by: number];
/** The lines of an outline. One drawn in several closed pieces (a chip and its pins) has no lines between them. */
function edgesOf(points: Outline): Edge[] {
  const edges: Edge[] = [];
  const same = (i: number, k: number) => points[i]?.[0] === points[k][0] && points[i][1] === points[k][1];
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    edges.push([...points[i - 1], ...points[i]]);
    if (!same(i, start)) continue;
    // A last curve that ends where its piece began is followed by the same point once more, for the "Z".
    while (same(i + 1, start)) i++;
    start = ++i;
  }
  if (start < points.length) edges.push([...points[points.length - 1], ...points[start]]);
  return edges;
}

/** The biggest box, leaning towards wide ones, that stays `margin` mm inside the outline. */
export function safeBox(points: Outline, w: number, h: number, margin: number): Rect {
  let known = boxes.get(points);
  if (!known) boxes.set(points, (known = new Map()));
  const key = `${w},${h},${margin}`, hit = known.get(key);
  if (hit) return { ...hit };
  const step = Math.max(0.8, Math.min(w, h) / 60), nx = Math.floor(w / step), ny = Math.floor(h / step);
  const edges = edgesOf(points);
  /** Where the outline crosses a height, and which way: a point is inside unless the ways beyond it cancel out, the rule the card is cut by. */
  const crossings = (py: number) => {
    const xs: Array<[x: number, way: number]> = [];
    for (const [ax, ay, bx, by] of edges) if (ay > py !== by > py) xs.push([((bx - ax) * (py - ay)) / (by - ay) + ax, by > ay ? 1 : -1]);
    return xs;
  };
  const near = [[0, 0], [margin, 0], [-margin, 0], [0, margin], [0, -margin], [margin * 0.7, margin * 0.7], [-margin * 0.7, margin * 0.7], [margin * 0.7, -margin * 0.7], [-margin * 0.7, -margin * 0.7]];
  const up = new Array<number>(nx).fill(0);
  let best: Rect = { x: w * 0.2, y: h * 0.2, w: w * 0.6, h: h * 0.6 }, score = 0;
  for (let row = 0; row < ny; row++) {
    // Every column of a row asks at the same few heights.
    const asked = near.map(([dx, dy]) => ({ dx, xs: crossings((row + 0.5) * step + dy) }));
    for (let col = 0; col < nx; col++) {
      const px = (col + 0.5) * step;
      up[col] = asked.every(({ dx, xs }) => xs.reduce((n, [x, way]) => (px + dx < x ? n + way : n), 0) !== 0) ? up[col] + 1 : 0;
    }
    for (let from = 0; from < nx; from++) {
      let low = Infinity;
      for (let to = from; to < nx && up[to]; to++) {
        low = Math.min(low, up[to]);
        const bw = (to - from + 1) * step, bh = low * step, s = Math.pow(bw, 1.15) * bh;
        if (s > score) { score = s; best = { x: from * step, y: (row - low + 1) * step, w: bw, h: bh }; }
      }
    }
  }
  known.set(key, best);
  return { ...best };
}
/** An editor redraws the same outline on every keystroke. */
const boxes = new WeakMap<Outline, Map<string, Rect>>();
