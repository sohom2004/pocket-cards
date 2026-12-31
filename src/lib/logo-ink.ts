/** What a logo is made of, measured from its pixels: enough to decide on which colour it can be printed. */
export interface LogoInk {
  /** The one colour of the mark, when it has only one. Only such a mark may be repainted. */
  mono?: string;
  /** It brings its own background (no see-through edge). */
  opaque: boolean;
  /** Main colours with their share of the visible pixels. */
  colors: Array<{ hex: string; share: number }>;
  /** Visible part of the picture, as fractions of it. */
  box: { x: number; y: number; w: number; h: number };
  /** Width / height of the whole picture. */
  ratio: number;
}

/** `data` is RGBA. Null when nothing can be seen. */
export function logoInk(data: ArrayLike<number>, w: number, h: number): LogoInk | null {
  const groups: Array<{ n: number; r: number; g: number; b: number }> = [];
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  let seen = 0, edge = 0, solidEdge = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, a = data[i + 3];
    if (!x || !y || x === w - 1 || y === h - 1) { edge++; if (a > 200) solidEdge++; }
    if (a > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (a < 160) continue; // soft edges fade towards nothing and say little about the colour
    seen++;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const hit = groups.find((q) => Math.abs(q.r / q.n - r) + Math.abs(q.g / q.n - g) + Math.abs(q.b / q.n - b) < 72);
    if (hit) { hit.n++; hit.r += r; hit.g += g; hit.b += b; } else if (groups.length < 24) groups.push({ n: 1, r, g, b });
  }
  if (!seen) return null;
  const part = (v: number, n: number) => Math.round(v / n).toString(16).padStart(2, "0");
  const colors = groups.sort((a, b) => b.n - a.n).slice(0, 6).map((q) => ({ hex: `#${part(q.r, q.n)}${part(q.g, q.n)}${part(q.b, q.n)}`, share: q.n / seen }));
  const opaque = solidEdge > edge * 0.8;
  return { opaque, colors, box: { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }, ratio: w / h, ...(!opaque && colors[0].share > 0.965 ? { mono: colors[0].hex } : {}) };
}
