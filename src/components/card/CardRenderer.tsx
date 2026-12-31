/**
 * Draws a card's two sides from its spec. Sizes and line breaks come from the plan in fit.ts;
 * older saved cards are drawn by FrontLegacy.tsx.
 *
 * Contents (line):
 *    72  Zones and masks
 *   131  CardRenderer: card body, layers, clip
 *   250  Front: text, contacts, logo
 *   420  Front: layouts
 *   748  GiantMark
 *   780  Back
 */
import { Fragment, useId, type CSSProperties, type ReactNode } from "react";
import { getFont, getTypography } from "@/lib/catalog";
import type { CardSpec } from "@/lib/types";
import { contrast, isDark, isNeutral, mix, rgba } from "@/lib/client/color";
import { EffectLayers } from "./effects";
import { scopeIds } from "@/lib/scope-ids";
import { breakParts, emblemRatio, isMeasured, logoMark, MIN_NAME_MM, MIN_ROLE_MM, MIN_TEXT_MM, MARQUEE, monogram, planFront, stripUrl, textWidth, type Box, type FrontPlan, type Rect, type Tier } from "./fit";
import { FrontLegacy } from "./FrontLegacy";
import { discInk, giantInk, graphicInks, onAccentInk, panelInks, secondInk, wordInk, wordmarkFace, type WordmarkFace } from "./inks";
import { Motif } from "./motifs";
import { MotionLayer } from "./motion/MotionLayer";
import { foilOnPicture, markGlow, onPhoto, PhotoShade, wordPalette } from "./PhotoShade";
import { giantBox, placeFront } from "./place";
import { cardGeometry, seeded, type CardGeometry } from "./shape";
import { customShapeBox } from "@/lib/custom-shape";

export interface CardRendererProps {
  spec: CardSpec;
  /** Share slug — enables the real QR code on the back. */
  slug?: string;
  /** Render pointer-driven light layers (driven by CSS variables from Card3D). */
  interactive?: boolean;
  side?: "front" | "back";
  /** Freeze animated effects on a representative frame (print, thumbnails). */
  still?: boolean;
  /** Print bleed in mm. The background extends past the trim; the silhouette clip is dropped. */
  bleedMm?: number;
  /** Drop shadow under the card. */
  shadow?: boolean;
  className?: string;
  style?: CSSProperties;
}

const FALLBACK: Record<string, string> = {
  sans: "ui-sans-serif, system-ui, sans-serif",
  display: "ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, Georgia, serif",
  mono: "ui-monospace, monospace",
};

const GLARE: Record<string, number> = {
  matte: 0.28, gloss: 0.95, foil: 0.6, emboss: 0.42, "glass-edge": 0.72, "soft-touch": 0.12, "spot-gloss": 0.2, chamfer: 0.62,
};

export const mm = (v: number) => `calc(var(--mm) * ${Math.round(v * 100) / 100})`;

