/**
 * Draws the moving backgrounds on a 2D canvas. Every painter is prepared once for a size and then
 * asked for frames by `phase` (0..1). All movement is built from whole turns of that phase, so
 * phase 1 is phase 0 again: loops have no seam, and phase 0 is the composed still frame (poster).
 *
 * Contents:
 *   90  Colour fields
 *   146  Ribbons
 *   222  Brush strokes
 *   404  Streams
 *   486  Particles
 *   516  Waves
 */
import { hexToRgb, isDark, mix, rgba } from "@/lib/client/color";
import { byLight, cleanMotion, inksOn, MOTION_FAMILIES, motionColors, quietStrength, quietZones, ramp } from "@/lib/motion";
import type { BackgroundMotion, CardSpec } from "@/lib/types";

export interface Scene {
  motion: BackgroundMotion;
  /** Colours of the moving parts. */
  colors: string[];
  /** The card's background colour. */
  ground: string;
  /** Text colours that must stay readable. */
  inks: string[];
  /** Where text sits, in % of the card. */
  quiet: Array<[number, number, number, number]>;
}

/** All a moving background depends on, taken from the card. Edits that leave this alone do not disturb it. */
export function sceneOf(spec: CardSpec, side: "front" | "back", size: { wMm: number; hMm: number }, layout: string): Scene {
  const motion = cleanMotion(spec.background.motion)!;
  return { motion, colors: motionColors({ ...spec.background, motion }, spec.palette), ground: spec.palette.background, inks: inksOn(spec), quiet: quietZones(spec, layout, size, side) };
}

export type Frame = (ctx: CanvasRenderingContext2D, phase: number) => void;
type Painter = (w: number, h: number, scene: Scene) => Frame;

const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Whole turns per loop, faster parts turn more often. */
const turn = (phase: number, times: number, offset = 0) => Math.sin(TAU * (phase * times + offset));

