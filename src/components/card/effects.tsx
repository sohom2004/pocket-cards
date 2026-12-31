/**
 * The still background effects of a card, drawn in layers under its text.
 *
 * Contents (line):
 *    27  L, Noise: one layer, film grain
 *    55  MESH: places of the soft colour spots
 *    58  Texture: a website's pattern over its gradient
 *    79  EffectLayers: one case per effect
 */
import type { CSSProperties, ReactNode } from "react";
import type { CardSpec } from "@/lib/types";
import { hexToRgb, isDark, mix, rgba } from "@/lib/client/color";
import { washPaint } from "./PhotoShade";
import { contourPaths, marbleVeins } from "./contours";
import { seeded, type CardGeometry } from "./shape";

interface FxProps {
  spec: CardSpec;
  geo: CardGeometry;
  uid: string;
  /** Where the logo / monogram sits, in % of the card — used by "halo". */
  anchor: { x: number; y: number };
  /** CSS mask that is transparent behind the text, for patterns that must not cross it. */
  textMask?: string;
}

const L = ({ className = "", style, children }: { className?: string; style?: CSSProperties; children?: ReactNode }) => (
  <div className={`pc-layer ${className}`} style={style}>
    {children}
  </div>
);

/** Resolution-independent noise: the filter lives in the card's own viewBox (0.1 mm units). */
function Noise({
  id, geo, freq, octaves = 2, color = "#ffffff", opacity = 0.2, blend = "overlay", seed = 3, gain = 1.3, bias = -0.3,
}: {
  id: string; geo: CardGeometry; freq: string | number; octaves?: number; color?: string; opacity?: number;
  blend?: CSSProperties["mixBlendMode"]; seed?: number; gain?: number; bias?: number;
}) {
  const [r, g, b] = hexToRgb(color).map((v) => (v / 255).toFixed(3));
  return (
    <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${geo.W} ${geo.H}`} preserveAspectRatio="none" style={{ opacity, mixBlendMode: blend }} aria-hidden>
      <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency={freq} numOctaves={octaves} seed={seed} />
        <feColorMatrix values={`0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} ${gain} 0 0 0 ${bias}`} />
      </filter>
      <rect width={geo.W} height={geo.H} filter={`url(#${id})`} />
    </svg>
  );
}

const mm = (v: number) => `calc(var(--mm) * ${v})`;

/** Blob centres and sizes for a mesh of up to five colours: colour gathers at the edges, away from the middle. */
const MESH: Array<[number, number, number, number]> = [[88, 10, 62, 84], [12, 4, 58, 72], [94, 94, 60, 80], [6, 98, 56, 70], [58, 46, 44, 58]];

/** A website's pattern over its own gradient: fine lines in the text colour that never cross the text. */
function Texture({ kind, id, geo, ink, dark, clear }: { kind: NonNullable<CardSpec["background"]["texture"]>; id: string; geo: CardGeometry; ink: string; dark: boolean; clear: CSSProperties }) {
  if (kind === "grain") return <Noise id={id} geo={geo} freq={1.1} color={dark ? "#ffffff" : "#000000"} opacity={dark ? 0.1 : 0.05} blend={dark ? "soft-light" : "multiply"} gain={1.6} bias={-0.45} />;
  const line = rgba(ink, dark ? 0.12 : 0.09);
  const { W, H } = geo;
  if (kind === "waves") {
    const rows = Array.from({ length: 7 }, (_, i) => { const y = H * (0.1 + i * 0.14); return `M0 ${y}C${W * 0.3} ${y - H * 0.12} ${W * 0.6} ${y + H * 0.12} ${W} ${y - H * 0.03}`; });
    return (
      <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" fill="none" stroke={line} strokeWidth={2} style={clear} aria-hidden>
        <path d={rows.join("")} />
      </svg>
    );
  }
  const rule = (turn: string) => `linear-gradient(${turn}${line} ${mm(0.12)}, transparent ${mm(0.12)})`;
  const step = kind === "dots" ? 2.4 : 6;
  return (
    <L style={clear}>
      <L style={{ backgroundImage: kind === "dots" ? `radial-gradient(circle, ${rgba(ink, 0.2)} ${mm(0.2)}, transparent ${mm(0.26)})` : kind === "lines" ? rule("90deg, ") : `${rule("")}, ${rule("90deg, ")}`, backgroundSize: `${mm(step)} ${mm(step)}` }} />
    </L>
  );
}