export function initials(name: string, company?: string) {
  const src = (name || company || "").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Where each layout puts its text, as [x, y, w, h] in % of the card. Custom-shape artwork is
 * faded to a faint tint inside these boxes (feathered), so it decorates the edges and empty
 * areas but can never sit on top of the name or contact details.
 */
const TEXT_ZONES: Record<string, Array<[number, number, number, number]>> = {
  centered: [[10, 14, 80, 72]],
  badge: [[14, 8, 72, 84]],
  split: [[37, 8, 60, 84], [8, 26, 22, 48]],
  stacked: [[3, 46, 84, 51], [44, 3, 54, 38], [3, 3, 36, 20]],
  sidebar: [[15, 5, 82, 90], [2, 4, 10, 22]],
  classic: [[3, 3, 74, 94]],
  monogram: [[3, 5, 56, 90]],
  corner: [[3, 3, 64, 40], [40, 62, 57, 35]],
  band: [[3, 3, 80, 94]],
  frame: [[10, 8, 80, 84]],
  ledger: [[3, 3, 94, 94]],
  headline: [[3, 3, 94, 94]],
  figure: [[3, 3, 62, 94]],
  marquee: [[3, 3, 94, 94]],
};
const PORTRAIT_ZONES: Array<[number, number, number, number]> = [[6, 26, 88, 71], [6, 3, 50, 22]];

/** Layouts whose text all starts at the left edge: a pattern begins where the longest line ends. */
const LEFT_ALIGNED = new Set(["classic", "sidebar", "band"]);

function artMask(layout: string, portrait: boolean, reach?: number): string {
  let zones = portrait ? PORTRAIT_ZONES : TEXT_ZONES[layout] ?? [[8, 10, 84, 80]];
  if (reach && !portrait) {
    const w = Math.max(50, Math.min(100, reach));
    if (LEFT_ALIGNED.has(layout)) zones = [[0, 0, w, 100]];
    else if (layout === "stacked") zones = [[0, 30, w, 70], [0, 0, 100, 42]];
    else if (layout === "headline") zones = [[0, 0, 100, 100]];
  }
  // Alpha mask: artwork visible around the edges, gone behind text, with a wide soft falloff so
  // nothing reads as a cut-out block.
  const rects = zones.map(([x, y, w, h]) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='8' fill='black'/>`).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><defs><filter id='f' x='-30%' y='-30%' width='160%' height='160%'><feGaussianBlur stdDeviation='4.5'/></filter><mask id='m'><rect width='100' height='100' fill='white'/><g filter='url(%23f)'>${rects}</g></mask></defs><rect width='100' height='100' fill='white' mask='url(%23m)'/></svg>`;
  return `url("data:image/svg+xml,${svg.replace(/"/g, "'").replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
}

/** How far across the card (in %) left-aligned text runs, so a pattern can stop short of it. */
function textReach(spec: CardSpec, geo: CardGeometry): number {
  const plan = planFront(spec, geo), { area } = plan;
  const font = getTypography(spec.typography);
  const widest = Math.max(
    textWidth(spec.content.name, { font: font.display, size: plan.name }),
    plan.lead ? textWidth(plan.lead.text, { font: font.body, size: plan.lead.size }) : 0,
    ...plan.contacts.map((t) => textWidth(t, { font: font.body, size: plan.contactSize })),
    ...plan.role.map((t) => textWidth(t, { font: font.body, size: plan.roleSize, upper: font.uppercaseLabels, tracking: 0.14 })),
  );
  return (((area.card?.x ?? 0) + plan.padX + Math.min(widest, area.wMm - plan.padX * 2)) / geo.wMm) * 100 + 5;
}

/** Rough position of the logo / monogram for a layout, in % — where the "halo" effect pools its light. */
function haloAnchor(layout: string, portrait: boolean) {
  const map: Record<string, [number, number]> = {
    classic: [13, 20], centered: [50, 30], split: portrait ? [50, 18] : [18, 50], corner: [82, 28],
    stacked: [12, 18], monogram: portrait ? [50, 24] : [76, 50], sidebar: [7, 16], badge: [50, 36],
  };
  const [x, y] = map[layout] ?? [50, 40];
  return { x, y };
}

export function CardRenderer({ spec, slug, interactive = false, side = "front", still = false, bleedMm = 0, shadow = true, className = "", style }: CardRendererProps) {
  const uid = `pc${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const geo = cardGeometry(spec);
  const p = wordPalette(spec);
  const worded = p === spec.palette ? spec : { ...spec, palette: p };
  const typo = getTypography(spec.typography);
  const displayFont = getFont(typo.display);
  const bodyFont = getFont(typo.body);
  const dark = isDark(p.background);
  const bleed = Math.max(0, bleedMm);
  const totalW = geo.wMm + bleed * 2;
  const totalH = geo.hMm + bleed * 2;
  const clipped = bleed === 0;
  const layout = geo.shape === "custom" && isMeasured(spec) ? planFront(spec, geo).layout : geo.shape === "circle" && !["centered", "badge"].includes(spec.layout) ? "centered" : spec.layout;
  const anchor = haloAnchor(layout, geo.portrait);
  // Cards made since gradients carry their own colours (an empty list means "the palette's").
  const measured = isMeasured(spec);

  const faceStyle = {
    "--c-bg": p.background,
    "--c-surface": p.surface,
    "--c-ink": p.ink,
    "--c-muted": p.muted,
    "--c-accent": p.accent,
    "--c-accent2": p.accent2 ?? mix(p.accent, p.background, 0.5),
    ...foilOnPicture(spec),
    "--pc-wmm": totalW,
    "--pc-bleed": bleed,
    "--pc-glare": GLARE[spec.finish] ?? 0.5,
    "--pc-display": `var(${displayFont.cssVar}), ${FALLBACK[displayFont.category]}`,
    "--pc-body": `var(${bodyFont.cssVar}), ${FALLBACK[bodyFont.category]}`,
    "--pc-display-weight": typo.displayWeight,
    "--pc-tracking": `${typo.displayTracking}em`,
    clipPath: clipped ? `url(#${uid}-clip)` : undefined,
  } as CSSProperties;

  const faceClass = [
    "pc-face",
    dark ? "pc-dark" : "pc-light",
    `pc-finish-${spec.finish}`,
    typo.uppercaseLabels ? "pc-upper" : "",
    side === "front" && !still ? `pc-anim-${spec.animation}` : "",
  ].join(" ");

  const anim = still ? "none" : spec.animation;
  const glint = spec.finish === "glass-edge" || spec.finish === "chamfer";
  const rim = clipped;
  const wide = spec.finish === "chamfer";

  return (
    <div
      className={`pc-card ${shadow && clipped ? "pc-shadow" : ""} ${anim === "float" ? "pc-anim-float" : ""} ${still ? "pc-still" : ""} ${className}`}
      style={{ aspectRatio: `${totalW} / ${totalH}`, ...style }}
      data-card-shape={geo.shape}
    >
      {clipped && (
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden focusable="false">
          <defs>
            <clipPath id={`${uid}-clip`} clipPathUnits="objectBoundingBox" transform={`scale(${1 / geo.W} ${1 / geo.H})`}>
              <path d={geo.path} />
            </clipPath>
          </defs>
        </svg>
      )}
      <div className={faceClass} style={faceStyle}>
        <div className="pc-layer pc-bg">
          <EffectLayers spec={spec} geo={geo} uid={`${uid}${side}`} anchor={side === "front" ? anchor : { x: 50, y: 50 }} textMask={measured ? artMask(side === "front" ? layout : "centered", geo.portrait, side === "front" ? textReach(spec, geo) : undefined) : undefined} />
          {spec.background.motion && <MotionLayer spec={spec} side={side} wMm={geo.wMm} hMm={geo.hMm} layout={layout} still={still} />}
          <PhotoShade spec={spec} geo={geo} side={side} uid={`${uid}${side}`} />
        </div>

        {anim === "breathe" && <div className="pc-layer pc-breathe" />}

        {spec.customShape?.artwork && side === "front" && (
          <svg className="pc-layer pc-art" style={{ inset: mm(bleed), maskImage: artMask(layout, geo.portrait), WebkitMaskImage: artMask(layout, geo.portrait), maskSize: "100% 100%", WebkitMaskSize: "100% 100%" } as CSSProperties} viewBox={`0 0 ${customShapeBox(spec.customShape).w} ${customShapeBox(spec.customShape).h}`} preserveAspectRatio="none" aria-hidden dangerouslySetInnerHTML={{ __html: scopeIds(spec.customShape.artwork, `${uid}-art-`) }} />
        )}

        {spec.finish === "matte" && <div className="pc-layer pc-matte" style={{ background: dark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)" }} />}
        {spec.finish === "soft-touch" && <div className="pc-layer pc-soft-touch" />}

        <div className="pc-trim">
          <div className="pc-content">{side === "front" ? measured ? <Front spec={worded} geo={geo} /> : <FrontLegacy spec={worded} geo={geo} layout={layout} /> : <Back spec={worded} geo={geo} slug={slug} />}</div>
        </div>

        {spec.finish === "gloss" && <div className="pc-layer pc-gloss" />}
        {anim === "shine" && <div className="pc-layer pc-shine-sweep" />}
        {interactive && (
          <>
            {spec.finish === "foil" && <div className="pc-layer pc-foil-sheen" />}
            <div className="pc-layer pc-glare" />
            <div className="pc-layer pc-spec" />
          </>
        )}
        {rim && (
          <svg className="pc-layer pc-rim" width="100%" height="100%" viewBox={`0 0 ${geo.W} ${geo.H}`} preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id={`${uid}-rl`} x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0.95" /><stop offset="0.45" stopColor="#fff" stopOpacity="0" /></linearGradient>
              <linearGradient id={`${uid}-rr`} x1="1" x2="0" y1="0" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0.95" /><stop offset="0.45" stopColor="#fff" stopOpacity="0" /></linearGradient>
              <linearGradient id={`${uid}-rt`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="0.5" stopColor="#fff" stopOpacity="0" /></linearGradient>
              <linearGradient id={`${uid}-rb`} x1="0" x2="0" y1="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="0.5" stopColor="#fff" stopOpacity="0" /></linearGradient>
              <linearGradient id={`${uid}-rm`} x1="0" x2="1" y1="0" y2="1">
                <stop offset="0" stopColor={mix(p.accent, "#ffffff", 0.5)} stopOpacity="0.55" /><stop offset="0.5" stopColor={p.accent2 ?? p.accent} stopOpacity="0.4" /><stop offset="1" stopColor={mix(p.accent, "#ffffff", 0.3)} stopOpacity="0.55" />
              </linearGradient>
            </defs>
            <path d={geo.path} stroke={dark ? "rgba(255,255,255,0.13)" : "rgba(0,0,0,0.1)"} strokeWidth={3} />
            {wide && <path d={geo.path} stroke={`url(#${uid}-rm)`} strokeWidth={15} />}
            {wide && <path d={geo.path} stroke="rgba(0,0,0,0.35)" strokeWidth={1.5} transform={`translate(${geo.W * 0.5} ${geo.H * 0.5}) scale(${1 - 15 / geo.W} ${1 - 15 / geo.H}) translate(${-geo.W * 0.5} ${-geo.H * 0.5})`} />}
            {glint && (["rl", "rr", "rt", "rb"] as const).map((g) => (
              <path key={g} className={`rim-${g[1]}`} d={geo.path} stroke={`url(#${uid}-${g})`} strokeWidth={wide ? 15 : 6} strokeOpacity={wide ? 0.75 : 1} />
            ))}
            {wide && (["rl", "rr", "rt", "rb"] as const).map((g) => <path key={`e${g}`} className={`rim-${g[1]}`} d={geo.path} stroke={`url(#${uid}-${g})`} strokeWidth={3} />)}
          </svg>
        )}
        {anim === "unveil" && side === "front" && <div className="pc-layer pc-unveil" />}
      </div>
    </div>
  );
}

/* ------------------------------ Front ------------------------------ */

/** Everything the small front-face building blocks need from the card being drawn. */
interface FrontCtx {
  c: CardSpec["content"];
  p: CardSpec["palette"];
  /** Sizes, line breaks and which lines are shown (see fit.ts). */
  plan: FrontPlan;
  s: number;
  tier: Tier;
  /** Strength (0–1) of the "halo" effect's ring, or null when the card uses another effect. */
  halo: number | null;
  face: WordmarkFace;
  /** Colour of the second line of a two-line headline, or null when it is the same as the first. */
  second: string | null;
  /** Contact lines are a little transparent, where the text colour has contrast to spare: not on a full colour or a photo. */
  soft: boolean;
}

/**
 * The ring of the "halo" effect, centred on its (position: relative) parent. It is drawn
 * with the mark it surrounds rather than in the background layer, so it lands exactly on
 * the logo or monogram in every layout and format and never crosses the text.
 */
function HaloRing({ x, r, color }: { x: FrontCtx; r: number; color?: string }) {
  if (x.halo === null) return null;
  const tone = color ?? x.p.accent;
  const tone2 = color ?? x.p.accent2 ?? mix(x.p.accent, x.p.background, 0.5);
  const size = r * 4.8;
  return (
    <span aria-hidden style={{ position: "absolute", left: "50%", top: "50%", width: mm(size), height: mm(size), marginLeft: mm(-size / 2), marginTop: mm(-size / 2), pointerEvents: "none", zIndex: -1 }}>
      <span className="pc-fx-halo" style={{ position: "absolute", inset: 0, opacity: 0.4 + x.halo * 0.6, background: `radial-gradient(circle, transparent ${mm(r * 0.78)}, ${rgba(tone, 0.9)} ${mm(r)}, ${rgba(tone2, 0.5)} ${mm(r * 1.3)}, transparent ${mm(r * 2.2)})` }} />
      <span style={{ position: "absolute", inset: 0, opacity: 0.3 + x.halo * 0.4, background: `radial-gradient(circle, transparent ${mm(r * 0.95)}, ${rgba("#ffffff", 0.75)} ${mm(r)}, transparent ${mm(r * 1.07)})`, filter: `blur(${mm(0.2)})` }} />
    </span>
  );
}

/** A square slot that reserves room for a halo ring around whatever sits inside it. */
function HaloSlot({ x, r, color, children, style }: { x: FrontCtx; r: number; color?: string; children?: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{ position: "relative", zIndex: 0, width: mm(r * 2), height: mm(r * 2), flex: "none", display: "grid", placeItems: "center", ...style }}>
      <HaloRing x={x} r={r} color={color} />
      {children}
    </div>
  );
}

/** Text that may only wrap at spaces and after the punctuation of an email or web address. */
function Breakable({ text }: { text: string }) {
  const parts = breakParts(text);
  return <>{parts.map((t, i) => <Fragment key={i}>{t}{i < parts.length - 1 && <wbr />}</Fragment>)}</>;
}

/** Foil and gloss are painted only inside the text box: make it taller than the line, so tails of g, y and S are not cut. */
const GLYPH_ROOM: CSSProperties = { paddingBlock: "0.2em", marginBlock: "-0.2em" };

function Name({ x, style }: { x: FrontCtx; style?: CSSProperties }) {
  return (
    <div className="pc-name pc-foil" style={{ fontSize: mm(x.plan.name), textWrap: "balance", ...GLYPH_ROOM, ...style }}>
      {x.plan.nameLines ? x.plan.nameLines.map((l, i) => <div key={i} style={{ whiteSpace: "nowrap", color: i && x.second ? x.second : undefined }}>{l}</div>) : x.c.name}
    </div>
  );
}

function Role({ x, style }: { x: FrontCtx; style?: CSSProperties }) {
  if (!x.plan.role.length) return null;
  return (
    <div className="pc-body pc-label pc-emboss" style={{ color: x.p.muted, marginTop: mm(1.18 * x.s), fontSize: mm(x.plan.roleSize), overflowWrap: "anywhere", textWrap: "balance", ...style }}>
      {x.plan.role.map((r, i) => <div key={i}>{r}</div>)}
    </div>
  );
}

function Tagline({ x, style }: { x: FrontCtx; style?: CSSProperties }) {
  if (!x.plan.showTagline) return null;
  return (
    <div className="pc-body" style={{ color: x.p.muted, fontSize: mm(x.plan.contactSize), marginTop: "0.7em", textWrap: "balance", ...style }}>
      {x.c.tagline}
    </div>
  );
}

function Contacts({ x, align = "left", inline = false, style }: { x: FrontCtx; align?: "left" | "right" | "center"; inline?: boolean; style?: CSSProperties }) {
  const { contacts: shown, lead } = x.plan;
  if (shown.length === 0) return null;
  const { soft } = x;
  const line: CSSProperties = { overflowWrap: "anywhere", maxWidth: "100%", textWrap: "balance" };
  // The number people need in a hurry: larger than everything but the name, on a line of its own.
  const strong = (l: string): CSSProperties | null => (lead?.text === l ? { fontSize: mm(lead.size), fontWeight: 600, opacity: 1, whiteSpace: "nowrap", ...(inline ? { flexBasis: "100%" } : {}) } : null);
  if (inline)
    return (
      <div className="pc-body" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: "1.1em", rowGap: "0.25em", fontSize: mm(x.plan.contactSize), color: x.p.ink, opacity: soft ? 0.92 : 1, ...style }}>
        {shown.map((l, i) => <span key={i} style={{ ...line, ...strong(l) }}><Breakable text={l} /></span>)}
      </div>
    );
  return (
    <div className="pc-body" style={{ display: "flex", flexDirection: "column", gap: "0.32em", fontSize: mm(x.plan.contactSize), textAlign: align, alignItems: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start", minWidth: 0, maxWidth: "100%", color: x.p.ink, ...style }}>
      {shown.map((l, i) => <span key={i} style={{ ...line, opacity: !soft ? 1 : i === 0 ? 0.95 : 0.86, ...strong(l) }}><Breakable text={l} /></span>)}
    </div>
  );
}

/**
 * A logo image at the size the plan gave it, without its empty margins. A one-colour logo is
 * painted in the text colour where its own colour would not show. `emblem` shows only the symbol
 * of a logo that also has lettering, `paint` always uses `ink` for a black or white mark.
 */
function LogoImage({ x, box, on, ink, center = false, emblem = false, paint = false }: { x: FrontCtx; box: Box; on: string; ink: string; center?: boolean; emblem?: boolean; paint?: boolean }) {
  const { c } = x;
  const alt = c.company ? `${c.company} logo` : "Logo";
  const size: CSSProperties = { width: mm(box.w), height: mm(box.h), flex: "none", position: "relative", overflow: "hidden" };
  const m = logoMark(c);
  // eslint-disable-next-line @next/next/no-img-element
  if (!m) return <img src={c.logoUrl} alt={alt} style={{ ...size, objectFit: "contain", objectPosition: center ? "center" : "left center" }} />;
  const [bx, by, bw, bh] = (emblem && m.emblem) || m.box;
  const flat = m.flat || m.mono;
  // Black and white marks simply follow the text; a brand colour stays while it can be seen.
  if (flat && (m.flat || paint && isNeutral(flat) || contrast(flat, on) < (isNeutral(flat) ? contrast(ink, on) - 0.5 : 3.2))) {
    const at = (v: number, len: number) => (len > 0.999 ? "0%" : `${(v / (1 - len)) * 100}%`);
    const mask = { maskImage: `url(${JSON.stringify(c.logoUrl)})`, maskSize: `${100 / bw}% ${100 / bh}%`, maskPosition: `${at(bx, bw)} ${at(by, bh)}`, maskRepeat: "no-repeat" };
    return <div role="img" aria-label={alt} style={{ ...size, background: ink, ...mask, WebkitMaskImage: mask.maskImage, WebkitMaskSize: mask.maskSize, WebkitMaskPosition: mask.maskPosition, WebkitMaskRepeat: "no-repeat" }} />;
  }
  return (
    <div style={size}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={c.logoUrl} alt={alt} style={{ position: "absolute", display: "block", maxWidth: "none", width: `${100 / bw}%`, height: `${100 / bh}%`, left: `${(-bx / bw) * 100}%`, top: `${(-by / bh) * 100}%` }} />
    </div>
  );
}

/** The company set in type where there is no logo, in a manner that goes with the typeface. */
function Wordmark({ x, center }: { x: FrontCtx; center: boolean }) {
  const { p, plan, face } = x;
  const text = <span style={{ textWrap: "balance" }}>{plan.wordmark}</span>;
  const row: CSSProperties = { display: "flex", alignItems: "center", color: p.ink, fontWeight: 600, fontSize: mm(plan.headerSize), textAlign: center ? "center" : "left", lineHeight: 1.25 };
  switch (face) {
    // Bookish faces: the firm in its own serif, no ornament.
    case "serif": return <div className="pc-name pc-emboss" style={{ ...row, fontSize: mm(plan.headerSize * 1.12), letterSpacing: "0.01em" }}>{text}</div>;
    // Grotesks: plain and tight, the way a company name is set on a letterhead.
    case "plain": return <div className="pc-body" style={{ ...row, fontWeight: 700 }}>{text}</div>;
    case "bar": return <div className="pc-body" style={{ ...row, gap: "0.6em" }}><span style={{ width: "0.24em", alignSelf: "stretch", minHeight: "1.1em", background: p.accent, flex: "none" }} />{text}</div>;
    case "square": return <div className="pc-body" style={{ ...row, gap: "0.6em" }}><span style={{ width: "0.7em", height: "0.7em", background: p.accent, flex: "none" }} />{text}</div>;
    default: return <div className="pc-body" style={{ ...row, gap: "0.55em" }}><span style={{ width: "0.72em", height: "0.72em", borderRadius: "50%", border: `0.18em solid ${p.accent}`, flex: "none" }} />{text}</div>;
  }
}

function Logo({ x, center = false }: { x: FrontCtx; center?: boolean }) {
  const { c, p, s, plan } = x;
  // Halo cards wear the ring around the logo or a compact monogram, never around a long wordmark.
  if (x.halo !== null && (c.logoUrl || plan.initials)) {
    const r = 4.6 * s;
    return (
      <HaloSlot x={x} r={r}>
        {c.logoUrl ? <LogoImage x={x} box={{ w: r * 1.3, h: r * 1.3 }} on={p.background} ink={p.ink} center /> : <Mark x={x} size={Math.max(MIN_ROLE_MM, r * 0.78)} color={p.ink} />}
      </HaloSlot>
    );
  }
  if (plan.logo && plan.hero !== "logo") return <LogoImage x={x} box={plan.logo} emblem={plan.emblem} on={p.background} ink={p.ink} center={center} />;
  return plan.wordmark ? <Wordmark x={x} center={center} /> : null;
}

/** Initials. The box is taller and wider than the letters, so nothing of a glyph falls outside it. */
function Mark({ x, size, color, className = "", style }: { x: FrontCtx; size: number; color?: string; className?: string; style?: CSSProperties }) {
  return (
    <div className={`pc-name ${className}`} style={{ fontSize: mm(size), color: color ?? x.p.accent, lineHeight: 1.3, padding: "0 0.08em", margin: "0 -0.08em", whiteSpace: "nowrap", letterSpacing: "-0.03em", ...style }} aria-hidden>
      {x.plan.initials}
    </div>
  );
}

function Front({ spec, geo }: { spec: CardSpec; geo: CardGeometry }) {
  const plan = planFront(spec, geo), { area } = plan, front = <FrontArea spec={spec} plan={plan} />;
  if (!area.card) return front;
  const { panel } = placeFront(spec, geo);
  const at = (r: Rect): CSSProperties => ({ position: "absolute", left: mm(r.x), top: mm(r.y), width: mm(r.w), height: mm(r.h) });
  return (
    <>
      {panel && <div aria-hidden style={{ ...at(panel), background: spec.palette.accent }} />}
      <div style={at({ ...area.card, w: area.wMm, h: area.hMm })}>{front}</div>
    </>
  );
}

function FrontArea({ spec, plan }: { spec: CardSpec; plan: FrontPlan }) {
  const c = spec.content;
  const p = spec.palette;
  const { tier, s, padX, padY, landscape, layout, area: geo } = plan;
  const pad: CSSProperties = { padding: `${mm(padY)} ${mm(padX)}` };
  const onAccent = onAccentInk(p);
  const base: CSSProperties = { fontSize: `${s}em`, width: "100%", height: "100%", position: "relative" };
  const halo = spec.background.effect === "halo" ? Math.max(0, Math.min(1, spec.background.intensity ?? 0.6)) : null;
  // A second colour would need a much stronger shade.
  const photo = onPhoto(spec);
  const x: FrontCtx = { c, p, plan, s, tier, halo, face: wordmarkFace(spec.typography, !!c.logoMark), second: photo ? null : secondInk(spec), soft: contrast(p.ink, p.background) >= 7 && !photo };
  const hasContacts = plan.contacts.length > 0;
  const hasHeader = (!!plan.logo && plan.hero !== "logo") || !!plan.wordmark || halo !== null;

  let body: ReactNode;

  switch (layout) {
    case "centered":
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
          {tier !== "tiny" && hasHeader && <div style={{ marginBottom: "1.1em" }}><Logo x={x} center /></div>}
          <Name x={x} />
          <Role x={x} />
          <Tagline x={x} />
          {tier !== "tiny" && (hasContacts || plan.role.length > 0) && <div style={{ width: mm(9 * s), height: mm(0.22), background: p.accent, margin: hasContacts ? "1em 0 0.9em" : "1em 0 0", opacity: 0.9, flex: "none" }} />}
          <Contacts x={x} inline style={tier === "tiny" ? { marginTop: "0.6em" } : undefined} />
        </div>
      );
      break;

    case "split": {
      const row = landscape;
      body = (
        <div style={{ ...base, display: "flex", flexDirection: row ? "row" : "column" }}>
          <div style={{ flex: row ? "0 0 36%" : "0 0 32%", background: p.accent, color: onAccent, display: "flex", alignItems: "center", justifyContent: "center", padding: mm(3 * s), paddingLeft: row ? mm(3 * s + geo.padX * 0.7) : undefined, position: "relative" }}>
            {plan.hero === "motif" && spec.motif && spec.motif !== "logo" && plan.free && <div style={{ position: "absolute", inset: 0 }}><Motif id={spec.motif} w={plan.free.w} h={plan.free.h} l t {...panelInks(p)} /></div>}
            <div style={{ position: "relative", zIndex: 0 }}>
              <HaloRing x={x} r={Math.min(geo.hMm, geo.wMm) * (row ? 0.25 : 0.15)} color={onAccent} />
              {plan.hero === "logo" && plan.logo ? <LogoImage x={x} box={plan.logo} emblem={plan.emblem} on={p.accent} ink={onAccent} center /> : plan.hero === "initials" ? <Mark x={x} size={plan.heroSize} color={onAccent} /> : null}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", padding: `${mm(padY * 0.8)} ${mm(padX)} ${mm(padY * 0.8)} ${mm(row ? 5.5 * s : padX)}` }}>
            <Name x={x} />
            <Role x={x} />
            <Contacts x={x} style={{ marginTop: mm(2.8 * s) }} />
          </div>
        </div>
      );
      break;
    }

    case "corner":
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <Name x={x} />
            <Role x={x} />
          </div>
          <Contacts x={x} align="right" style={{ alignSelf: "flex-end" }} />
          {halo !== null && <HaloSlot x={x} r={(tier === "regular" ? 7.5 : 5.5) * s} style={{ position: "absolute", right: mm(padX + 2 * s), top: mm(padY + 2 * s) }} />}
        </div>
      );
      break;

    case "stacked":
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", flexDirection: geo.portrait ? "column" : "row", justifyContent: "space-between", alignItems: "flex-start", gap: mm(3 * s) }}>
            {tier !== "tiny" && hasHeader && <div style={{ minWidth: 0, flex: "0 1 auto" }}><Logo x={x} /></div>}
            <Contacts x={x} align={hasHeader && tier !== "tiny" && !geo.portrait ? "right" : "left"} style={{ flex: "none", maxWidth: mm(plan.contactWidth + 0.5) }} />
          </div>
          <div>
            <Role x={x} style={{ marginTop: 0, marginBottom: mm(1.9 * s) }} />
            <Name x={x} style={{ lineHeight: 1 }} />
            <Tagline x={x} />
          </div>
        </div>
      );
      break;

    case "monogram": {
      const spot: CSSProperties = landscape ? { right: mm(Math.max(5.2, geo.padX + 4)), top: 0, bottom: 0, display: "flex", alignItems: "center" } : { left: 0, right: 0, top: mm(padY), display: "flex", justifyContent: "center" };
      body = (
        <div style={{ ...base }}>
          <div style={{ position: "absolute", ...spot }}>
            <div style={{ position: "relative", zIndex: 0 }}>
              <HaloRing x={x} r={plan.heroSize * 0.6} />
              {plan.hero === "logo" && plan.logo ? <LogoImage x={x} box={plan.logo} emblem={plan.emblem} on={p.background} ink={p.ink} center /> : <Mark x={x} size={plan.heroSize} className="pc-foil" style={{ filter: markGlow(spec), ...(landscape ? {} : { marginTop: "-0.25em" }) }} />}
            </div>
          </div>
          <div style={{ position: "absolute", inset: 0, ...pad, paddingRight: landscape ? 0 : mm(padX), display: "flex", flexDirection: "column", justifyContent: landscape && hasHeader ? "space-between" : landscape ? "center" : "flex-end", width: landscape ? "56%" : "100%" }}>
            {landscape && hasHeader && tier !== "tiny" && <Logo x={x} />}
            <div>
              <Name x={x} />
              <Role x={x} />
              <Contacts x={x} style={{ marginTop: mm(2.35 * s) }} />
            </div>
          </div>
        </div>
      );
      break;
    }

    case "sidebar": {
      body = (
        <div style={{ ...base, display: "flex" }}>
          <div style={{ flex: `0 0 ${mm(plan.panel)}`, background: p.accent, color: onAccent, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: plan.markMid ? "center" : "space-between", padding: `${mm(padY * 0.8)} 0`, paddingLeft: geo.shape === "pill" && !geo.portrait ? mm(geo.padX * 0.5) : 0 }}>
            <HaloSlot x={x} r={halo !== null ? 4.3 * s : 3.25 * s} color={onAccent}>
              {plan.hero === "logo" && plan.logo ? <LogoImage x={x} box={plan.logo} emblem={plan.emblem} on={p.accent} ink={onAccent} center /> : plan.hero === "initials" ? <Mark x={x} size={plan.heroSize} color={onAccent} /> : null}
            </HaloSlot>
            {plan.vertical && (
              <div className="pc-body" style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", fontSize: mm(MIN_TEXT_MM), letterSpacing: "0.02em", whiteSpace: "nowrap" }}>{plan.vertical}</div>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: hasContacts ? "space-between" : "center", padding: `${mm(padY)} ${mm(padX)} ${mm(padY)} ${mm(5 * s)}` }}>
            <div>
              <Name x={x} />
              <Role x={x} />
              <Tagline x={x} />
            </div>
            <Contacts x={x} />
          </div>
        </div>
      );
      break;
    }

    case "badge": {
      const d = plan.badge;
      // Initials sit on the full colour: tinted ones on a tint of the same colour are too faint.
      const filled = !c.avatarUrl && plan.hero === "initials";
      const disc = filled ? discInk(p) : p.accent;
      const rowBadge = tier !== "regular" && landscape;
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: rowBadge ? "row" : "column", alignItems: "center", justifyContent: "center", textAlign: rowBadge ? "left" : "center", gap: rowBadge ? mm(4 * s) : mm(2.6 * s) }}>
          <div style={{ position: "relative", zIndex: 0, flex: "none" }}>
          <HaloRing x={x} r={d / 2 + 1.7} />
          <div style={{ width: mm(d), height: mm(d), flex: "none", borderRadius: "50%", overflow: "hidden", display: "grid", placeItems: "center", background: filled ? disc : rgba(p.accent, 0.14), boxShadow: `0 0 0 ${mm(0.28)} ${filled ? disc : p.accent}, 0 0 0 ${mm(1)} ${rgba(p.accent, 0.16)}` }}>
            {c.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : plan.hero === "logo" && plan.logo ? <LogoImage x={x} box={plan.logo} emblem={plan.emblem} on={p.background} ink={p.ink} center /> : <Mark x={x} size={plan.heroSize} color={onAccent} />}
          </div>
          </div>
          <div style={{ minWidth: 0, maxWidth: "100%" }}>
            <Name x={x} />
            <Role x={x} />
            <Contacts x={x} align={rowBadge ? "left" : "center"} style={{ marginTop: mm(1.9 * s) }} />
          </div>
        </div>
      );
      break;
    }

    case "band":
      body = (
        <div style={{ ...base, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 0, padding: `${mm(padY)} ${mm(geo.wMm - padX - plan.column)} ${mm(3 * s)} ${mm(padX)}`, display: "flex", flexDirection: "column", justifyContent: hasHeader ? "space-between" : "flex-end" }}>
            {hasHeader && <Logo x={x} />}
            <div>
              <Name x={x} />
              <Role x={x} />
              <Tagline x={x} />
            </div>
          </div>
          <div style={{ flex: `0 0 ${mm(plan.panel)}`, background: p.accent, color: onAccent, display: "flex", alignItems: "center", padding: `0 ${mm(padX)}`, paddingBottom: mm(geo.padY * 0.6) }}>
            <Contacts x={x} inline style={{ color: onAccent, ...(geo.shape === "pill" ? { textAlign: "center" } : { justifyContent: "flex-start" }), flex: 1, opacity: 1 }} />
          </div>
        </div>
      );
      break;

    case "frame": {
      const inset = 2.9 * s;
      const { x: left, y: top, geo: edge } = geo.card ?? { x: 0, y: 0, geo };
      const k = (len: number) => (len - inset * 20) / len;
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: geo.shape === "circle" ? "center" : hasHeader || hasContacts ? "space-between" : "center", gap: geo.shape === "circle" ? mm(3 * s) : undefined, textAlign: "center" }}>
          <svg viewBox={`0 0 ${edge.W} ${edge.H}`} preserveAspectRatio="none" aria-hidden style={{ position: "absolute", ...(geo.card ? { left: mm(-left), top: mm(-top), width: mm(edge.wMm), height: mm(edge.hMm) } : { inset: 0, width: "100%", height: "100%" }) }}>
            {[k, (len: number) => k(len) - 16 / len].map((z, i) => (
              <path key={i} d={edge.path} fill="none" stroke={p.accent} strokeWidth={i ? 1.2 : 3.2} transform={`translate(${edge.W / 2} ${edge.H / 2}) scale(${z(edge.W)} ${z(edge.H)}) translate(${-edge.W / 2} ${-edge.H / 2})`} />
            ))}
          </svg>
          {hasHeader ? <Logo x={x} center /> : hasContacts && <span />}
          <div style={{ position: "relative" }}>
            <Name x={x} />
            <Role x={x} />
            <Tagline x={x} />
          </div>
          <Contacts x={x} inline style={{ position: "relative" }} />
        </div>
      );
      break;
    }

    case "ledger":
      // Everything hangs on the rule: the name stands on it, title and details hang from it in two columns.
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: hasHeader ? "space-between" : "center" }}>
          {hasHeader && <Logo x={x} />}
          <div>
            <Name x={x} style={{ lineHeight: 1 }} />
            <div style={{ height: mm(0.4), background: p.accent, margin: `${mm(2 * s)} 0`, flex: "none" }} />
            <div style={{ display: "flex", flexDirection: landscape ? "row" : "column", justifyContent: "space-between", alignItems: "flex-start", gap: mm((landscape ? 4 : 2) * s) }}>
              <div style={{ minWidth: 0, flex: "1 1 0" }}><Role x={x} style={{ marginTop: 0, textWrap: "wrap" }} /></div>
              <Contacts x={x} style={{ flex: "none", width: mm(plan.contactWidth), maxWidth: undefined }} />
            </div>
          </div>
        </div>
      );
      break;

    case "marquee":
      body = (
        <div style={{ ...base }}>
          <div style={{ position: "absolute", left: mm(padX), right: mm(padX), top: mm(padY), height: mm(geo.hMm - padY - (plan.word?.size ?? 0) * MARQUEE.shown - 3.4), display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div>
              <Name x={x} style={{ lineHeight: 1 }} />
              <Role x={x} />
            </div>
            <Contacts x={x} />
          </div>
          {plan.word && (
            <svg className="pc-name" viewBox={`0 0 ${geo.wMm} ${geo.hMm}`} aria-hidden style={{ position: "absolute", inset: 0, width: "100%", height: "100%", lineHeight: 1 }}>
              <text x={geo.wMm / 2} y={geo.hMm + plan.word.size * MARQUEE.cut} textAnchor="middle" fontSize={plan.word.size} letterSpacing="-0.03em" fill={wordInk(p)}>{plan.word.text}</text>
            </svg>
          )}
        </div>
      );
      break;

    case "headline":
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: hasContacts || plan.role.length || hasHeader ? "space-between" : "center" }}>
          <Name x={x} style={{ lineHeight: 0.98, marginLeft: "-0.04em" }} />
          <div style={{ display: "flex", flexDirection: landscape ? "row" : "column", justifyContent: "space-between", alignItems: landscape ? "flex-end" : "flex-start", gap: mm((landscape ? 3 : 2.4) * s), ...(landscape && hasContacts && !plan.logo ? { borderTop: `${mm(0.35)} solid ${p.accent}`, paddingTop: mm(2 * s) } : {}) }}>
            <div style={{ minWidth: 0, flex: landscape ? "0 1 42%" : "none" }}>
              {hasHeader && <Logo x={x} />}
              <Role x={x} style={hasHeader ? undefined : { marginTop: 0 }} />
            </div>
            <Contacts x={x} align={landscape ? "right" : "left"} style={{ flex: "none", maxWidth: mm(plan.contactWidth + 0.5) }} />
          </div>
        </div>
      );
      break;

    case "figure": {
      // One line of alignment for all text; the drawing has the rest of the card.
      const place: CSSProperties = landscape ? { top: 0, bottom: 0, width: mm(plan.column), [spec.motifSide === "left" ? "right" : "left"]: mm(padX) } : { left: mm(padX), right: mm(padX), bottom: 0, height: mm(geo.hMm * 0.54) };
      body = (
        <div style={{ ...base }}>
          <div style={{ position: "absolute", ...place, paddingTop: landscape ? mm(padY) : 0, paddingBottom: mm(padY), display: "flex", flexDirection: "column", justifyContent: hasHeader || hasContacts ? "space-between" : "center" }}>
            {hasHeader && <Logo x={x} />}
            <div>
              <Name x={x} style={{ lineHeight: 1 }} />
              <Role x={x} />
              {hasHeader && <Contacts x={x} style={{ marginTop: mm(3 * s) }} />}
            </div>
            {!hasHeader && <Contacts x={x} />}
          </div>
        </div>
      );
      break;
    }

    case "classic":
    default: {
      const row = tier !== "regular" && landscape;
      body = row ? (
        <div style={{ ...base, ...pad, display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: mm(4) }}>
          <div style={{ minWidth: 0, flex: "1 1 auto", alignSelf: "stretch", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            {tier !== "tiny" ? <Logo x={x} /> : <span />}
            <div>
              <Name x={x} />
              <Role x={x} />
            </div>
          </div>
          <Contacts x={x} align="right" style={{ flex: "none", maxWidth: mm(plan.contactWidth) }} />
        </div>
      ) : (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: hasContacts || !hasHeader ? "space-between" : "flex-start" }}>
          <div>
            <Logo x={x} />
            <div style={{ marginTop: hasHeader ? mm(4.2 * s) : 0 }}>
              <Name x={x} />
              <Role x={x} />
              {!landscape && <Tagline x={x} />}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: mm(4) }}>
            <Contacts x={x} style={{ flex: "none" }} />
            {landscape && plan.showTagline && (
              <div className="pc-body" style={{ color: p.muted, fontSize: mm(plan.contactSize), textAlign: "right", maxWidth: "44%", textWrap: "balance" }}>{c.tagline}</div>
            )}
          </div>
        </div>
      );
    }
  }

  // The trade's graphic, or the logo's symbol cropped large, in the part of the card the text leaves empty.
  const { free } = plan;
  if (!free || !spec.motif || layout === "split") return body;
  const mirror = layout === "figure" && landscape && spec.motifSide === "left";
  return (
    <>
      <div aria-hidden style={{ position: "absolute", left: mm(free.x), top: mm(free.y), width: mm(free.w), height: mm(free.h), overflow: "hidden" }}>
        {spec.motif === "logo" ? <GiantMark x={x} free={free} mirror={mirror} /> : <Motif id={spec.motif} w={free.w} h={free.h} l={layout === "figure" && !landscape} t={free.y === 0} mirror={mirror} {...graphicInks(p)} />}
      </div>
      {body}
    </>
  );
}