function random(seed: number) {
  let a = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** An off-screen canvas. Throws when the browser has none to spare. */
export function sheet(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("the browser gave no 2D context");
  return { canvas, ctx };
}

const css = (c: [number, number, number], a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a.toFixed(3)})`;

/** 0 outside every text area, 1 inside, with a wide soft edge. Coordinates 0..1. */
function calm(quiet: Scene["quiet"], x: number, y: number, feather = 0.15): number {
  let most = 0;
  for (const [zx, zy, zw, zh] of quiet) {
    const dx = Math.max(zx / 100 - x, x - (zx + zw) / 100, 0);
    const dy = Math.max(zy / 100 - y, y - (zy + zh) / 100, 0);
    most = Math.max(most, 1 - smooth(0, feather, Math.hypot(dx, dy)));
  }
  return most;
}

/** A small picture of the calm areas in one colour, stretched over each frame. */
function veil(scene: Scene, strength: number, color: string, feather?: number): HTMLCanvasElement {
  const { canvas, ctx } = sheet(96, 60);
  const img = ctx.createImageData(96, 60);
  const [r, g, b] = hexToRgb(color);
  for (let i = 0; i < 96 * 60; i++) {
    img.data.set([r, g, b, 255 * strength * calm(scene.quiet, ((i % 96) + 0.5) / 96, (Math.floor(i / 96) + 0.5) / 60, feather)], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/* ------------------------------- colour fields ------------------------------ */

/** Colours in motion on a tiny picture; the browser's smoothing makes it a soft gradient. */
const field = (separate: boolean): Painter => (w, h, scene) => {
  const { motion: m, colors, ground } = scene;
  const W = 80, H = Math.max(24, Math.round((80 * h) / w));
  const small = sheet(W, H);
  const img = small.ctx.createImageData(W, H);
  const rand = random(m.seed);
  const list = colors.slice(0, 6);
  const base = hexToRgb(ground);
  const strength = quietStrength(scene.inks, ground, list);
  const quiet = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) quiet[i] = strength * calm(scene.quiet, ((i % W) + 0.5) / W, (Math.floor(i / W) + 0.5) / H, 0.24);
  const count = Math.max(list.length, Math.round((separate ? 3 : 4) + m.density * 4));
  const spots = Array.from({ length: count }, (_, i) => {
    // Spread around the card edge, so colour frames the text instead of sitting under it.
    const a = TAU * ((i + rand() * 0.6) / count);
    return {
      c: hexToRgb(list[i % list.length]),
      x: 0.5 + Math.cos(a) * (0.36 + rand() * 0.16), y: 0.5 + Math.sin(a) * (0.36 + rand() * 0.18),
      dx: 0.1 + rand() * 0.14, dy: 0.1 + rand() * 0.14,
      kx: 1 + Math.floor(rand() * 2), ky: 1 + Math.floor(rand() * 2), o: rand(), p: rand(),
      r: (separate ? 0.2 : 0.34) * m.scale * (0.8 + rand() * 0.5),
    };
  });
  const aspect = h / w;
  return (ctx, phase) => {
    const at = spots.map((s) => ({ ...s, X: s.x + s.dx * turn(phase, s.kx, s.o), Y: s.y + s.dy * turn(phase, s.ky, s.p) }));
    const s1 = TAU * phase, s2 = TAU * (phase * 2 + 0.3);
    for (let j = 0, i = 0; j < H; j++) for (let k = 0; k < W; k++, i++) {
      const u = k / (W - 1), v = j / (H - 1);
      // Bend the plane a little so the blends curl instead of staying round.
      const bx = u + 0.07 * Math.sin(5.2 * v + s1) + 0.03 * Math.sin(9.1 * v - 3.1 * u + s2);
      const by = v + 0.09 * Math.sin(4.3 * u - s1) + 0.03 * Math.sin(8.3 * u + 2.7 * v + s2);
      let r = 0, g = 0, b = 0, sum = 0, most = 0;
      for (const s of at) {
        const dx = bx - s.X, dy = (by - s.Y) * aspect;
        const f = Math.exp(-(dx * dx + dy * dy) / (s.r * s.r * 0.62));
        const q = separate ? f : f * f + 0.0006;
        r += s.c[0] * q; g += s.c[1] * q; b += s.c[2] * q; sum += q;
        most = Math.max(most, f);
      }
      const cover = (separate ? smooth(0.04, 0.95, most) * 0.92 : 0.55 + 0.45 * smooth(0.05, 0.6, most)) * (1 - quiet[i]);
      img.data[i * 4] = base[0] + (r / sum - base[0]) * cover;
      img.data[i * 4 + 1] = base[1] + (g / sum - base[1]) * cover;
      img.data[i * 4 + 2] = base[2] + (b / sum - base[2]) * cover;
      img.data[i * 4 + 3] = 255;
    }
    small.ctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small.canvas, 0, 0, w, h);
  };
};

/* --------------------------------- ribbons --------------------------------- */

type Curve = [number, number, number, number, number, number, number, number];
const along = (c: Curve, k: 0 | 1, u: number) => {
  const v = 1 - u;
  return v * v * v * c[k] + 3 * v * v * u * c[k + 2] + 3 * v * u * u * c[k + 4] + u * u * u * c[k + 6];
};

/**
 * A wide sheet hung between two moving edges. Its threads bunch up and run back on themselves in
 * places, which reads as cloth folding over; the back of the cloth is paler and folds catch light.
 */
const ribbons: Painter = (w, h, scene) => {
  const { motion: m, ground } = scene;
  const rand = random(m.seed);
  const colors = scene.colors.slice(0, 6);
  const THREADS = Math.round(130 + m.density * 50), STEPS = 26, ROW = STEPS + 1;
  const tone = Array.from({ length: THREADS }, () => rand() - 0.5);
  const mirrored = Math.cos(((m.direction - 90) * Math.PI) / 180) < -0.2;
  const wide = (m.scale - 1) * 0.12;
  const o1 = rand() * 0.06, o2 = rand() * 0.2;
  /** Where the broad fold sits. */
  const at = 0.86 + rand() * 0.06;
  const light = isDark(ground) ? 0.6 : 1;
  const cover = veil(scene, quietStrength(scene.inks, ground, colors), ground);
  const X = new Float32Array(THREADS * ROW), Y = new Float32Array(THREADS * ROW), Z = new Float32Array(THREADS * ROW);
  const order = Array.from({ length: THREADS - 1 }, (_, i) => i);
  return (ctx, phase) => {
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, w, h);
    const a = turn(phase, 1, o1), b = turn(phase, 2, o2), c = turn(phase, 1, o1 + 0.27);
    const left: Curve = [0.33 - 0.07 * a - wide, -0.1, 0.46 - 0.04 * a, 0.34 + 0.08 * c, 0.6 + 0.04 * b, 0.72 - 0.08 * a, 0.99, 1.02 - 0.07 * a];
    const right: Curve = [0.95 + 0.04 * b, -0.1, 1.0 + 0.04 * c, 0.2, 1.05 - 0.05 * a, 0.5, 1.04, 1.16];
    for (let i = 0; i < THREADS; i++) {
      const v = i / (THREADS - 1);
      for (let j = 0; j <= STEPS; j++) {
        const u = j / STEPS, n = i * ROW + j;
        // Two waves of different length along the sheet: one broad fold, one that comes and goes.
        const s1 = TAU * (v * 1.35 + (0.16 + 0.07 * c) * u + 0.045 * a + at), s2 = TAU * (v * 1.9 - 0.35 * u + 0.14 * b + 0.62);
        const f1 = 0.17 + 0.06 * Math.sin(2.2 * u + 1.1 + 0.9 * c), f2 = 0.045 + 0.02 * c;
        const g = v + f1 * Math.sin(s1) + f2 * Math.sin(s2);
        const x = along(left, 0, u) * (1 - g) + along(right, 0, u) * g;
        X[n] = (mirrored ? 1 - x : x) * w;
        Y[n] = (along(left, 1, u) * (1 - g) + along(right, 1, u) * g) * h;
        // How fast the threads advance: negative where the cloth has turned over.
        Z[n] = 1 + f1 * TAU * 1.35 * Math.cos(s1) + f2 * TAU * 1.9 * Math.cos(s2);
      }
    }
    const mid = Math.round(STEPS * 0.5);
    order.sort((p, q) => Z[p * ROW + mid] - Z[q * ROW + mid] || p - q);
    ctx.lineWidth = 0.9;
    for (const i of order) {
      const v = i / (THREADS - 1), row = i * ROW, next = row + ROW;
      const grad = ctx.createLinearGradient(X[row], Y[row], X[row + STEPS], Y[row + STEPS]);
      const edge = smooth(0, 0.1, v) * smooth(1, 0.96, v);
      for (let k = 0; k <= 6; k++) {
        const u = k / 6, z = Z[row + Math.round(u * STEPS)];
        // Colour runs across the sheet and also down it, so one thread passes through several.
        const col = ramp(colors, clamp((v - 0.06) * 1.04 + 0.42 * u * (1 - v) ** 2 - 0.1 * u * v + 0.03 * a));
        const back = smooth(0.3, -0.6, z) * 0.3, crease = (1 - smooth(0, 0.42, Math.abs(z))) * 0.42;
        const lift = clamp(back + crease + tone[i] * 0.09, 0, 0.7) * light, shade = 1 - 0.07 * smooth(1.1, 2.4, z) + tone[i] * 0.03;
        const f = (q: number) => Math.min(255, (q + (255 - q) * lift) * shade);
        grad.addColorStop(u, css([f(col[0]), f(col[1]), f(col[2])], edge));
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(X[row], Y[row]);
      for (let j = 1; j <= STEPS; j++) ctx.lineTo(X[row + j], Y[row + j]);
      for (let j = STEPS; j >= 0; j--) ctx.lineTo(X[next + j], Y[next + j]);
      ctx.fill();
      if (edge > 0.98) { ctx.strokeStyle = grad; ctx.stroke(); } // hides the seam between threads
    }
    ctx.drawImage(cover, 0, 0, w, h);
  };
};

/* ------------------------------ brush strokes ------------------------------ */

interface Whorl { x: number; y: number; r: number; spin: number }

/**
 * A painted sky: a dense bed of strokes laid along a flowing field (painted once), a share of them
 * drifting along their own path, glints running through the whorls, and turning rings around a
 * round light. The lightest colours are kept for the lights.
 */
const strokes: Painter = (w, h, scene) => {
  const { motion: m, ground } = scene;
  const rand = random(m.seed);
  const list = byLight(scene.colors);
  const [low] = list;
  const top = list[list.length - 1];
  // Lights: the colours that stand clear of the rest.
  const body = list.length > 3 ? list.slice(0, Math.max(3, Math.ceil(list.length * 0.72))) : list;
  const glow = list.length > body.length ? top : mix(top, "#ffffff", 0.5);
  const S = h * m.scale;
  const flip = Math.cos(((m.direction - 90) * Math.PI) / 180) < -0.2 ? -1 : 1;
  const px = (x: number) => (flip > 0 ? x : 1 - x) * w;
  const j = () => (rand() - 0.5) * 0.06;
  const orb = { x: px(0.84 + j() * 0.6), y: (0.27 + j()) * h, r: 0.115 * S };
  const whorls: Whorl[] = [
    { x: px(0.63 + j()), y: (0.36 + j()) * h, r: 0.3 * S, spin: 1 },
    { x: px(0.79 + j()), y: (0.75 + j()) * h, r: 0.27 * S, spin: -1 },
    { x: orb.x, y: orb.y, r: 0.3 * S, spin: 1 },
    { x: px(0.2 + j()), y: (0.86 + j()) * h, r: 0.24 * S, spin: -1 },
  ];
  /** Heading of the brush at a point: a level drift, bent into rings and drawn in by the whorls. */
  const heading = (x: number, y: number): [number, number] => {
    let vx = flip * 0.55, vy = 0.16 * Math.sin((x / w) * 5.1 + 0.6) + 0.1 * Math.sin((y / h) * 7.3);
    whorls.forEach((q, i) => {
      const dx = x - q.x, dy = y - q.y, d = Math.hypot(dx, dy) + 1e-3;
      const pull = 3.2 * Math.exp(-((d / q.r) ** 2) * 1.5);
      const inward = i === 2 ? 0 : 0.26;
      vx += pull * ((-dy / d) * q.spin - (dx / d) * inward);
      vy += pull * ((dx / d) * q.spin - (dy / d) * inward);
    });
    const n = Math.hypot(vx, vy) || 1;
    return [vx / n, vy / n];
  };
  /** Colour position 0..1: bright bands circle each whorl, calm water between them. */
  const tone = (x: number, y: number) => {
    let e = 0.3 + 0.16 * Math.sin((y / h) * 13 + Math.sin((x / w) * 6) * 1.6);
    whorls.forEach((q) => {
      const d = Math.hypot(x - q.x, y - q.y) / q.r;
      if (d < 1.7) e += 0.42 * Math.exp(-d * d * 0.9) * (0.55 + 0.45 * Math.sin(d * 11));
    });
    return clamp(e);
  };
  const path = (x: number, y: number, steps: number, step: number) => {
    const pts = [x, y];
    for (let i = 0; i < steps; i++) {
      const [dx, dy] = heading(x, y);
      x += dx * step; y += dy * step;
      pts.push(x, y);
    }
    return pts;
  };
  const draw = (ctx: CanvasRenderingContext2D, pts: number[], from = 0, to = pts.length / 2 - 1) => {
    const at = (k: number): [number, number] => {
      const i = Math.min(pts.length / 2 - 2, Math.floor(k)), f = k - i;
      return [pts[i * 2] + (pts[i * 2 + 2] - pts[i * 2]) * f, pts[i * 2 + 1] + (pts[i * 2 + 3] - pts[i * 2 + 1]) * f];
    };
    ctx.beginPath();
    ctx.moveTo(...at(from));
    for (let k = Math.floor(from) + 1; k < to; k++) ctx.lineTo(pts[k * 2], pts[k * 2 + 1]);
    ctx.lineTo(...at(to));
    ctx.stroke();
  };

  const bed = sheet(w, h);
  bed.ctx.fillStyle = mix(low, ground, 0.35);
  bed.ctx.fillRect(0, 0, w, h);
  bed.ctx.lineCap = "round";
  const gap = (0.034 - m.density * 0.012) * S;
  const live: Array<{ pts: number[]; color: string; width: number; o: number; k: number }> = [];
  const cells: Array<[number, number]> = [];
  for (let y = -gap; y < h + gap; y += gap) for (let x = -gap; x < w + gap; x += gap * 1.7) cells.push([x, y]);
  // Paint in a shuffled order so no direction of overlap shows.
  for (let i = cells.length - 1; i > 0; i--) { const k = Math.floor(rand() * (i + 1)); [cells[i], cells[k]] = [cells[k], cells[i]]; }
  cells.forEach(([cx, cy], i) => {
    const x = cx + (rand() - 0.5) * gap * 1.6, y = cy + (rand() - 0.5) * gap * 1.6;
    const color = css(ramp(body, clamp(tone(x, y) + (rand() - 0.5) * 0.34)));
    const width = gap * (0.42 + rand() * 0.38);
    const pts = path(x, y, 7, gap * (0.42 + rand() * 0.2));
    bed.ctx.strokeStyle = color;
    bed.ctx.lineWidth = width;
    draw(bed.ctx, pts);
    // One in nine keeps moving on top of the bed, away from the text.
    if (i % 9 === 0 && calm(scene.quiet, x / w, y / h) < 0.6 && Math.hypot(x - orb.x, y - orb.y) > orb.r * 1.5 && live.length < 260) live.push({ pts: path(x, y, 16, gap * 0.5), color: css(ramp(body, clamp(tone(x, y) + 0.12 + rand() * 0.2))), width, o: rand(), k: 2 + Math.floor(rand() * 3) });
  });

  // The round light, with a soft glow around it.
  const halo = bed.ctx.createRadialGradient(orb.x, orb.y, orb.r * 0.6, orb.x, orb.y, orb.r * 2.7);
  halo.addColorStop(0, rgba(glow, 0.34));
  halo.addColorStop(0.45, rgba(glow, 0.1));
  halo.addColorStop(1, rgba(glow, 0));
  bed.ctx.fillStyle = halo;
  bed.ctx.fillRect(0, 0, w, h);
  const face = bed.ctx.createRadialGradient(orb.x - orb.r * 0.3, orb.y - orb.r * 0.3, orb.r * 0.1, orb.x, orb.y, orb.r);
  face.addColorStop(0, mix(glow, "#ffffff", 0.45));
  face.addColorStop(1, mix(glow, body[Math.floor(body.length / 2)], 0.12));
  bed.ctx.fillStyle = face;
  bed.ctx.beginPath();
  bed.ctx.arc(orb.x, orb.y, orb.r, 0, TAU);
  bed.ctx.fill();
  // The same disc again, laid over whatever drifts past it.
  const disc = sheet(orb.r * 2.2, orb.r * 2.2), half = disc.canvas.width / 2;
  disc.ctx.beginPath();
  disc.ctx.arc(half, half, orb.r, 0, TAU);
  disc.ctx.clip();
  disc.ctx.drawImage(bed.canvas, half - orb.x, half - orb.y);

  const rings = [1.42, 1.86, 2.3].map((k, i) => ({ r: orb.r * k, n: 15 + i * 5, turns: (i % 2 ? -1 : 1) * (6 - i), a: [0.85, 0.5, 0.3][i], lw: orb.r * (0.13 - i * 0.022) }));
  const stars = Array.from({ length: 5 }, (_, i) => ({ x: px([0.56, 0.7, 0.96, 0.6, 0.46][i] + j()), y: ([0.12, 0.1, 0.56, 0.92, 0.2][i] + j() * 0.6) * h, r: (0.022 + rand() * 0.016) * S, o: rand(), k: 5 + Math.floor(rand() * 5) })).map((s) => ({
    ...s,
    dabs: Array.from({ length: 24 }, (_, i) => {
      const near = i / 24, r = s.r * (0.25 + near * 1.75 + rand() * 0.2);
      return { r, a: rand() * TAU, len: (s.r * (0.6 + rand() * 0.6)) / r, w: s.r * (0.5 - near * 0.18), o: 1 - near * 0.62, way: i % 2 ? 1 : -1, c: near < 0.34 || rand() > 0.55 ? glow : body[body.length - 1 - Math.floor(rand() * 2)] };
    }),
    tail: Array.from({ length: 3 }, (_, i) => path(s.x + s.r * (0.6 + i * 0.5), s.y + s.r * (i - 1) * 0.55, 7, s.r * 0.36)),
  }));
  const glints = Array.from({ length: Math.round(26 + m.density * 40) }, () => {
    const q = whorls[Math.floor(rand() * 2)], a = rand() * TAU, d = q.r * (0.25 + rand() * 0.95);
    return { pts: path(q.x + Math.cos(a) * d, q.y + Math.sin(a) * d, 22, gap * 0.55), o: rand(), k: 5 + Math.floor(rand() * 7), a: 0.25 + rand() * 0.5 };
  });
  const need = quietStrength(scene.inks, ground, [...list, glow]);
  const cover = veil(scene, Math.min(0.97, Math.max(need, 0.82)), ground, 0.24);

  return (ctx, phase) => {
    ctx.drawImage(bed.canvas, 0, 0, w, h);
    ctx.lineCap = "round";
    for (const s of live) {
      const t = (phase * s.k + s.o) % 1;
      ctx.globalAlpha = Math.sin(Math.PI * t);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      draw(ctx, s.pts, t * 9, t * 9 + 6);
    }
    ctx.strokeStyle = glow;
    for (const g of glints) {
      const t = (phase * g.k + g.o) % 1;
      ctx.globalAlpha = g.a * Math.sin(Math.PI * t) ** 2;
      ctx.lineWidth = gap * 0.26;
      draw(ctx, g.pts, t * 16, t * 16 + 4.5);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(disc.canvas, orb.x - half, orb.y - half);
    ctx.strokeStyle = glow;
    for (const q of rings) {
      ctx.lineWidth = q.lw;
      for (let i = 0; i < q.n; i++) {
        const a = TAU * (i / q.n + (phase * q.turns) / q.n);
        ctx.globalAlpha = q.a * (0.72 + 0.28 * turn(phase, 6, (i + phase * q.turns) / q.n));
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, q.r, a, a + (TAU / q.n) * 0.58);
        ctx.stroke();
      }
    }
    for (const s of stars) {
      const beat = 0.8 + 0.2 * turn(phase, s.k, s.o);
      for (const d of s.dabs) {
        const at = d.a + d.way * 0.35 * turn(phase, 2, s.o + d.a);
        ctx.globalAlpha = d.o * beat;
        ctx.strokeStyle = d.c;
        ctx.lineWidth = d.w;
        ctx.beginPath();
        ctx.arc(s.x, s.y, d.r, at, at + d.len);
        ctx.stroke();
      }
      ctx.lineWidth = s.r * 0.36;
      ctx.strokeStyle = glow;
      ctx.globalAlpha = 0.7 * beat;
      for (const t of s.tail) draw(ctx, t);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(cover, 0, 0, w, h);
  };
};

/* --------------------------------- streams --------------------------------- */

/** Fade lines out behind text on a transparent canvas. */
function hush(ctx: CanvasRenderingContext2D, cover: HTMLCanvasElement, w: number, h: number) {
  ctx.globalCompositeOperation = "destination-out";
  ctx.drawImage(cover, 0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
}

const streams: Painter = (w, h, scene) => {
  const { motion: m, ground } = scene;
  const rand = random(m.seed);
  const color = scene.colors[0];
  const line = isDark(ground) ? "#ffffff" : "#000000";
  const unit = h / 54; // 1 mm on a standard card
  const flip = Math.cos(((m.direction - 90) * Math.PI) / 180) < -0.2;
  const focus = (0.56 + (rand() - 0.5) * 0.06) * h, x0 = 0.3 * w, reach = w - x0;
  const N = Math.round(30 + m.density * 40);
  const threads = Array.from({ length: N }, (_, i) => {
    // Most of them rise from below, a few settle from above.
    const s = i / (N - 1), below = s > 0.22;
    const off = below ? ((s - 0.22) / 0.78) ** 1.25 * h * 0.95 * m.scale : -(((0.22 - s) / 0.22) ** 1.2) * h * 0.34 * m.scale;
    const far = Math.abs(off) / h;
    return { off, from: 0.02 + far * 0.3, to: 0.3 + far * 0.66, o: rand(), k: 2 + Math.floor(rand() * 2), len: (1.3 + rand() * 0.9) * unit };
  });
  const y = (t: (typeof threads)[number], u: number) => focus + t.off * (1 - smooth(t.from - 0.3, t.to, u)) ** 1.5;
  const fade = (u: number) => smooth(0, 0.22, u);
  const X = (u: number) => (flip ? w - (x0 + u * reach) : x0 + u * reach);
  const cover = veil(scene, 0.45, "#000000"), coverDash = veil(scene, 0.72, "#000000");

  const rest = sheet(w, h);
  const r = rest.ctx;
  r.lineCap = "round";
  r.lineWidth = Math.max(0.6, 0.075 * unit);
  for (const t of threads) {
    const g = r.createLinearGradient(X(0), 0, X(0.3), 0);
    g.addColorStop(0, rgba(line, 0));
    g.addColorStop(1, rgba(line, 0.15));
    r.strokeStyle = g;
    r.beginPath();
    for (let i = 0; i <= 60; i++) {
      if (i > 4 && Math.abs(y(t, i / 60) - focus) < 0.12 * unit) break;
      r[i ? "lineTo" : "moveTo"](X(i / 60), y(t, i / 60));
    }
    r.stroke();
  }
  const axis = r.createLinearGradient(X(0), 0, X(1), 0);
  axis.addColorStop(0, rgba(color, 0));
  axis.addColorStop(0.3, rgba(color, 0.16));
  axis.addColorStop(1, rgba(color, 0.22));
  r.strokeStyle = axis;
  r.lineWidth = Math.max(0.8, 0.1 * unit);
  r.beginPath();
  r.moveTo(X(0), focus);
  r.lineTo(X(1), focus);
  for (let i = 1; i < 14; i++) { r.moveTo(X(i / 14), focus); r.lineTo(X(i / 14), focus + (i % 2 ? 0.4 : 0.8) * unit); }
  r.stroke();
  hush(r, cover, w, h);

  const moving = sheet(w, h);
  return (ctx, phase) => {
    const c = moving.ctx;
    c.clearRect(0, 0, w, h);
    c.lineCap = "round";
    c.lineWidth = Math.max(1, 0.15 * unit);
    c.strokeStyle = color;
    for (const t of threads) for (let two = 0; two < 2; two++) {
      const u = (phase * t.k + t.o + two * 0.5) % 1, v = Math.min(1, u + t.len / reach);
      c.globalAlpha = fade(u) * (0.3 + 0.5 * u);
      c.beginPath();
      c.moveTo(X(u), y(t, u));
      c.lineTo(X(v), y(t, v));
      c.stroke();
    }
    c.globalAlpha = 1;
    hush(c, coverDash, w, h);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(rest.canvas, 0, 0, w, h);
    ctx.drawImage(moving.canvas, 0, 0, w, h);
  };
};

/* --------------------------------- particles --------------------------------- */

const particles: Painter = (w, h, scene) => {
  const { motion: m } = scene;
  const rand = random(m.seed);
  const unit = h / 54, a = ((m.direction - 90) * Math.PI) / 180;
  const pad = 2 * unit, W = w + pad * 2, H = h + pad * 2;
  const dots = Array.from({ length: Math.round(28 + m.density * 90) }, () => {
    const depth = rand();
    return { x: rand(), y: rand(), r: (0.2 + depth * depth * 0.42) * m.scale * unit, a: 0.45 + depth * 0.55, k: 3 + Math.floor(rand() * 6), o: rand(), sway: (0.4 + rand() * 1.2) * unit, c: scene.colors[Math.floor(rand() * scene.colors.length)], laps: depth > 0.6 ? 2 : 1 };
  });
  // Whole laps in both directions keep the loop closed.
  const lx = Math.round(Math.cos(a)), ly = Math.round(Math.sin(a));
  const cover = veil(scene, 0.8, "#000000");
  return (ctx, phase) => {
    ctx.clearRect(0, 0, w, h);
    for (const d of dots) {
      const x = ((((d.x + lx * d.laps * phase) % 1) + 1) % 1) * W - pad + d.sway * turn(phase, 2, d.o);
      const y = ((((d.y + ly * d.laps * phase) % 1) + 1) % 1) * H - pad + d.sway * turn(phase, 3, d.o + 0.2);
      ctx.globalAlpha = d.a * (0.65 + 0.35 * turn(phase, d.k * 2, d.o));
      ctx.fillStyle = d.c;
      ctx.beginPath();
      ctx.arc(x, y, d.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    hush(ctx, cover, w, h);
  };
};

/* ----------------------------------- waves ----------------------------------- */

const waves: Painter = (w, h, scene) => {
  const { motion: m } = scene;
  const rand = random(m.seed);
  const unit = h / 54, N = Math.round(4 + m.density * 10), way = Math.cos(((m.direction - 90) * Math.PI) / 180) < -0.2 ? 1 : -1;
  const rows = Array.from({ length: N }, (_, i) => ({
    y: (0.5 + (i / Math.max(1, N - 1)) * 0.42) * h, amp: (0.05 + rand() * 0.05) * h * m.scale,
    f: 1 + Math.floor(rand() * 2), o: i * 0.06 + rand() * 0.05, c: scene.colors[i % scene.colors.length], a: 0.35 + (i / N) * 0.45,
  }));
  const cover = veil(scene, 0.72, "#000000");
  return (ctx, phase) => {
    ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = Math.max(0.8, 0.2 * unit);
    for (const r of rows) {
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48;
        const y = r.y + r.amp * (Math.sin(TAU * (u * r.f + way * phase * r.f + r.o)) + 0.45 * Math.sin(TAU * (u * (r.f + 1) + way * phase * 2 + r.o * 2)));
        ctx[i ? "lineTo" : "moveTo"](u * w, y);
      }
      ctx.globalAlpha = r.a;
      ctx.strokeStyle = r.c;
      ctx.stroke();
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
      ctx.globalAlpha = 0.05;
      ctx.fillStyle = r.c;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    hush(ctx, cover, w, h);
  };
};

const PAINTERS: Partial<Record<BackgroundMotion["family"], Painter>> = { blend: field(false), blobs: field(true), ribbons, strokes, streams, particles, waves };

/** Prepares a scene for a canvas of w × h pixels. Null for families that are not drawn on a canvas. */
export function preparePainter(w: number, h: number, scene: Scene): Frame | null {
  return MOTION_FAMILIES[scene.motion.family].canvas ? PAINTERS[scene.motion.family]!(w, h, scene) : null;
}
