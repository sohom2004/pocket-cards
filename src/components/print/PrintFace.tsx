"use client";

import { useId, type CSSProperties } from "react";
import { getFont, getTypography } from "@/lib/catalog";
import { Motif } from "@/components/card/motifs";
import { useLogoInk } from "@/lib/client/use-logo-ink";
import { MIN_LINE, toPrint, type PrintImage } from "@/lib/print-spec";
import { scopeIds } from "@/lib/scope-ids";
import type { CardSpec } from "@/lib/types";

const FALLBACK: Record<string, string> = { sans: "ui-sans-serif, system-ui, sans-serif", display: "ui-sans-serif, system-ui, sans-serif", serif: "ui-serif, Georgia, serif", mono: "ui-monospace, monospace" };
const ALIGN = { left: "xMin", center: "xMid", right: "xMax" } as const;

interface Props {
  spec: CardSpec;
  slug?: string;
  side?: "front" | "back";
  /** Millimetres printed past the cut line (straight-edged cards). */
  bleedMm?: number;
  className?: string;
  style?: CSSProperties;
}

/** The print-friendly card, one flat SVG in millimetres. It fills the width it is given. */
export function PrintFace({ spec, slug, side = "front", bleedMm = 0, className, style }: Props) {
  const uid = `pf${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const m = toPrint(spec, side, useLogoInk(spec.content.logoUrl));
  const type = getTypography(spec.typography);
  const family = (id: "display" | "body") => { const f = getFont(type[id]); return `var(${f.cssVar}), ${FALLBACK[f.category]}`; };
  const b = m.straight ? Math.max(0, bleedMm) : 0;
  const clips = m.shapes.flatMap((s) => (s.clip ? [s.clip] : []));
  const keys = [...new Set(clips.map((c) => JSON.stringify(c)))];
  /** Whatever touches the cut line runs on into the bleed. */
  const out = (r: { x: number; y: number; w: number; h: number }) => {
    const x = r.x <= 0.01 ? -b : r.x, y = r.y <= 0.01 ? -b : r.y;
    return { x, y, width: (r.x + r.w >= m.w - 0.01 ? m.w + b : r.x + r.w) - x, height: (r.y + r.h >= m.h - 0.01 ? m.h + b : r.y + r.h) - y };
  };
  const block = (d: string) => { const q = d.match(/^M(-?[\d.]+) (-?[\d.]+)h([\d.]+)v([\d.]+)h-[\d.]+z$/); return q ? out({ x: +q[1], y: +q[2], w: +q[3], h: +q[4] }) : null; };

  const spot = (r: PrintImage["box"]) => ({ x: r.x, y: r.y, width: r.w, height: r.h });
  const placed = (im: PrintImage) => ({ href: im.href, ...spot(im.whole ?? im.box), preserveAspectRatio: im.whole ? "none" : `${ALIGN[im.align]}YMid ${im.fit === "cover" ? "slice" : "meet"}` });

  return (
    <svg
      viewBox={`${-b} ${-b} ${m.w + 2 * b} ${m.h + 2 * b}`}
      className={className}
      style={{ display: "block", width: "100%", height: "auto", ...style }}
      role="img"
      aria-label={`${spec.content.name}, print version, ${side}`}
      data-print-face={side}
    >
      <defs>
        <clipPath id={`${uid}-card`}>{b > 0 ? <rect x={-b} y={-b} width={m.w + 2 * b} height={m.h + 2 * b} /> : <path d={m.outline} transform="scale(0.1)" />}</clipPath>
        {keys.map((k, i) => <clipPath key={k} id={`${uid}-c${i}`}><rect {...out(JSON.parse(k))} /></clipPath>)}
        {m.images.map((im, i) => im.round && <clipPath key={i} id={`${uid}-r${i}`}><circle cx={im.box.x + im.box.w / 2} cy={im.box.y + im.box.h / 2} r={im.box.w / 2} /></clipPath>)}
        {m.images.map((im, i) => im.kind === "logo" && im.whole && <clipPath key={i} id={`${uid}-w${i}`}><rect {...spot(im.box)} /></clipPath>)}
        {m.images.map((im, i) => im.pixels && (
          // Few pixels enlarged this much show soft steps: blend them, then cut the edge sharp again.
          <filter key={i} id={`${uid}-f${i}`} x="0" y="0" width="1" height="1" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation={(0.75 / im.pixels) * im.box.w} />
            <feComponentTransfer><feFuncA type="linear" slope="12" intercept="-5.5" /></feComponentTransfer>
          </filter>
        ))}
        {m.images.map((im, i) => im.shadow && <filter key={i} id={`${uid}-f${i}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncA type="linear" slope="2.4" intercept="-1.4" /></feComponentTransfer></filter>)}
        {b > 0 && m.texts.some((t) => t.role === "word") && <clipPath id={`${uid}-foot`}><rect x={-b} y={m.h} width={m.w + 2 * b} height={b} /></clipPath>}
        {m.images.map((im, i) => im.paint && <mask key={i} id={`${uid}-p${i}`} maskUnits="userSpaceOnUse" {...spot(im.box)} style={{ maskType: "alpha" }}><image {...placed(im)} /></mask>)}
      </defs>
      <g clipPath={`url(#${uid}-card)`}>
        <rect x={-b} y={-b} width={m.w + 2 * b} height={m.h + 2 * b} fill={m.paper} />
        {m.images.map((im, i) => im.kind === "photo" && <g key={i}><image href={im.href} {...out(im.box)} preserveAspectRatio="xMidYMid slice" />{im.wash && <rect {...out(im.box)} fill={im.wash.color} fillOpacity={im.wash.opacity} />}</g>)}
        {m.shapes.map((s, i) => {
          const rect = s.fill && !s.clip ? block(s.d) : null;
          if (rect) return <rect key={i} {...rect} fill={s.fill} />;
          const cover = s.d === m.outline;
          return (
            <g key={i} clipPath={s.clip ? `url(#${uid}-c${keys.indexOf(JSON.stringify(s.clip))})` : undefined}>
              <path d={s.d} fill={s.fill ?? "none"} stroke={s.stroke} strokeWidth={s.stroke ? (cover ? s.width! * 10 : s.width) : undefined} strokeLinecap="round" transform={cover ? "scale(0.1)" : undefined} />
            </g>
          );
        })}
        {m.drawing && (
          <g transform={m.drawing.mirror ? `translate(${2 * m.drawing.box.x + m.drawing.box.w} 0) scale(-1 1)` : undefined}>
            <svg {...spot(m.drawing.box)}>
              <Motif {...m.drawing} mirror={false} w={m.drawing.box.w} h={m.drawing.box.h} least={MIN_LINE} />
            </svg>
          </g>
        )}
        {m.art && <g transform={`scale(${m.w / m.art.box.w} ${m.h / m.art.box.h})`} dangerouslySetInnerHTML={{ __html: scopeIds(m.art.markup, `${uid}-art-`) }} />}
        {m.images.map((im, i) => im.kind !== "photo" && (im.paint
          ? <g key={i} filter={im.pixels ? `url(#${uid}-f${i})` : undefined}><rect {...spot(im.box)} fill={im.paint} mask={`url(#${uid}-p${i})`} /></g>
          : <image key={i} {...placed(im)} filter={im.shadow ? `url(#${uid}-f${i})` : undefined} clipPath={im.round ? `url(#${uid}-r${i})` : im.whole ? `url(#${uid}-w${i})` : undefined} />))}
        {m.qr && (
          <>
            <rect x={m.qr.box.x} y={m.qr.box.y} width={m.qr.box.w} height={m.qr.box.h} fill="#ffffff" />
            {slug
              ? <image href={`/api/share/${encodeURIComponent(slug)}/qr?format=svg`} x={m.qr.code.x} y={m.qr.code.y} width={m.qr.code.w} height={m.qr.code.h} />
              : <rect x={m.qr.code.x} y={m.qr.code.y} width={m.qr.code.w} height={m.qr.code.h} fill="none" stroke="#0b0b0d" strokeWidth={0.4} strokeDasharray="1.2 1" />}
          </>
        )}
        {m.texts.map((t, i) => {
          const line = <text key={i} x={t.x} y={t.y} textAnchor={t.anchor} fill={t.color} style={{ fontFamily: family(t.font), fontSize: `${t.size}px`, fontWeight: t.weight, letterSpacing: `${t.tracking}em` }}>{t.text}</text>;
          if (t.role !== "word" || !b) return line;
          // Letters cut by the card's edge end just below it: in the bleed they are drawn out, so a cut a little off shows no end.
          const pull = Math.max(1, (b + 0.5) / (t.y - m.h));
          return [line, <g key={`${i}b`} clipPath={`url(#${uid}-foot)`}><g transform={`translate(0 ${m.h * (1 - pull)}) scale(1 ${pull})`}>{line}</g></g>];
        })}
      </g>
    </svg>
  );
}