/** The logo's symbol larger than its space, so that two card edges crop a good part of it and the text side none. */
function GiantMark({ x, free, mirror }: { x: FrontCtx; free: Rect; mirror: boolean }) {
  const { p } = x;
  const id = `mark${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const m = logoMark(x.c);
  const ratio = m && emblemRatio(m);
  if (!m || !ratio) return null;
  const box = giantBox(m, ratio, free, mirror);
  // A one-colour mark is pressed into the card's own colour; others keep theirs.
  const tone = giantInk(p);
  // Few pixels enlarged this much show soft steps: blend them, then cut the edge sharp again.
  const redraw = m.mono && m.pixels && m.pixels < 300 ? m.pixels : null;
  return (
    <div style={{ position: "absolute", left: mm(box.x - free.x), top: mm(box.y - free.y), filter: redraw || m.shadow ? `url(#${id})` : undefined }}>
      {!redraw && m.shadow && (
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
          {/* A shadow drawn into the logo looks like dirt at this size: only what is nearly solid stays. */}
          <filter id={id} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncA type="linear" slope="2.4" intercept="-1.4" /></feComponentTransfer></filter>
        </svg>
      )}
      {redraw && (
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
          <filter id={id} x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation={0.75 / redraw} />
            <feComponentTransfer><feFuncA type="linear" slope="12" intercept="-5.5" /></feComponentTransfer>
          </filter>
        </svg>
      )}
      <LogoImage x={x} box={box} on={p.background} ink={tone} emblem paint />
    </div>
  );
}

