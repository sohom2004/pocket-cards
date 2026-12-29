/**
 * Small colour toolkit used by the generator (no deps).
 * All public helpers speak lowercase 6-digit hex ("#aabbcc").
 */

export interface RGB {
  r: number;
  g: number;
  b: number;
}
export interface HSL {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

const NAMED: Record<string, string> = {
  black: "#000000", white: "#ffffff", ivory: "#fffff0", beige: "#f5f5dc", cream: "#f3ecdc",
  champagne: "#d8c3a0", gold: "#c9a96a", brass: "#b5a642", bronze: "#a97142", copper: "#b87333",
  silver: "#c0c0c0", pearl: "#eae0d5", smoke: "#6b6b70", charcoal: "#2b2b2e", graphite: "#383838",
  slate: "#5a6670", stone: "#a8a196", sand: "#d6c7a8", taupe: "#8b7d6b", bone: "#e3dac9",
  oxblood: "#4a0f14", burgundy: "#5c1a24", wine: "#5a1e2b", maroon: "#5a1a1a", plum: "#5d3a5a",
  mauve: "#b392ac", rose: "#c89b9b", blush: "#e3c1bd", terracotta: "#b06a4e", clay: "#b6826b",
  rust: "#9a4a2e", sage: "#9caf88", olive: "#6b6b3a", moss: "#59604a", forest: "#25382b",
  teal: "#2f6b6b", petrol: "#1d3a40", navy: "#1b2538", midnight: "#12141c", ink: "#1b1a18",
  indigo: "#2e2a4f", lavender: "#c7bfd9", gray: "#808080", grey: "#808080", lightgray: "#d3d3d3",
  darkgray: "#3a3a3a", red: "#b04040", blue: "#3f5f8a", green: "#4f7a5a", orange: "#c07a45",
  yellow: "#cdb35a", purple: "#6a4a7a", pink: "#d4a5b0", brown: "#6b4a35", tan: "#c8ad8a",
  khaki: "#bdb38a", coral: "#d08070", salmon: "#d4917f", cyan: "#5f9ea0", turquoise: "#5e9c96",
  emerald: "#2f6650", jade: "#4f8a72", aqua: "#7fb3b0", lilac: "#b8a2c4", violet: "#6a5a8a",
  magenta: "#9a4a7a", crimson: "#8a2a35", scarlet: "#a33a2f", amber: "#c48f3a", mustard: "#b89a3a",
  chocolate: "#4a2f24", coffee: "#5a4030", espresso: "#2f1f18", obsidian: "#0b0b0d", onyx: "#111113",
  snow: "#fafafa", linen: "#f0ebe2", paper: "#f3efe7", chalk: "#eeeae3", steel: "#6f7a82", titanium: "#8a8d91",
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const to2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");

export function rgbToHex({ r, g, b }: RGB): string {
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

export function hexToRgb(hex: string): RGB {
  const h = hex.replace("#", "");
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

/** Parse "#rgb", "#rrggbb", "#rrggbbaa", "rgb()", "rgba()", "hsl()", or a colour name. Returns hex or null. */
export function parseColor(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^#?([0-9a-f]{3,4})$/);
  if (m) {
    const [r, g, b] = m[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  m = s.match(/^#?([0-9a-f]{6})([0-9a-f]{2})?$/);
  if (m) return `#${m[1]}`;
  m = s.match(/^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/);
  if (m) {
    const ch = (v: string) => (v.endsWith("%") ? (parseFloat(v) / 100) * 255 : parseFloat(v));
    return rgbToHex({ r: ch(m[1]), g: ch(m[2]), b: ch(m[3]) });
  }
  m = s.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/);
  if (m) return hslToHex({ h: parseFloat(m[1]), s: parseFloat(m[2]) / 100, l: parseFloat(m[3]) / 100 });
  const name = s.replace(/[\s_-]+/g, "");
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  // "deep navy", "warm gold" → last known word
  const words = s.split(/[\s_-]+/).reverse();
  for (const w of words) if (Object.hasOwn(NAMED, w)) return NAMED[w];
  return null;
}

export function hexToHsl(hex: string): HSL {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
  }
  return { h, s, l };
}

export function hslToHex({ h, s, l }: HSL): string {
  s = clamp01(s);
  l = clamp01(l);
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return rgbToHex({ r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 });
}

export function luminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const isDark = (hex: string) => luminance(hex) < 0.18;

export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex({ r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t, b: A.b + (B.b - A.b) * t });
}

/**
 * Move `fg` lightness away from `bg` until contrast ≥ min. Keeps hue/saturation,
 * so a champagne ink stays champagne-ish rather than flipping to white.
 */
export function ensureContrast(fg: string, bg: string, min: number): string {
  if (contrast(fg, bg) >= min) return fg;
  const hsl = hexToHsl(fg);
  const prefer = isDark(bg) ? 1 : -1;
  for (const dir of [prefer, -prefer]) {
    for (let i = 1; i <= 50; i++) {
      const cand = hslToHex({ ...hsl, l: hsl.l + dir * i * 0.02 });
      if (contrast(cand, bg) >= min) return cand;
    }
  }
  return contrast("#ffffff", bg) > contrast("#000000", bg) ? "#ffffff" : "#000000";
}

/** True for near-white, near-black and low-saturation greys (not useful as brand colours). */
export function isNeutral(hex: string): boolean {
  const { s, l } = hexToHsl(hex);
  return l > 0.93 || l < 0.07 || s < 0.12;
}

/**
 * Tame loud, generic hues (pure blue/green/orange/…) into refined tones while
 * preserving the hue family: lower saturation, avoid mid-bright "primary" lightness.
 */
export function refine(hex: string, maxSat = 0.45): string {
  const hsl = hexToHsl(hex);
  if (hsl.s <= maxSat) return hex;
  let l = hsl.l;
  if (l > 0.42 && l < 0.62) l = l < 0.52 ? 0.38 : 0.66;
  return hslToHex({ h: hsl.h, s: maxSat, l });
}

/** Rough perceptual distance in RGB space (0..441). */
export function distance(a: string, b: string): number {
  const A = hexToRgb(a), B = hexToRgb(b);
  return Math.sqrt((A.r - B.r) ** 2 + (A.g - B.g) ** 2 + (A.b - B.b) ** 2);
}
