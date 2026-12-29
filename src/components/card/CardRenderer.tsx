import { useId, type CSSProperties, type ReactNode } from "react";
import { getFont, getTypography } from "@/lib/catalog";
import type { CardSpec } from "@/lib/types";
import { isDark, mix, readableOn, rgba } from "@/lib/client/color";
import { EffectLayers } from "./effects";
import { cardGeometry, seeded, type CardGeometry } from "./shape";
import { customShapeBox } from "@/lib/custom-shape";
import { scopeIds } from "@/lib/scope-ids";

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

type Tier = "tiny" | "compact" | "regular";

const mm = (v: number) => `calc(var(--mm) * ${Math.round(v * 100) / 100})`;

function initials(name: string, company?: string) {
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
};
const PORTRAIT_ZONES: Array<[number, number, number, number]> = [[6, 26, 88, 71], [6, 3, 50, 22]];

function artMask(layout: string, portrait: boolean): string {
  const zones = portrait ? PORTRAIT_ZONES : TEXT_ZONES[layout] ?? [[8, 10, 84, 80]];
  // Alpha mask: artwork visible around the edges, gone behind text, with a wide soft falloff so
  // nothing reads as a cut-out block.
  const rects = zones.map(([x, y, w, h]) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' rx='8' fill='black'/>`).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><defs><filter id='f' x='-30%' y='-30%' width='160%' height='160%'><feGaussianBlur stdDeviation='4.5'/></filter><mask id='m'><rect width='100' height='100' fill='white'/><g filter='url(%23f)'>${rects}</g></mask></defs><rect width='100' height='100' fill='white' mask='url(%23m)'/></svg>`;
  return `url("data:image/svg+xml,${svg.replace(/"/g, "'").replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
}

const stripUrl = (u: string) => u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");

function contactLines(spec: CardSpec): string[] {
  const c = spec.content;
  const out: string[] = [];
  const seen = new Set<string>();
  // The same URL often arrives as both the website and a social link: show it once.
  const add = (line: string | undefined, key = line) => {
    const k = (key ?? "").trim().toLowerCase();
    if (!line?.trim() || !k || seen.has(k)) return;
    seen.add(k);
    out.push(line.trim());
  };
  add(c.email);
  add(c.phone);
  if (c.website) add(stripUrl(c.website), stripUrl(c.website));
  for (const s of c.socials ?? []) if (s.url) add(s.label || stripUrl(s.url), stripUrl(s.url));
  add(c.address);
  return out;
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
  const p = spec.palette;
  const typo = getTypography(spec.typography);
  const displayFont = getFont(typo.display);
  const bodyFont = getFont(typo.body);
  const dark = isDark(p.background);
  const bleed = Math.max(0, bleedMm);
  const totalW = geo.wMm + bleed * 2;
  const totalH = geo.hMm + bleed * 2;
  const clipped = bleed === 0;
  const layout = geo.shape === "circle" && ["classic", "corner", "stacked", "split", "sidebar", "monogram"].includes(spec.layout) ? "centered" : spec.layout;
  const anchor = haloAnchor(layout, geo.portrait);

  const faceStyle = {
    "--c-bg": p.background,
    "--c-surface": p.surface,
    "--c-ink": p.ink,
    "--c-muted": p.muted,
    "--c-accent": p.accent,
    "--c-accent2": p.accent2 ?? mix(p.accent, p.background, 0.5),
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
          <EffectLayers spec={spec} geo={geo} uid={`${uid}${side}`} anchor={side === "front" ? anchor : { x: 50, y: 50 }} />
        </div>

        {anim === "breathe" && <div className="pc-layer pc-breathe" />}

        {spec.customShape?.artwork && side === "front" && (
          <svg className="pc-layer pc-art" style={{ inset: mm(bleed), maskImage: artMask(layout, geo.portrait), WebkitMaskImage: artMask(layout, geo.portrait), maskSize: "100% 100%", WebkitMaskSize: "100% 100%" } as CSSProperties} viewBox={`0 0 ${customShapeBox(spec.customShape).w} ${customShapeBox(spec.customShape).h}`} preserveAspectRatio="none" aria-hidden dangerouslySetInnerHTML={{ __html: scopeIds(spec.customShape.artwork, `${uid}-art-`) }} />
        )}

        {spec.finish === "matte" && <div className="pc-layer pc-matte" style={{ background: dark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)" }} />}
        {spec.finish === "soft-touch" && <div className="pc-layer pc-soft-touch" />}

        <div className="pc-trim">
          <div className="pc-content">{side === "front" ? <Front spec={spec} geo={geo} layout={layout} /> : <Back spec={spec} geo={geo} slug={slug} />}</div>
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
  /** Type scale relative to a 54 mm card. */
  s: number;
  tier: Tier;
  lines: string[];
  maxLines: number;
  role: string;
  ini: string;
  /** Shrink factor that keeps a long name on the card at a given em size. */
  fit: (emSize: number) => number;
  /** Strength (0–1) of the "halo" effect's ring, or null when the card uses another effect. */
  halo: number | null;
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

function Name({ x, size = 1.9, style }: { x: FrontCtx; size?: number; style?: CSSProperties }) {
  return (
    <div className="pc-name pc-foil" style={{ fontSize: `${size * x.fit(size)}em`, ...style }}>
      {x.c.name}
    </div>
  );
}

function Role({ x, style }: { x: FrontCtx; style?: CSSProperties }) {
  if (!x.role) return null;
  return (
    <div className="pc-body pc-label pc-emboss" style={{ color: x.p.muted, marginTop: "0.5em", fontSize: "0.98em", overflowWrap: "anywhere", ...style }}>
      {x.role}
    </div>
  );
}

function Tagline({ x, style }: { x: FrontCtx; style?: CSSProperties }) {
  if (!x.c.tagline || x.tier !== "regular") return null;
  return (
    <div className="pc-body" style={{ color: x.p.muted, fontSize: "0.92em", fontStyle: "italic", opacity: 0.9, marginTop: "0.7em", ...style }}>
      {x.c.tagline}
    </div>
  );
}

function Contacts({ x, max, align = "left", inline = false, style }: { x: FrontCtx; max?: number; align?: "left" | "right" | "center"; inline?: boolean; style?: CSSProperties }) {
  const shown = x.lines.slice(0, max ?? x.maxLines);
  if (shown.length === 0) return null;
  if (inline)
    return (
      <div className="pc-body" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: "0.9em", rowGap: "0.25em", fontSize: "0.92em", color: x.p.ink, opacity: 0.88, ...style }}>
        {shown.map((l, i) => (
          <span key={i} className="pc-truncate">{l}</span>
        ))}
      </div>
    );
  return (
    <div className="pc-body" style={{ display: "flex", flexDirection: "column", gap: "0.32em", fontSize: "0.92em", textAlign: align, alignItems: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start", minWidth: 0, maxWidth: "100%", color: x.p.ink, ...style }}>
      {shown.map((l, i) => (
        <span key={i} className="pc-truncate" style={{ opacity: i === 0 ? 0.95 : 0.8 }}>{l}</span>
      ))}
    </div>
  );
}

function Logo({ x, h = 8, color, wordmark = true }: { x: FrontCtx; h?: number; color?: string; wordmark?: boolean }) {
  const { c, p, s } = x;
  if (c.logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    const img = <img src={c.logoUrl} alt={c.company ? `${c.company} logo` : "Logo"} style={{ height: mm(h * s), maxWidth: mm(30 * s), objectFit: "contain", objectPosition: "left center", display: "block" }} />;
    if (x.halo === null) return img;
    return (
      <div style={{ position: "relative", zIndex: 0, width: "fit-content" }}>
        <HaloRing x={x} r={h * s * 0.95} />
        {img}
      </div>
    );
  }
  // Halo cards without a logo image wear the ring around a compact monogram; a ring around
  // a long wordmark would cut through it (the company still reads in the role line).
  if (x.halo !== null && x.ini) {
    const r = h * s * 0.66;
    return (
      <HaloSlot x={x} r={r}>
        <Mark x={x} size={r * 0.78} color={color ?? p.ink} style={{ letterSpacing: "0.02em" }} />
      </HaloSlot>
    );
  }
  if (!wordmark || !c.company) return null;
  return (
    <div className="pc-body pc-emboss" style={{ display: "flex", alignItems: "center", gap: "0.55em", color: color ?? p.ink, fontWeight: 600, fontSize: "1em", letterSpacing: "0.01em" }}>
      <span style={{ width: "0.62em", height: "0.62em", borderRadius: "50%", background: p.accent, flex: "none" }} />
      <span className="pc-truncate">{c.company}</span>
    </div>
  );
}

/** Monogram. maxWidth (mm) shrinks it so wide initials never wrap onto two lines. */
function Mark({ x, size, color, style, maxWidth }: { x: FrontCtx; size: number; color?: string; style?: CSSProperties; maxWidth?: number }) {
  const fitted = maxWidth ? Math.min(size, maxWidth / Math.max(1, x.ini.length * 0.74)) : size;
  return (
    <div className="pc-name" style={{ fontSize: mm(fitted), color: color ?? x.p.accent, lineHeight: 0.86, whiteSpace: "nowrap", letterSpacing: "-0.03em", ...style }} aria-hidden>
      {x.ini}
    </div>
  );
}

function Front({ spec, geo, layout }: { spec: CardSpec; geo: CardGeometry; layout: string }) {
  const c = spec.content;
  const p = spec.palette;
  const min = Math.min(geo.wMm, geo.hMm);
  const tier: Tier = min <= 30 ? "tiny" : min <= 42 ? "compact" : "regular";
  const s = Math.max(0.6, Math.min(1.08, min / 54));
  const padX = 5.6 * s + geo.padX;
  const padY = 5.2 * s + geo.padY;
  const pad: CSSProperties = { padding: `${mm(padY)} ${mm(padX)}` };
  const landscape = geo.wMm >= geo.hMm * 1.15;
  const lines = contactLines(spec);
  const maxLines = tier === "tiny" ? 1 : tier === "compact" ? 2 : geo.portrait ? 5 : 4;
  const role = [c.title, c.company].filter(Boolean).join(" · ");
  const onAccent = readableOn(p.accent, p.background, p.ink, "#0b0b0d", "#ffffff");
  const ini = initials(c.name, c.company);
  // keep long names on the card
  const availMm = (geo.wMm - padX * 2) * (layout === "split" && landscape ? 0.6 : layout === "sidebar" ? 0.84 : 1);
  const fit = (emSize: number) => {
    const longest = Math.max(...(c.name || "").split(/\s+/).map((w) => w.length), 1);
    const whole = (c.name || "").length;
    const charMm = emSize * 2.35 * s * 0.56;
    const oneLine = availMm / Math.max(whole * charMm, 0.01);
    const perWord = availMm / Math.max(longest * charMm, 0.01);
    const k = tier === "regular" && !landscape ? Math.min(1, perWord) : Math.min(1, Math.max(oneLine, Math.min(perWord, 0.82)));
    return Math.max(0.5, k);
  };

  const base: CSSProperties = { fontSize: `${s}em`, width: "100%", height: "100%", position: "relative" };

  const halo = spec.background.effect === "halo" ? Math.max(0, Math.min(1, spec.background.intensity ?? 0.6)) : null;
  const x: FrontCtx = { c, p, s, tier, lines, maxLines, role, ini, fit, halo };

  let body: ReactNode;

  switch (layout) {
    case "centered":
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
          {tier !== "tiny" && (c.logoUrl || tier === "regular") && <div style={{ marginBottom: "1.1em" }}><Logo x={x} h={7} /></div>}
          <Name x={x} size={tier === "tiny" ? 1.7 : 2.15} />
          <Role x={x} />
          {tier !== "tiny" && <div style={{ width: mm(9 * s), height: mm(0.22), background: p.accent, margin: "1em 0 0.9em", opacity: 0.9 }} />}
          <Contacts x={x} inline max={tier === "tiny" ? 1 : tier === "compact" ? 2 : 3} style={tier === "tiny" ? { marginTop: "0.6em" } : undefined} />
        </div>
      );
      break;

    case "split": {
      const row = landscape;
      body = (
        <div style={{ ...base, display: "flex", flexDirection: row ? "row" : "column" }}>
          <div style={{ flex: row ? "0 0 36%" : "0 0 32%", background: p.accent, color: onAccent, display: "flex", alignItems: "center", justifyContent: "center", padding: mm(3 * s), paddingLeft: row ? mm(3 * s + geo.padX * 0.7) : undefined, position: "relative" }}>
            <div style={{ position: "relative", zIndex: 0 }}>
              <HaloRing x={x} r={Math.min(geo.hMm, geo.wMm) * (row ? 0.25 : 0.15)} color={onAccent} />
              {c.logoUrl ? <Logo x={{ ...x, halo: null }} h={11} /> : <Mark x={x} size={Math.min(geo.hMm, geo.wMm) * (row ? 0.34 : 0.2)} color={onAccent} maxWidth={row ? geo.wMm * 0.36 - 6 * s - geo.padX * 0.7 - 4 : geo.wMm - 12} />}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", justifyContent: "center", padding: `${mm(padY * 0.8)} ${mm(padX)} ${mm(padY * 0.8)} ${mm(row ? 5.5 * s : padX)}` }}>
            <Name x={x} size={1.7} />
            <Role x={x} />
            {tier !== "tiny" && <Contacts x={x} max={tier === "compact" ? 2 : 3} style={{ marginTop: "1.2em" }} />}
          </div>
        </div>
      );
      break;
    }

    case "corner":
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <Name x={x} size={1.55} />
            {tier !== "tiny" && <Role x={x} />}
          </div>
          <Contacts x={x} max={1} align="right" style={{ alignSelf: "flex-end" }} />
          {halo !== null && <HaloSlot x={x} r={(tier === "regular" ? 7.5 : 5.5) * s} style={{ position: "absolute", right: mm(padX + 2 * s), top: mm(padY + 2 * s) }} />}
        </div>
      );
      break;

    case "stacked":
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1.5em" }}>
            {tier !== "tiny" && <div style={{ minWidth: 0, flex: "0 1 auto" }}><Logo x={x} h={6} /></div>}
            <Contacts x={x} max={tier === "regular" ? 3 : 1} align={tier === "tiny" ? "left" : "right"} style={{ marginLeft: tier === "tiny" ? 0 : "auto" }} />
          </div>
          <div>
            {tier !== "tiny" && <Role x={x} style={{ marginTop: 0, marginBottom: "0.55em" }} />}
            <Name x={x} size={tier === "tiny" ? 2 : tier === "compact" ? 2.5 : 3} style={{ lineHeight: 0.96 }} />
          </div>
        </div>
      );
      break;

    case "monogram": {
      const wide = ["unbounded", "syne"].includes(getTypography(spec.typography).display) ? 0.72 : 1;
      const size = (landscape ? Math.min(geo.hMm * 0.8, geo.wMm * 0.3) : Math.min(geo.wMm * 0.5, geo.hMm * 0.36)) * wide;
      body = (
        <div style={{ ...base }}>
          <div className="pc-foil pc-name" aria-hidden style={{ position: "absolute", fontSize: mm(size), lineHeight: 0.8, color: p.accent, opacity: 0.92, ...(landscape ? { right: mm(padX * 0.7), top: "50%", transform: "translateY(-50%)" } : { left: "50%", top: mm(padY), transform: "translateX(-50%)" }), letterSpacing: "-0.05em", zIndex: 0, whiteSpace: "nowrap" }}>
            <HaloRing x={x} r={size * 0.6} />
            {ini}
          </div>
          <div style={{ position: "absolute", inset: 0, ...pad, display: "flex", flexDirection: "column", justifyContent: landscape ? "space-between" : "flex-end", maxWidth: landscape ? "54%" : "100%" }}>
            {landscape && tier !== "tiny" && <Logo x={x} h={6} />}
            <div>
              <Name x={x} size={1.5} />
              <Role x={x} />
              {tier !== "tiny" && <Contacts x={x} max={tier === "compact" ? 1 : 3} style={{ marginTop: "1em" }} />}
            </div>
          </div>
        </div>
      );
      break;
    }

    case "sidebar": {
      const strip = 10.5 * s + (geo.shape === "pill" && !geo.portrait ? geo.padX * 0.8 : 0);
      const vertical = c.website ? stripUrl(c.website) : c.company;
      body = (
        <div style={{ ...base, display: "flex" }}>
          <div style={{ flex: `0 0 ${mm(strip)}`, background: p.accent, color: onAccent, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "space-between", padding: `${mm(padY * 0.8)} 0`, paddingLeft: geo.shape === "pill" && !geo.portrait ? mm(geo.padX * 0.5) : 0 }}>
            <HaloSlot x={x} r={halo !== null ? 4.3 * s : 3.25 * s} color={onAccent}>
              {c.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.logoUrl} alt="" style={{ width: mm(6.5 * s * (halo !== null ? 0.8 : 1)), height: mm(6.5 * s * (halo !== null ? 0.8 : 1)), objectFit: "contain" }} />
              ) : (
                <Mark x={x} size={(halo !== null ? 3.3 : 4.2) * s} color={onAccent} />
              )}
            </HaloSlot>
            {tier !== "tiny" && vertical && (
              <div className="pc-body pc-label" style={{ writingMode: "vertical-rl", transform: "rotate(180deg)", fontSize: "0.78em", opacity: 0.85, whiteSpace: "nowrap", overflow: "hidden", maxHeight: "62%" }}>{vertical}</div>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: `${mm(padY)} ${mm(padX)} ${mm(padY)} ${mm(5 * s)}` }}>
            <div>
              <Name x={x} size={1.75} />
              <Role x={x} />
              <Tagline x={x} />
            </div>
            <Contacts x={x} max={tier === "tiny" ? 1 : tier === "compact" ? 2 : 3} />
          </div>
        </div>
      );
      break;
    }

    case "badge": {
      const d = tier === "tiny" ? 9 : tier === "compact" ? 12 : landscape ? 15 * s : 22 * s;
      const rowBadge = tier !== "regular" && landscape;
      body = (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: rowBadge ? "row" : "column", alignItems: "center", justifyContent: "center", textAlign: rowBadge ? "left" : "center", gap: rowBadge ? mm(4 * s) : mm(2.6 * s) }}>
          <div style={{ position: "relative", zIndex: 0, flex: "none" }}>
          <HaloRing x={x} r={d / 2 + 1.7} />
          <div style={{ width: mm(d), height: mm(d), flex: "none", borderRadius: "50%", overflow: "hidden", display: "grid", placeItems: "center", background: rgba(p.accent, 0.14), boxShadow: `0 0 0 ${mm(0.28)} ${p.accent}, 0 0 0 ${mm(1)} ${rgba(p.accent, 0.16)}` }}>
            {c.avatarUrl || c.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={c.avatarUrl || c.logoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: c.avatarUrl ? "cover" : "contain", padding: c.avatarUrl ? 0 : "16%" }} />
            ) : (
              <Mark x={x} size={d * 0.4} />
            )}
          </div>
          </div>
          <div style={{ minWidth: 0, maxWidth: "100%" }}>
            <Name x={x} size={1.6} />
            <Role x={x} />
            {tier !== "tiny" && <Contacts x={x} max={tier === "compact" ? 1 : 2} align={rowBadge ? "left" : "center"} style={{ marginTop: "0.8em" }} />}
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
          <div style={{ minWidth: 0, alignSelf: "stretch", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            {tier !== "tiny" ? <Logo x={x} h={5} /> : <span />}
            <div>
              <Name x={x} size={1.6} />
              <Role x={x} />
            </div>
          </div>
          <Contacts x={x} align="right" max={tier === "tiny" ? 1 : 3} style={{ flex: "0 1 46%" }} />
        </div>
      ) : (
        <div style={{ ...base, ...pad, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <div>
            <Logo x={x} h={7} />
            <div style={{ marginTop: c.logoUrl || c.company ? mm(4.2 * s) : 0 }}>
              <Name x={x} size={1.9} />
              <Role x={x} />
              {!landscape && <Tagline x={x} />}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: mm(4) }}>
            <Contacts x={x} max={geo.portrait ? 4 : 3} />
            {landscape && c.tagline && (
              <div className="pc-body" style={{ color: p.muted, fontSize: "0.86em", fontStyle: "italic", textAlign: "right", maxWidth: "44%" }}>{c.tagline}</div>
            )}
          </div>
        </div>
      );
    }
  }

  return body;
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
  const ini = initials(c.name, c.company);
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
          <div className="pc-name pc-foil" style={{ fontSize: "1.15em" }}>{c.name}</div>
          {(c.website || c.company) && <div className="pc-body pc-label" style={{ color: p.muted, fontSize: "0.82em", marginTop: "0.4em" }}>{c.website ? stripUrl(c.website) : c.company}</div>}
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
        {c.company && !tiny && <div className="pc-body pc-label pc-emboss" style={{ color: p.muted, fontSize: "0.9em" }}>{c.company}</div>}
      </div>
    );
  }
  if (style === "text") {
    return (
      <div style={wrap}>
        <div className="pc-name pc-foil" style={{ fontSize: tiny ? "1.3em" : "1.7em", lineHeight: 1.15, maxWidth: "88%" }}>{spec.back.text || c.tagline || c.company || c.name}</div>
      </div>
    );
  }
  return (
    <div style={wrap}>
      <div className="pc-name" aria-hidden style={{ fontSize: mm(min * 0.5), color: p.accent, opacity: 0.16, lineHeight: 0.9, letterSpacing: "-0.05em" }}>{ini}</div>
    </div>
  );
}