/* ------------------------------- Back ------------------------------ */

function PlaceholderQr({ seedText }: { seedText: string }) {
  const n = 21;
  const rand = seeded(seedText);
  const cells: ReactNode[] = [];
  const finder = (x: number, y: number) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!finder(x, y) && rand() > 0.52) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />);
  const eye = (x: number, y: number) => (
    <g key={`e${x}-${y}`}>
      <rect x={x + 0.5} y={y + 0.5} width={6} height={6} fill="none" stroke="#0b0b0d" strokeWidth={1} />
      <rect x={x + 2} y={y + 2} width={3} height={3} />
    </g>
  );
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width="100%" height="100%" fill="#0b0b0d" shapeRendering="crispEdges" role="img" aria-label="QR code preview">
      {cells}
      {eye(0, 0)}
      {eye(n - 7, 0)}
      {eye(0, n - 7)}
    </svg>
  );
}

function Back({ spec, geo, slug }: { spec: CardSpec; geo: CardGeometry; slug?: string }) {
  const c = spec.content;
  const p = spec.palette;
  const min = Math.min(geo.wMm, geo.hMm);
  const s = Math.max(0.6, Math.min(1.08, min / 54));
  const tiny = min <= 30;
  const landscape = geo.wMm >= geo.hMm * 1.15;
  const wrap: CSSProperties = { fontSize: `${s}em`, width: "100%", height: "100%", display: "flex", flexDirection: tiny && landscape ? "row" : "column", alignItems: "center", justifyContent: "center", textAlign: tiny && landscape ? "left" : "center", gap: mm(tiny ? 3 : 2.6 * s), padding: `${mm(4 * s + geo.padY)} ${mm(5 * s + geo.padX)}` };
  const measured = isMeasured(spec);
  const small = (em: number) => (measured ? mm(Math.max(MIN_ROLE_MM, em * 2.35 * s)) : `${em}em`);
  const ini = measured ? monogram(c.name, c.company) : initials(c.name, c.company);
  const style = spec.back?.style ?? "qr";

  if (style === "qr") {
    const q = Math.min(geo.hMm * (tiny ? 0.74 : 0.5), geo.wMm * 0.46, 30);
    return (
      <div style={wrap}>
        <div style={{ width: mm(q), height: mm(q), flex: "none", padding: mm(q * 0.07), background: "#f6f3ee", borderRadius: mm(q * 0.07), boxShadow: `0 ${mm(0.4)} ${mm(1.6)} rgba(0,0,0,0.3)` }}>
          {slug ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/share/${encodeURIComponent(slug)}/qr?format=svg`} alt={`QR code for ${c.name}'s card`} style={{ width: "100%", height: "100%", display: "block" }} />
          ) : (
            <PlaceholderQr seedText={c.name || "pocket"} />
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="pc-name pc-foil" style={{ fontSize: measured ? mm(Math.max(MIN_NAME_MM, 1.15 * 2.35 * s)) : "1.15em" }}>{c.name}</div>
          {(c.website || c.company) && <div className="pc-body pc-label" style={{ color: p.muted, fontSize: small(0.82), marginTop: "0.4em" }}>{c.website ? stripUrl(c.website) : c.company}</div>}
        </div>
      </div>
    );
  }
  if (style === "logo") {
    return (
      <div style={wrap}>
        {c.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.logoUrl} alt={c.company ? `${c.company} logo` : "Logo"} style={{ maxHeight: mm(min * 0.4), maxWidth: "62%", objectFit: "contain" }} />
        ) : (
          <div className="pc-name pc-foil" style={{ fontSize: mm(min * 0.34), color: p.accent, lineHeight: 0.9 }}>{ini}</div>
        )}
        {c.company && !tiny && <div className="pc-body pc-label pc-emboss" style={{ color: p.muted, fontSize: small(0.9) }}>{c.company}</div>}
      </div>
    );
  }
  if (style === "text") {
    return (
      <div style={wrap}>
        <div className="pc-name pc-foil" style={{ fontSize: measured && tiny ? mm(Math.max(MIN_TEXT_MM, 1.3 * 2.35 * s)) : tiny ? "1.3em" : "1.7em", lineHeight: 1.15, maxWidth: "88%" }}>{spec.back.text || c.tagline || c.company || c.name}</div>
      </div>
    );
  }
  return (
    <div style={wrap}>
      <div className="pc-name" aria-hidden style={{ fontSize: mm(min * 0.5), color: p.accent, opacity: 0.16, lineHeight: 0.9, letterSpacing: "-0.05em" }}>{ini}</div>
    </div>
  );
}
