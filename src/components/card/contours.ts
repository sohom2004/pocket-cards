import { seeded } from "./shape";

/**
 * Procedural line work for card textures, generated as smooth SVG paths in the card's
 * own viewBox (0.1 mm units). Everything is deterministic for a given seed so the
 * server and client render identical markup.
 */

type Pt = [number, number];

/** Quadratic B-spline through the midpoints of a polyline: always smooth, never overshoots. */
function smoothPath(pts: Pt[], closed: boolean): string {
  const f = (v: number) => Math.round(v);
  const n = pts.length;
  if (n < 2) return "";
  if (n === 2) return `M${f(pts[0][0])} ${f(pts[0][1])}L${f(pts[1][0])} ${f(pts[1][1])}`;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d: string;
  if (closed) {
    const m0 = mid(pts[n - 1], pts[0]);
    d = `M${f(m0[0])} ${f(m0[1])}`;
    for (let i = 0; i < n; i++) {
      const m = mid(pts[i], pts[(i + 1) % n]);
      d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f(m[0])} ${f(m[1])}`;
    }
    return `${d}Z`;
  }
  d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < n - 1; i++) {
    const m = i === n - 2 ? pts[n - 1] : mid(pts[i], pts[i + 1]);
    d += `Q${f(pts[i][0])} ${f(pts[i][1])} ${f(m[0])} ${f(m[1])}`;
  }
  return d;
}

/* --------------------------- Topographic contours --------------------------- */

export interface ContourSet {
  /** Regular contour lines. */
  minor: string;
  /** Every fourth line, drawn slightly heavier (index contours on a real map). */
  major: string;
}

const contourCache = new Map<string, ContourSet>();

/**
 * Contour lines of a smooth height field (a handful of soft hills), traced with marching
 * squares and linked into continuous curves. Real contours: they nest and never cross.
 */
export function contourPaths(seedText: string, W: number, H: number): ContourSet {
  const key = `${seedText}|${W}|${H}`;
  const hit = contourCache.get(key);
  if (hit) return hit;

  const rand = seeded(`topo:${seedText}`);
  const aspect = W / H;
  // hills in units of card height, so the terrain is isotropic on any format
  const hills = Array.from({ length: 7 }, (_, i) => ({
    x: (-0.15 + rand() * 1.3) * aspect,
    y: -0.15 + rand() * 1.3,
    r: 0.2 + rand() * 0.3,
    a: (i % 3 === 2 ? -0.75 : 1) * (0.5 + rand() * 0.6),
  }));
  const tiltX = (rand() - 0.5) * 0.5;
  const tiltY = (rand() - 0.5) * 0.5;
  const height = (x: number, y: number) => {
    let v = tiltX * (x / aspect) + tiltY * y;
    for (const h of hills) {
      const dx = x - h.x;
      const dy = y - h.y;
      v += h.a * Math.exp(-(dx * dx + dy * dy) / (2 * h.r * h.r));
    }
    return v;
  };

  // sample one cell beyond the trim so lines run cleanly off the edge
  const cell = Math.max(14, Math.min(W, H) / 22);
  const nx = Math.ceil(W / cell) + 2;
  const ny = Math.ceil(H / cell) + 2;
  const gx = (i: number) => (i - 1) * cell;
  const gy = (j: number) => (j - 1) * cell;
  const grid: number[][] = [];
  let lo = Infinity;
  let hi = -Infinity;
  for (let j = 0; j <= ny; j++) {
    const row: number[] = [];
    for (let i = 0; i <= nx; i++) {
      const v = height(gx(i) / H, gy(j) / H);
      row.push(v);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    grid.push(row);
  }

  const levels = 13;
  const minor: string[] = [];
  const major: string[] = [];

  for (let l = 1; l <= levels; l++) {
    const t = lo + ((hi - lo) * l) / (levels + 1);
    // edge id -> crossing point; segments join two edge ids
    const pts = new Map<string, Pt>();
    const links = new Map<string, string[]>();
    const cross = (id: string, x0: number, y0: number, v0: number, x1: number, y1: number, v1: number) => {
      if (!pts.has(id)) {
        const k = (t - v0) / (v1 - v0 || 1e-9);
        pts.set(id, [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k]);
      }
      return id;
    };
    const join = (a: string, b: string) => {
      (links.get(a) ?? links.set(a, []).get(a)!).push(b);
      (links.get(b) ?? links.set(b, []).get(b)!).push(a);
    };
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = grid[j][i];
        const b = grid[j][i + 1];
        const c = grid[j + 1][i + 1];
        const d = grid[j + 1][i];
        const code = (a > t ? 8 : 0) | (b > t ? 4 : 0) | (c > t ? 2 : 0) | (d > t ? 1 : 0);
        if (code === 0 || code === 15) continue;
        const top = () => cross(`h${i},${j}`, gx(i), gy(j), a, gx(i + 1), gy(j), b);
        const right = () => cross(`v${i + 1},${j}`, gx(i + 1), gy(j), b, gx(i + 1), gy(j + 1), c);
        const bottom = () => cross(`h${i},${j + 1}`, gx(i), gy(j + 1), d, gx(i + 1), gy(j + 1), c);
        const left = () => cross(`v${i},${j}`, gx(i), gy(j), a, gx(i), gy(j + 1), d);
        switch (code) {
          case 1: case 14: join(left(), bottom()); break;
          case 2: case 13: join(bottom(), right()); break;
          case 3: case 12: join(left(), right()); break;
          case 4: case 11: join(top(), right()); break;
          case 6: case 9: join(top(), bottom()); break;
          case 7: case 8: join(left(), top()); break;
          case 5: join(left(), top()); join(bottom(), right()); break;
          case 10: join(left(), bottom()); join(top(), right()); break;
        }
      }
    }
    // walk the links into polylines, open ends first
    const used = new Set<string>();
    const walk = (start: string) => {
      const line: Pt[] = [];
      let cur: string | undefined = start;
      let prev = "";
      let closed = false;
      while (cur && !used.has(cur)) {
        used.add(cur);
        line.push(pts.get(cur)!);
        const nexts: string[] = links.get(cur) ?? [];
        const next: string | undefined = nexts.find((n) => n !== prev && !used.has(n));
        if (!next && nexts.length === 2 && nexts.includes(start) && line.length > 2) closed = true;
        prev = cur;
        cur = next;
      }
      if (line.length >= 3) (l % 4 === 0 ? major : minor).push(smoothPath(line, closed));
    };
    for (const [id, n] of links) if (n.length === 1) walk(id);
    for (const id of links.keys()) if (!used.has(id)) walk(id);
  }

  const out = { minor: minor.join(""), major: major.join("") };
  if (contourCache.size > 200) contourCache.clear();
  contourCache.set(key, out);
  return out;
}

/* ------------------------------- Marble veins ------------------------------- */

export interface Vein {
  d: string;
  /** Stroke width in viewBox units. */
  w: number;
  /** 0–1 relative strength. */
  o: number;
  /** One vein per slab may take the accent colour, like a mineral seam. */
  accent?: boolean;
}

const veinCache = new Map<string, Vein[]>();

/**
 * Marble veining: a few long seams wandering diagonally across the slab, each with finer
 * branches forking off. The renderer warps these with a turbulence displacement so they
 * lose any drawn look.
 */
export function marbleVeins(seedText: string, W: number, H: number): Vein[] {
  const key = `${seedText}|${W}|${H}`;
  const hit = veinCache.get(key);
  if (hit) return hit;
  const rand = seeded(`marble:${seedText}`);
  const span = Math.hypot(W, H);
  const veins: Vein[] = [];

  const wander = (x: number, y: number, angle: number, length: number, steps: number, jitter: number) => {
    const pts: Pt[] = [[x, y]];
    let a = angle;
    const step = length / steps;
    for (let i = 0; i < steps; i++) {
      a += (rand() - 0.5) * jitter;
      // drift back towards the seam's overall direction so it doesn't curl up
      a += (angle - a) * 0.25;
      x += Math.cos(a) * step * (0.7 + rand() * 0.6);
      y += Math.sin(a) * step * (0.7 + rand() * 0.6);
      pts.push([x, y]);
    }
    return pts;
  };

  // all seams share a grain direction, as they do in a real slab
  const grain = (rand() > 0.5 ? 1 : -1) * (0.45 + rand() * 0.5);
  const seams = 3;
  for (let s = 0; s < seams; s++) {
    const offset = (s + 0.3 + rand() * 0.5) / seams;
    // start off-card on the left, spread along the perpendicular of the grain
    const sx = -W * 0.12;
    const sy = grain > 0 ? H * (offset * 1.5 - 0.75) : H * (offset * 1.5 + 0.25);
    const main = wander(sx, sy, grain, span * 1.35, 11, 0.95);
    const weight = s === 0 ? 1 : 0.55 + rand() * 0.3;
    veins.push({ d: smoothPath(main, false), w: 3 + weight * 4, o: 0.2 * weight });
    veins.push({ d: smoothPath(main, false), w: 0.8 + weight * 0.9, o: 0.6 * weight, accent: s === 1 });
    const forks = 2 + Math.floor(rand() * 2);
    for (let b = 0; b < forks; b++) {
      const at = main[2 + Math.floor(rand() * (main.length - 4))];
      const turn = (rand() > 0.5 ? 1 : -1) * (0.35 + rand() * 0.55);
      const branch = wander(at[0], at[1], grain + turn, span * (0.16 + rand() * 0.26), 5, 1.1);
      veins.push({ d: smoothPath(branch, false), w: 0.6 + rand() * 0.7, o: (0.3 + rand() * 0.22) * weight });
      if (rand() > 0.45) {
        const at2 = branch[2 + Math.floor(rand() * 2)];
        const twig = wander(at2[0], at2[1], grain + turn * -0.8, span * (0.07 + rand() * 0.1), 4, 1.2);
        veins.push({ d: smoothPath(twig, false), w: 0.55, o: 0.28 * weight });
      }
    }
  }
  if (veinCache.size > 200) veinCache.clear();
  veinCache.set(key, veins);
  return veins;
}