export function EffectLayers({ spec, geo, uid, anchor, textMask }: FxProps) {
  const p = spec.palette;
  const k = Math.max(0, Math.min(1, spec.background.intensity ?? 0.6));
  const dark = isDark(p.background);
  const accent2 = p.accent2 ?? mix(p.accent, p.background, 0.5);
  const lightInk = dark ? "#ffffff" : "#000000";
  const rand = seeded(`${spec.background.effect}:${spec.content.name}:${geo.W}x${geo.H}`);
  const base = `linear-gradient(140deg, ${p.background} 0%, ${p.surface} 100%)`;
  const { W, H } = geo;
  const fid = `${uid}-n`;

  // Colours of its own (a website's backdrop, a tuned gradient) replace the palette in gradients.
  // When the list is set at all, even empty, line patterns also clear the text.
  const own = (spec.background.colors ?? []).filter(Boolean).slice(0, 5);
  // Beside a colour panel the mesh gathers in the part of the card that is still visible.
  const meshX = (x: number) => (spec.layout === "split" && !geo.portrait ? 38 + x * 0.62 : x);
  const lineTone = own[0] && own[0] !== p.background ? own[0] : p.accent;
  const clear: CSSProperties = spec.background.colors && textMask ? { maskImage: textMask, WebkitMaskImage: textMask, maskSize: "100% 100%", WebkitMaskSize: "100% 100%" } : {};

  let layers: ReactNode = null;

  switch (spec.background.effect) {
    case "solid":
      layers = null;
      break;

    case "soft-gradient":
      layers = own.length ? (
        <L style={{ background: `linear-gradient(${spec.background.angle ?? 135}deg, ${(own.length > 1 ? own : [p.background, own[0]]).join(", ")})` }} />
      ) : <L style={{ background: `linear-gradient(135deg, ${p.background} 0%, ${mix(p.background, p.surface, 0.4 + k * 0.6)} 100%)` }} />;
      break;

    case "mesh":
      layers = own.length ? (
        <>
          <L style={{ background: p.background }} />
          <L style={{ opacity: 0.4 + k * 0.6, inset: "-8%", filter: `blur(${mm(3)})`, background: own.map((c, i) => `radial-gradient(${MESH[i][2]}% ${MESH[i][3]}% at ${meshX(MESH[i][0])}% ${MESH[i][1]}%, ${rgba(c, 0.95)}, ${rgba(c, 0.5)} 45%, transparent 100%)`).join(", ") }} />
        </>
      ) : (
        <>
          <L style={{ background: base }} />
          <L
            style={{
              opacity: 0.35 + k * 0.6,
              background: `radial-gradient(60% 80% at 12% 10%, ${rgba(p.accent, 0.55)}, transparent 62%), radial-gradient(55% 75% at 92% 88%, ${rgba(accent2, 0.7)}, transparent 60%), radial-gradient(45% 60% at 78% 12%, ${rgba(p.surface, 0.9)}, transparent 65%), radial-gradient(50% 70% at 22% 96%, ${rgba(mix(p.accent, p.background, 0.6), 0.8)}, transparent 62%)`,
              filter: `blur(${mm(3)})`,
              inset: "-8%",
            }}
          />
        </>
      );
      break;

    case "aurora":
      layers = (
        <>
          <L style={{ background: base }} />
          <L style={{ opacity: 0.25 + k * 0.6, ...(own.length ? { "--c-accent": own[0], "--c-accent2": own[1] ?? own[0] } : {}) } as CSSProperties}>
            <div className="pc-fx-aurora-a" />
            <div className="pc-fx-aurora-b" />
          </L>
          <L style={{ background: `linear-gradient(180deg, transparent 40%, ${rgba(p.background, 0.55)})` }} />
        </>
      );
      break;

    case "liquid-glass":
      layers = (
        <>
          <L style={{ background: base }} />
          <L style={{ inset: "-10%", filter: `blur(${mm(6)})`, opacity: 0.4 + k * 0.5, background: `radial-gradient(40% 55% at 22% 30%, ${rgba(p.accent, 0.8)}, transparent 70%), radial-gradient(45% 60% at 80% 76%, ${rgba(accent2, 0.9)}, transparent 70%)` }} />
          <L style={{ background: `linear-gradient(135deg, ${rgba(lightInk, 0.16)} 0%, ${rgba(lightInk, 0.03)} 38%, ${rgba(lightInk, 0.02)} 62%, ${rgba(lightInk, 0.1)} 100%)` }} />
          <L style={{ background: `linear-gradient(112deg, transparent 18%, ${rgba("#ffffff", 0.16)} 26%, transparent 34%, transparent 58%, ${rgba("#ffffff", 0.08)} 64%, transparent 72%)`, transform: "translateX(calc((var(--pc-px, 50) - 50) * 0.12%))" }} />
          <L style={{ boxShadow: `inset 0 ${mm(0.25)} 0 ${rgba("#ffffff", 0.35)}, inset 0 0 ${mm(5)} ${rgba("#ffffff", 0.07)}, inset 0 ${mm(-0.25)} 0 ${rgba("#000000", 0.25)}` }} />
          <Noise id={fid} geo={geo} freq={0.5} opacity={0.1} />
        </>
      );
      break;

    case "holographic":
      layers = (
        <>
          <L style={{ background: base }} />
          <L className="pc-fx-holo" style={{ opacity: 0.18 + k * 0.4 }} />
          <L className="pc-fx-holo-lines" style={{ opacity: 0.2 + k * 0.3 }} />
          <L className="pc-holo-sheen" />
        </>
      );
      break;

    case "shimmer":
      layers = (
        <>
          <L style={{ background: base }} />
          <L className="pc-fx-shimmer-sweep" style={{ opacity: 0.4 + k * 0.6 }} />
        </>
      );
      break;

    case "grain":
      layers = own.length ? (
        // Fine tooth, felt more than seen.
        <>
          <L style={{ background: own[0] }} />
          <Noise id={fid} geo={geo} freq={1.1} octaves={2} color={dark ? "#ffffff" : mix(p.ink, own[0], 0.4)} opacity={dark ? 0.05 + k * 0.1 : 0.02 + k * 0.03} blend={dark ? "soft-light" : "multiply"} gain={1.6} bias={dark ? -0.42 : -0.5} />
        </>
      ) : (
        <>
          <L style={{ background: `linear-gradient(150deg, ${p.surface} 0%, ${p.background} 60%, ${mix(p.background, accent2, 0.25)} 100%)` }} />
          <Noise id={fid} geo={geo} freq={dark ? 0.42 : 0.62} octaves={3} color={dark ? lightInk : mix(p.ink, p.background, 0.25)} opacity={dark ? 0.18 + k * 0.4 : 0.07 + k * 0.15} blend={dark ? "soft-light" : "multiply"} gain={1.6} bias={dark ? -0.42 : -0.5} />
        </>
      );
      break;

    case "paper":
      layers = own.length ? (
        // Smooth cotton stock: a breath of light across the sheet. Drawn fibres read as digital noise at card size.
        <L style={{ background: `linear-gradient(160deg, ${mix(own[0], "#ffffff", dark ? 0.03 : 0.22)} 0%, ${own[0]} 100%)` }} />
      ) : (
        <>
          <L style={{ background: `linear-gradient(160deg, ${mix(p.background, "#ffffff", dark ? 0.03 : 0.25)} 0%, ${p.background} 100%)` }} />
          <Noise id={fid} geo={geo} freq="0.02 0.16" octaves={4} color={dark ? "#ffffff" : "#5a4a36"} opacity={dark ? 0.1 + k * 0.28 : 0.06 + k * 0.14} blend={dark ? "soft-light" : "multiply"} gain={1.5} bias={-0.5} />
          <Noise id={`${fid}2`} geo={geo} freq={0.7} octaves={2} color={dark ? "#ffffff" : "#3b2f20"} opacity={dark ? 0.08 + k * 0.14 : 0.04 + k * 0.07} blend={dark ? "overlay" : "multiply"} seed={11} />
        </>
      );
      break;

    case "brushed-metal":
      layers = (
        <>
          <L style={{ background: `linear-gradient(180deg, ${mix(p.surface, "#ffffff", 0.1)} 0%, ${p.background} 48%, ${p.surface} 100%)` }} />
          <Noise id={fid} geo={geo} freq="0.0015 0.9" octaves={3} color={lightInk} opacity={0.2 + k * 0.4} blend="overlay" gain={2} bias={-0.6} />
          <L style={{ opacity: 0.5 + k * 0.4, mixBlendMode: "soft-light", background: `linear-gradient(100deg, transparent 20%, ${rgba("#ffffff", 0.5)} calc(38% + (var(--pc-px, 50) - 50) * 0.3%), transparent calc(58% + (var(--pc-px, 50) - 50) * 0.3%))` }} />
        </>
      );
      break;

    case "carbon": {
      // on light stock the weave is a soft tonal emboss, not black thread
      const a = dark ? rgba("#ffffff", 0.05 + k * 0.1) : rgba("#ffffff", 0.2 + k * 0.2);
      const b = dark ? rgba("#000000", 0.25 + k * 0.3) : rgba(p.ink, 0.045 + k * 0.06);
      layers = (
        <>
          <L style={{ background: p.background }} />
          <L
            style={{
              backgroundImage: `linear-gradient(27deg, ${b} 25%, transparent 25%), linear-gradient(207deg, ${b} 25%, transparent 25%), linear-gradient(27deg, ${a} 25%, transparent 25%), linear-gradient(207deg, ${a} 25%, transparent 25%)`,
              backgroundSize: `${mm(1.6)} ${mm(1.6)}`,
              backgroundPosition: `0 ${mm(0.4)}, ${mm(0.8)} 0, 0 ${mm(0.8)}, ${mm(0.8)} ${mm(0.4)}`,
            }}
          />
          <L style={{ background: `linear-gradient(115deg, ${rgba("#ffffff", dark ? 0.1 : 0.5)} 0%, transparent 40%, ${rgba("#000000", dark ? 0.3 : 0.06)} 100%)` }} />
        </>
      );
      break;
    }

    case "marble": {
      const veins = marbleVeins(`${spec.content.name}:${p.background}`, W, H);
      // light stone takes darker seams, dark stone takes pale ones
      // On new cards the veins are drawn clearly and the clouds held back: faint, both only look like smudges.
      const clean = own.length > 0;
      // A vein runs on under the text, only paler: cut off there, what is left of it is a stain.
      const under = "linear-gradient(rgba(0,0,0,0.3), rgba(0,0,0,0.3))";
      const veil: CSSProperties = clean && textMask ? { ...clear, maskImage: `${textMask}, ${under}`, WebkitMaskImage: `${textMask}, ${under}` } : clear;
      const veinTone = clean ? mix(p.muted, p.background, dark ? 0.25 : 0.05) : dark ? mix(p.muted, p.ink, 0.5) : mix(p.muted, p.background, 0.18);
      const cloud = dark ? mix(p.surface, "#ffffff", 0.08) : mix(p.surface, p.muted, 0.22);
      const [cr, cg, cb] = hexToRgb(cloud).map((v) => (v / 255).toFixed(3));
      layers = (
        <>
          <L style={{ background: `linear-gradient(135deg, ${mix(p.background, p.surface, 0.45)}, ${p.background} 55%, ${mix(p.background, p.surface, 0.25)})` }} />
          <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={veil} aria-hidden>
            <defs>
              {/* broad tonal clouds inside the stone */}
              <filter id={`${fid}2`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
                <feTurbulence type="fractalNoise" baseFrequency="0.0026 0.0042" numOctaves={3} seed={21} />
                <feColorMatrix values={`0 0 0 0 ${cr} 0 0 0 0 ${cg} 0 0 0 0 ${cb} 2.4 0 0 0 -1.05`} />
                <feGaussianBlur stdDeviation="6" />
              </filter>
              {/* warp the drawn seams so they wander like mineral veins, then bleed them softly into the stone */}
              <filter id={fid} filterUnits="userSpaceOnUse" x={-60} y={-60} width={W + 120} height={H + 120} colorInterpolationFilters="sRGB">
                <feTurbulence type="fractalNoise" baseFrequency="0.0034" numOctaves={2} seed={7} result="warp" />
                <feDisplacementMap in="SourceGraphic" in2="warp" scale={74} xChannelSelector="R" yChannelSelector="G" result="seams" />
                <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves={2} seed={3} result="fine" />
                <feDisplacementMap in="seams" in2="fine" scale={7} xChannelSelector="G" yChannelSelector="R" result="crisp" />
                <feGaussianBlur in="crisp" stdDeviation="9" result="bleed" />
                <feGaussianBlur in="crisp" stdDeviation="0.7" result="soft" />
                <feMerge><feMergeNode in="bleed" /><feMergeNode in="bleed" /><feMergeNode in="soft" /></feMerge>
              </filter>
            </defs>
            <rect width={W} height={H} filter={`url(#${fid}2)`} opacity={clean ? 0.3 : 0.35 + k * 0.5} />
            <g filter={`url(#${fid})`} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity={clean ? 1 : 0.4 + k * 0.5}>
              {veins.map((v, i) => (
                <path key={i} d={v.d} stroke={v.accent ? mix(veinTone, p.accent, 0.45) : veinTone} strokeWidth={clean ? v.w * 1.35 : v.w} strokeOpacity={clean ? Math.min(1, v.o * 1.3) : v.o} />
              ))}
            </g>
          </svg>
          <L style={{ background: `linear-gradient(120deg, ${rgba("#ffffff", dark ? 0.05 : 0.22)} 0%, transparent 42%, ${rgba("#000000", dark ? 0.16 : 0.04)} 100%)` }} />
        </>
      );
      break;
    }

    case "topographic": {
      const lines = contourPaths(`${spec.content.name}:${spec.format}`, W, H);
      layers = (
        <>
          <L style={{ background: base }} />
          <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" fill="none" stroke={lineTone} strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.3 + k * 0.5, ...clear }} aria-hidden>
            <path d={lines.minor} strokeWidth={1.5} strokeOpacity={0.62} />
            <path d={lines.major} strokeWidth={2.4} />
          </svg>
          {/* let the terrain fall away under the text block */}
          <L style={{ background: `radial-gradient(90% 100% at 22% 62%, ${rgba(p.background, 0.5)}, transparent 72%)` }} />
        </>
      );
      break;
    }

    case "grid": {
      const line = rgba(lineTone, 0.1 + k * 0.22);
      const major = rgba(lineTone, 0.16 + k * 0.3);
      layers = (
        <>
          <L style={{ background: base }} />
          <L style={clear}><L
            style={{
              backgroundImage: `linear-gradient(${major} ${mm(0.12)}, transparent ${mm(0.12)}), linear-gradient(90deg, ${major} ${mm(0.12)}, transparent ${mm(0.12)}), linear-gradient(${line} ${mm(0.08)}, transparent ${mm(0.08)}), linear-gradient(90deg, ${line} ${mm(0.08)}, transparent ${mm(0.08)})`,
              backgroundSize: `${mm(10)} ${mm(10)}, ${mm(10)} ${mm(10)}, ${mm(2)} ${mm(2)}, ${mm(2)} ${mm(2)}`,
              maskImage: "radial-gradient(120% 120% at 80% 20%, #000 30%, transparent 95%)",
              WebkitMaskImage: "radial-gradient(120% 120% at 80% 20%, #000 30%, transparent 95%)",
            }}
          /></L>
        </>
      );
      break;
    }

    case "dot-matrix":
      layers = (
        <>
          <L style={{ background: base }} />
          <L style={clear}><L
            style={{
              backgroundImage: `radial-gradient(circle, ${rgba(lineTone, 0.35 + k * 0.55)} ${mm(0.34)}, transparent ${mm(0.4)})`,
              backgroundSize: `${mm(1.7)} ${mm(1.7)}`,
              maskImage: "linear-gradient(115deg, transparent 20%, #000 100%)",
              WebkitMaskImage: "linear-gradient(115deg, transparent 20%, #000 100%)",
            }}
          /></L>
        </>
      );
      break;

    case "waves": {
      const rows = 5;
      const paths = Array.from({ length: rows }, (_, i) => {
        const y = H * (0.42 + i * 0.13);
        const amp = H * (0.05 + rand() * 0.06);
        const seg = W / 4;
        let d = `M0 ${y}`;
        for (let s = 0; s < 8; s++) d += ` q${seg / 2} ${s % 2 ? amp : -amp} ${seg} 0`;
        return d;
      });
      layers = (
        <>
          <L style={{ background: base }} />
          <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ opacity: 0.3 + k * 0.6, ...clear }} aria-hidden>
            {paths.map((d, i) => (
              <g key={i} className="pc-fx-wave" style={{ transformBox: "view-box" } as CSSProperties}>
                <path d={d} fill="none" stroke={i % 2 ? accent2 : lineTone} strokeWidth={2.2} strokeOpacity={0.35 + i * 0.12} />
                <path d={`${d} V${H} H0 Z`} fill={i % 2 ? accent2 : lineTone} fillOpacity={0.05} />
              </g>
            ))}
          </svg>
        </>
      );
      break;
    }

    case "circuit": {
      const step = 40;
      const traces: string[] = [];
      const pads: Array<[number, number]> = [];
      const count = 9;
      for (let i = 0; i < count; i++) {
        let x = Math.round((rand() * W) / step) * step;
        let y = Math.round((rand() * H) / step) * step;
        let d = `M${x} ${y}`;
        pads.push([x, y]);
        const segs = 3 + Math.floor(rand() * 3);
        let horizontal = rand() > 0.5;
        for (let s = 0; s < segs; s++) {
          const len = (2 + Math.floor(rand() * 5)) * step * (rand() > 0.5 ? 1 : -1);
          if (horizontal) x = Math.max(0, Math.min(W, x + len));
          else y = Math.max(0, Math.min(H, y + len));
          // 45° elbow
          d += ` L${x} ${y}`;
          horizontal = !horizontal;
        }
        pads.push([x, y]);
        traces.push(d);
      }
      layers = (
        <>
          <L style={{ background: base }} />
          <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" style={{ opacity: 0.3 + k * 0.6, ...clear }} aria-hidden>
            <g fill="none" stroke={accent2} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" opacity={0.75}>
              {traces.map((d, i) => <path key={i} d={d} />)}
            </g>
            <g fill="none" stroke={p.accent} strokeWidth={4} strokeLinecap="round">
              {traces.map((d, i) => <path key={i} d={d} className="pc-fx-pulse" style={{ animationDelay: `${-i * 0.9}s`, animationDuration: `${6 + (i % 4)}s` }} />)}
            </g>
            <g fill={p.background} stroke={p.accent} strokeWidth={3}>
              {pads.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={7} />)}
            </g>
          </svg>
          <L style={{ background: `radial-gradient(80% 90% at 30% 60%, ${rgba(p.background, 0.72)}, transparent 80%)` }} />
        </>
      );
      break;
    }

    case "starfield": {
      const stars = Array.from({ length: Math.round(40 + k * 70) }, () => ({ x: rand() * W, y: rand() * H, r: 1.2 + rand() * 2.6, o: 0.3 + rand() * 0.7, d: rand() * 5 }));
      layers = (
        <>
          <L style={{ background: `radial-gradient(120% 100% at 70% 0%, ${p.surface}, ${p.background} 70%)` }} />
          <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
            {stars.map((s, i) => (
              <g key={i} opacity={s.o}>
                <circle cx={s.x} cy={s.y} r={s.r} fill={i % 7 === 0 ? p.accent : p.ink} className={i % 3 === 0 ? "pc-fx-star" : undefined} style={i % 3 === 0 ? { animationDelay: `${-s.d}s`, animationDuration: `${3 + s.d}s` } : undefined} />
              </g>
            ))}
          </svg>
        </>
      );
      break;
    }

    case "bokeh": {
      const dots = Array.from({ length: 9 }, () => ({ x: rand() * 100, y: rand() * 100, s: 8 + rand() * 20, o: 0.12 + rand() * 0.3, d: rand() * 10 }));
      layers = (
        <>
          <L style={{ background: base }} />
          <L style={{ opacity: 0.4 + k * 0.6 }}>
            {dots.map((d, i) => (
              <div
                key={i}
                className="pc-fx-bokeh"
                style={{ left: `${d.x}%`, top: `${d.y}%`, width: mm(d.s), height: mm(d.s), marginLeft: mm(-d.s / 2), marginTop: mm(-d.s / 2), background: `radial-gradient(circle, ${rgba(i % 2 ? accent2 : p.accent, d.o)} 0%, ${rgba(i % 2 ? accent2 : p.accent, d.o * 0.7)} 60%, transparent 72%)`, animationDelay: `${-d.d}s`, animationDuration: `${12 + d.d}s` }}
              />
            ))}
          </L>
        </>
      );
      break;
    }

    case "image":
      layers = (
        <>
          <L style={{ background: base }} />
          {spec.background.imageUrl ? <L style={{ backgroundImage: `url("${spec.background.imageUrl}")`, backgroundSize: "cover", backgroundPosition: "center" }} /> : <L style={{ background: `radial-gradient(70% 90% at 75% 20%, ${rgba(p.accent, 0.35)}, transparent 70%)` }} />}
          <L style={{ background: washPaint(spec) }} />
        </>
      );
      break;

    /* ------------------------ Premium materials ------------------------ */

    case "titanium":
      layers = (
        <>
          <L style={{ background: `linear-gradient(172deg, ${mix(p.surface, "#ffffff", 0.14)} 0%, ${mix(p.background, p.surface, 0.6)} 34%, ${p.background} 70%, ${mix(p.surface, "#ffffff", 0.05)} 100%)` }} />
          <Noise id={fid} geo={geo} freq="0.0009 1.4" octaves={2} color={lightInk} opacity={0.16 + k * 0.3} blend="overlay" gain={2.2} bias={-0.75} />
          <Noise id={`${fid}2`} geo={geo} freq={1.1} octaves={1} color={lightInk} opacity={0.07} blend="overlay" seed={9} />
          <L className="pc-fx-sheen-slide" style={{ opacity: 0.35 + k * 0.45, background: `linear-gradient(96deg, transparent 0%, transparent 30%, ${rgba("#eef2f6", 0.5)} 46%, ${rgba("#ffffff", 0.75)} 50%, ${rgba("#eef2f6", 0.5)} 54%, transparent 70%, transparent 100%)` }} />
          <L style={{ boxShadow: `inset 0 ${mm(0.2)} 0 ${rgba("#ffffff", 0.3)}, inset 0 ${mm(-0.2)} 0 ${rgba("#000000", 0.35)}` }} />
        </>
      );
      break;

    case "anodized": {
      const tone = mix(p.surface, p.accent, 0.1 + k * 0.16);
      layers = (
        <>
          <L style={{ background: `linear-gradient(180deg, ${mix(tone, "#ffffff", 0.12)} 0%, ${tone} 42%, ${mix(tone, "#000000", 0.22)} 100%)` }} />
          <Noise id={fid} geo={geo} freq={1.25} octaves={2} color="#ffffff" opacity={0.2} blend="overlay" gain={1.8} bias={-0.55} />
          <Noise id={`${fid}2`} geo={geo} freq={0.9} octaves={1} color="#000000" opacity={0.16} blend="multiply" seed={14} gain={1.6} bias={-0.5} />
          <L style={{ mixBlendMode: "soft-light", opacity: 0.6, background: `radial-gradient(90% 60% at calc(var(--pc-px, 50) * 1%) -10%, ${rgba("#ffffff", 0.5)}, transparent 70%)` }} />
        </>
      );
      break;
    }

    case "ceramic":
      layers = (
        <>
          <L style={{ background: `radial-gradient(120% 140% at 30% 0%, ${mix(p.background, p.surface, 0.7)} 0%, ${p.background} 55%, ${mix(p.background, "#000000", 0.35)} 100%)` }} />
          <L className="pc-fx-band" style={{ opacity: 0.3 + k * 0.5, filter: `blur(${mm(1.6)})`, background: `linear-gradient(104deg, transparent 8%, ${rgba("#ffffff", 0.05)} 16%, ${rgba("#ffffff", 0.34)} 24%, ${rgba("#ffffff", 0.1)} 31%, transparent 40%, transparent 72%, ${rgba("#ffffff", 0.1)} 80%, transparent 88%)` }} />
          <L style={{ background: `linear-gradient(180deg, transparent 62%, ${rgba("#ffffff", 0.05)} 100%)`, boxShadow: `inset 0 ${mm(0.3)} ${mm(0.6)} ${rgba("#ffffff", 0.16)}, inset 0 ${mm(-1)} ${mm(3)} ${rgba("#000000", 0.4)}` }} />
        </>
      );
      break;

    case "sapphire":
      layers = (
        <>
          <L style={{ background: `linear-gradient(150deg, ${mix(p.surface, p.accent, 0.12)} 0%, ${p.background} 55%, ${mix(p.background, accent2, 0.2)} 100%)` }} />
          <L className="pc-fx-caustic" style={{ opacity: 0.25 + k * 0.5, inset: "-20%", filter: `blur(${mm(2.4)})`, background: `conic-gradient(from 40deg at 30% 40%, transparent 0 12%, ${rgba(p.accent, 0.55)} 16%, transparent 22% 48%, ${rgba("#ffffff", 0.3)} 52%, transparent 58% 80%, ${rgba(accent2, 0.5)} 86%, transparent 92%)` }} />
          {/* inner slab, refracted against tilt */}
          <L style={{ inset: mm(2.2), borderRadius: mm(1.4), transform: "translate(calc(var(--pc-ry, 0) * -0.035 * var(--mm)), calc(var(--pc-rx, 0) * 0.035 * var(--mm)))", background: `linear-gradient(135deg, ${rgba("#ffffff", 0.1)}, ${rgba("#ffffff", 0.015)} 40%, ${rgba("#ffffff", 0.06)})`, boxShadow: `inset 0 0 0 ${mm(0.12)} ${rgba("#ffffff", 0.2)}, inset ${mm(0.5)} ${mm(0.5)} ${mm(1.4)} ${rgba("#ffffff", 0.1)}, 0 0 ${mm(2.5)} ${rgba("#000000", 0.28)}` }} />
          <L style={{ mixBlendMode: "screen", background: `linear-gradient(calc(118deg + (var(--pc-px, 50) - 50) * 0.2deg), transparent 30%, ${rgba("#ffffff", 0.2)} calc(42% + (var(--pc-px, 50) - 50) * 0.3%), transparent calc(47% + (var(--pc-px, 50) - 50) * 0.3%), transparent 60%, ${rgba("#ffffff", 0.1)} calc(66% + (var(--pc-px, 50) - 50) * 0.3%), transparent calc(69% + (var(--pc-px, 50) - 50) * 0.3%))` }} />
          <L style={{ boxShadow: `inset 0 0 0 ${mm(0.5)} ${rgba("#ffffff", 0.07)}, inset ${mm(0.6)} ${mm(0.6)} ${mm(0.5)} ${rgba("#ffffff", 0.3)}, inset ${mm(-0.6)} ${mm(-0.6)} ${mm(0.6)} ${rgba("#000000", 0.4)}` }} />
        </>
      );
      break;

    case "pearl":
      layers = (
        <>
          <L style={{ background: `radial-gradient(130% 120% at 20% 10%, ${mix(p.surface, "#ffffff", dark ? 0.08 : 0.4)} 0%, ${p.background} 60%, ${p.surface} 100%)` }} />
          <L className="pc-fx-nacre" style={{ opacity: (dark ? 0.2 : 0.42) + k * 0.4 }} />
          <L style={{ opacity: 0.5, mixBlendMode: "soft-light", background: `radial-gradient(60% 80% at calc(var(--pc-px, 30) * 1%) calc(var(--pc-py, 20) * 1%), ${rgba("#ffffff", 0.7)}, transparent 70%)` }} />
          <Noise id={fid} geo={geo} freq={0.8} octaves={1} color={lightInk} opacity={0.05} />
        </>
      );
      break;

    case "silk":
      layers = (
        <>
          <L style={{ background: `linear-gradient(135deg, ${mix(p.surface, p.accent, 0.14)} 0%, ${p.background} 100%)` }} />
          <L className="pc-fx-silk-a" style={{ opacity: 0.4 + k * 0.5, filter: `blur(${mm(1.8)})`, background: `repeating-linear-gradient(118deg, transparent 0%, ${rgba(lightInk, dark ? 0.16 : 0.1)} 7%, transparent 13%, ${rgba("#000000", 0.2)} 21%, transparent 28%)` }} />
          <L className="pc-fx-silk-b" style={{ opacity: 0.3 + k * 0.4, filter: `blur(${mm(2.6)})`, mixBlendMode: "soft-light", background: `repeating-linear-gradient(74deg, transparent 0%, ${rgba(p.accent, 0.5)} 9%, transparent 19%, ${rgba("#000000", 0.25)} 30%, transparent 40%)` }} />
          <L style={{ mixBlendMode: "soft-light", opacity: 0.5, background: `linear-gradient(calc(100deg + (var(--pc-px, 50) - 50) * 0.3deg), transparent 30%, ${rgba("#ffffff", 0.45)} 50%, transparent 70%)` }} />
        </>
      );
      break;

    case "prism":
      layers = (
        <>
          <L style={{ background: `linear-gradient(160deg, ${p.surface} 0%, ${p.background} 55%)` }} />
          <L style={{ opacity: 0.25 + k * 0.3, background: `linear-gradient(calc(128deg + (var(--pc-px, 50) - 50) * 0.12deg), transparent calc(52% + (var(--pc-px, 50) - 50) * 0.22%), ${rgba("#ffffff", 0.1)} calc(70% + (var(--pc-px, 50) - 50) * 0.22%), transparent calc(70.2% + (var(--pc-px, 50) - 50) * 0.22%))` }} />
          <L className="pc-fx-prism" style={{ opacity: 0.28 + k * 0.4, filter: `blur(${mm(0.35)})` }} />
          <L className="pc-fx-prism pc-fx-prism-2" style={{ opacity: 0.18 + k * 0.25, filter: `blur(${mm(1.6)})` }} />
        </>
      );
      break;

    case "spotlight":
      layers = (
        <>
          {/* dark cards sink into shadow; light cards only dim a little so their ink stays readable */}
          <L style={{ background: dark ? mix(p.background, "#000000", 0.45) : mix(p.background, p.ink, 0.13) }} />
          <L className="pc-fx-spot" style={{ background: dark ? `radial-gradient(${mm(30)} circle at var(--sx) var(--sy), ${rgba(mix(p.surface, p.accent, 0.3), 0.5 + k * 0.5)}, ${rgba(p.surface, 0.5)} 45%, transparent 75%)` : `radial-gradient(${mm(34)} circle at var(--sx) var(--sy), ${rgba(mix(p.background, "#ffffff", 0.85), 0.75 + k * 0.25)}, ${rgba(mix(p.background, "#ffffff", 0.5), 0.5)} 45%, transparent 78%)` }} />
          <L
            className="pc-fx-spot"
            style={{
              backgroundImage: `radial-gradient(circle, ${rgba(p.accent, 0.8)} ${mm(0.16)}, transparent ${mm(0.2)})`,
              backgroundSize: `${mm(1.5)} ${mm(1.5)}`,
              maskImage: `radial-gradient(${mm(26)} circle at var(--sx) var(--sy), #000, transparent 72%)`,
              WebkitMaskImage: `radial-gradient(${mm(26)} circle at var(--sx) var(--sy), #000, transparent 72%)`,
              opacity: 0.35 + k * 0.5,
            }}
          />
          <Noise id={fid} geo={geo} freq={0.7} octaves={2} color="#ffffff" opacity={0.1} blend="overlay" />
        </>
      );
      break;

    case "liquid-metal":
      layers = (
        <>
          <L style={{ background: p.background }} />
          <L style={{ filter: `blur(${mm(2.6)}) contrast(${1.5 + k * 0.9}) brightness(1.05)`, inset: "-12%" }}>
            <L className="pc-fx-metal-a" style={{ inset: "-30%", background: `radial-gradient(34% 40% at 30% 35%, ${mix(p.accent, "#ffffff", 0.55)} 0%, transparent 70%), radial-gradient(40% 46% at 72% 64%, ${accent2} 0%, transparent 72%), radial-gradient(30% 30% at 62% 22%, ${mix(p.surface, "#ffffff", 0.35)} 0%, transparent 70%)` }} />
            <L className="pc-fx-metal-b" style={{ inset: "-30%", mixBlendMode: dark ? "screen" : "multiply", background: `conic-gradient(from 0deg at 50% 50%, ${p.background}, ${mix(p.accent, "#ffffff", 0.3)} 14%, ${p.background} 28%, ${mix(p.surface, "#ffffff", 0.25)} 46%, ${p.background} 60%, ${accent2} 78%, ${p.background})` }} />
          </L>
          <L style={{ background: `linear-gradient(180deg, ${rgba(p.background, 0.1)} 0%, ${rgba(p.background, 0.55)} 100%)` }} />
          <L style={{ mixBlendMode: "soft-light", background: `linear-gradient(calc(105deg + (var(--pc-px, 50) - 50) * 0.3deg), transparent 34%, ${rgba("#ffffff", 0.55)} 50%, transparent 66%)` }} />
        </>
      );
      break;

    case "frosted-layers": {
      const pane = (inset: string, depth: number, o: number, r: number): CSSProperties => ({
        inset,
        borderRadius: mm(r),
        transform: `translate(calc(var(--pc-ry, 0) * ${depth} * var(--mm)), calc(var(--pc-rx, 0) * ${-depth} * var(--mm)))`,
        background: `linear-gradient(140deg, ${rgba(lightInk, o)} 0%, ${rgba(lightInk, o * 0.25)} 100%)`,
        boxShadow: `inset 0 ${mm(0.15)} 0 ${rgba("#ffffff", 0.28)}, inset 0 0 0 ${mm(0.08)} ${rgba("#ffffff", 0.1)}, 0 ${mm(1.2)} ${mm(3)} ${rgba("#000000", 0.22)}`,
        transition: "transform 0.2s",
      });
      layers = (
        <>
          <L style={{ background: base }} />
          <L style={{ inset: "-10%", filter: `blur(${mm(5)})`, opacity: 0.4 + k * 0.6, background: `radial-gradient(36% 50% at 26% 34%, ${rgba(p.accent, 0.85)}, transparent 70%), radial-gradient(40% 55% at 78% 72%, ${rgba(accent2, 0.9)}, transparent 70%)` }} />
          <L style={pane("18% -6% -10% 46%", 0.02, 0.09, 3)} />
          <L style={pane("-8% 38% 34% -6%", 0.045, 0.1, 3)} />
          <L style={pane("30% 16% 12% 24%", 0.075, 0.12, 2.4)} />
          <Noise id={fid} geo={geo} freq={0.6} octaves={2} color={lightInk} opacity={0.09} />
        </>
      );
      break;
    }

    case "ripple": {
      // Rings spread from a corner (away from where text sits) in an accent → accent2 gradient.
      const cx = W * 0.86, cy = H * 0.84;
      const maxR = Math.hypot(W, H) * 0.95;
      const rings = 11;
      const gid = `${uid}-rip`;
      layers = (
        <>
          <L style={{ background: base }} />
          <L style={{ opacity: 0.35 + k * 0.5, background: `radial-gradient(70% 90% at 86% 84%, ${rgba(p.accent, 0.42)}, ${rgba(accent2, 0.22)} 45%, transparent 75%)` }} />
          <svg className="pc-layer" width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" style={{ opacity: 0.3 + k * 0.65 }} aria-hidden>
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor={accent2} />
                <stop offset="1" stopColor={p.accent} />
              </linearGradient>
            </defs>
            {Array.from({ length: rings }, (_, i) => {
              const t = (i + 1) / rings;
              const r = maxR * Math.pow(t, 1.35);
              return <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={`url(#${gid})`} strokeWidth={1.4 + (1 - t) * 3.2} strokeOpacity={0.85 - t * 0.6} />;
            })}
          </svg>
        </>
      );
      break;
    }

    case "halo":
      layers = (
        <>
          <L style={{ background: `radial-gradient(90% 110% at ${anchor.x}% ${anchor.y}%, ${p.surface} 0%, ${p.background} 62%, ${mix(p.background, "#000000", dark ? 0.3 : 0.1)} 100%)` }} />
          {/* the ring itself is drawn by CardRenderer around the actual logo / monogram */}
          <L style={{ opacity: 0.25 + k * 0.45, background: `radial-gradient(${mm(34)} circle at ${anchor.x}% ${anchor.y}%, ${rgba(p.accent, 0.3)}, ${rgba(accent2, 0.12)} 45%, transparent 75%)` }} />
        </>
      );
      break;

    default:
      layers = <L style={{ background: base }} />;
  }

  const { texture, effect } = spec.background;
  const over = texture && (effect === "soft-gradient" || effect === "mesh") ? <Texture kind={texture} id={`${uid}-t`} geo={geo} ink={p.ink} dark={dark} clear={clear} /> : null;

  const overlay =
    spec.background.effect !== "image" && spec.background.imageUrl && (spec.background.imageOpacity ?? 0) > 0 ? (
      <L style={{ backgroundImage: `url("${spec.background.imageUrl}")`, backgroundSize: "cover", backgroundPosition: "center", opacity: spec.background.imageOpacity, mixBlendMode: dark ? "screen" : "multiply" }} />
    ) : null;

  return (
    <>
      {layers}
      {over}
      {overlay}
    </>
  );
}
