import { getFormat } from "@/lib/catalog";
import { customShapeBox, scalePath } from "@/lib/custom-shape";
import type { CardSpec } from "@/lib/types";

export interface CardGeometry {
  /** Physical size in mm, orientation applied. */
  wMm: number;
  hMm: number;
  /** viewBox size in tenths of a millimetre. */
  W: number;
  H: number;
  shape: "rect" | "circle" | "pill" | "notched" | "ticket" | "custom";
  portrait: boolean;
  /** SVG outline of the card in viewBox units. */
  path: string;
  /** Extra safe padding (mm) the silhouette needs, per axis. */
  padX: number;
  padY: number;
  /** Set on the part of a custom shape the front is laid out in (`textArea` in fit.ts): the whole card, and where on it that part starts, in mm. */
  card?: { geo: CardGeometry; x: number; y: number };
}

const n = (v: number) => Math.round(v * 100) / 100;

function roundedRect(W: number, H: number, r: number) {
  r = Math.max(0, Math.min(r, W / 2, H / 2));
  if (r === 0) return `M0 0H${W}V${H}H0Z`;
  return `M${n(r)} 0H${n(W - r)}A${n(r)} ${n(r)} 0 0 1 ${W} ${n(r)}V${n(H - r)}A${n(r)} ${n(r)} 0 0 1 ${n(W - r)} ${H}H${n(r)}A${n(r)} ${n(r)} 0 0 1 0 ${n(H - r)}V${n(r)}A${n(r)} ${n(r)} 0 0 1 ${n(r)} 0Z`;
}

export function cardGeometry(spec: CardSpec): CardGeometry {
  const f = getFormat(spec.format);
  const portrait = spec.orientation === "portrait" && f.shape !== "circle";
  const wMm = portrait ? f.heightMm : f.widthMm;
  const hMm = portrait ? f.widthMm : f.heightMm;
  const W = Math.round(wMm * 10);
  const H = Math.round(hMm * 10);
  const min = Math.min(W, H);
  const r = (spec.cornerRadiusMm ?? f.radiusMm) * 10;
  let shape: CardGeometry["shape"] = f.shape;
  // The drawn outline belongs to the Custom format; picking another format uses that silhouette.
  if (spec.customShape?.path && spec.format === "custom") shape = "custom";
  else if (shape === "custom") shape = "rect";

  let path: string;
  let padX = 0;
  let padY = 0;
  switch (shape) {
    case "circle":
      path = roundedRect(W, H, min / 2);
      padX = wMm * 0.13;
      padY = hMm * 0.13;
      break;
    case "pill":
      path = roundedRect(W, H, min / 2);
      if (portrait) padY = wMm * 0.22;
      else padX = hMm * 0.22;
      break;
    case "notched": {
      const c = Math.min(70, min * 0.16);
      path = `M${c} 0H${W - c}L${W} ${c}V${H - c}L${W - c} ${H}H${c}L0 ${H - c}V${c}Z`;
      padX = 1;
      padY = 1;
      break;
    }
    case "ticket": {
      const rr = Math.min(r || 20, min / 4);
      const b = n(min * 0.11);
      if (!portrait) {
        const m = H / 2;
        path = `M${rr} 0H${W - rr}A${rr} ${rr} 0 0 1 ${W} ${rr}V${m - b}A${b} ${b} 0 0 0 ${W} ${m + b}V${H - rr}A${rr} ${rr} 0 0 1 ${W - rr} ${H}H${rr}A${rr} ${rr} 0 0 1 0 ${H - rr}V${m + b}A${b} ${b} 0 0 0 0 ${m - b}V${rr}A${rr} ${rr} 0 0 1 ${rr} 0Z`;
        padX = (b / 10) * 0.75;
      } else {
        const m = W / 2;
        path = `M${rr} 0H${m - b}A${b} ${b} 0 0 0 ${m + b} 0H${W - rr}A${rr} ${rr} 0 0 1 ${W} ${rr}V${H - rr}A${rr} ${rr} 0 0 1 ${W - rr} ${H}H${m + b}A${b} ${b} 0 0 0 ${m - b} ${H}H${rr}A${rr} ${rr} 0 0 1 0 ${H - rr}V${rr}A${rr} ${rr} 0 0 1 ${rr} 0Z`;
        padY = (b / 10) * 0.75;
      }
      break;
    }
    case "custom": {
      const box = customShapeBox(spec.customShape!);
      path = scalePath(spec.customShape!.path, W / box.w, H / box.h);
      padX = wMm * 0.1;
      padY = hMm * 0.1;
      break;
    }
    default:
      path = roundedRect(W, H, r);
  }
  return { wMm, hMm, W, H, shape, portrait, path, padX, padY };
}

export const cardAspect = (spec: CardSpec) => {
  const g = cardGeometry(spec);
  return g.wMm / g.hMm;
};

/** Deterministic PRNG so textures are stable between server and client renders. */
export function seeded(seedText: string) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) {
    h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
