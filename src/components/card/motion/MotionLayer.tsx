"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import { isDark, rgba } from "@/lib/client/color";
import { cleanMotion, inksOn, MOTION_FAMILIES, motionColors, quietStrength, quietZones } from "@/lib/motion";
import type { CardSpec } from "@/lib/types";
import { isLowPower } from "@/components/perf";
import { washPaint } from "../PhotoShade";
import { addRunner } from "./loop";
import { preparePainter, sceneOf, sheet, type Frame, type Scene } from "./paint";
import css from "./MotionLayer.module.css";

interface Props {
  spec: CardSpec;
  side: "front" | "back";
  /** Card size in mm, orientation applied. */
  wMm: number;
  hMm: number;
  /** Layout actually drawn (a round card falls back to "centered"). */
  layout: string;
  /** Show the still frame only. */
  still: boolean;
}

/** False until the first page load has hydrated: only then can a canvas appear after its card. */
let booted = false;

const STILLS_KEPT = 16;
/** Finished still frames, so a gallery or a full print sheet draws each card once. */
const stills = new Map<string, HTMLCanvasElement>();
function stillFrame(key: string, w: number, h: number, scene: Scene): HTMLCanvasElement {
  const hit = stills.get(key);
  if (hit) { stills.delete(key); stills.set(key, hit); return hit; }
  const { canvas: c, ctx } = sheet(w, h);
  preparePainter(w, h, scene)?.(ctx, 0);
  stills.set(key, c);
  if (stills.size > STILLS_KEPT) stills.delete(stills.keys().next().value!);
  return c;
}

let told = false;
/** Browsers limit canvases and their memory. A card without its movement is still a card, so the page goes on. */
function giveUp(canvas: HTMLCanvasElement, cause: unknown) {
  canvas.style.visibility = "hidden";
  if (!told) console.warn("Moving background could not be drawn, the still one stays:", cause);
  told = true;
}

/** Opaque over the text areas, melting away around them. */
function zoneMask(zones: ReturnType<typeof quietZones>): string {
  const rects = zones.map(([x, y, w, h]) => `<rect x='${x.toFixed(1)}' y='${y.toFixed(1)}' width='${w.toFixed(1)}' height='${h.toFixed(1)}'/>`).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><filter id='f' x='-50%' y='-50%' width='200%' height='200%'><feGaussianBlur stdDeviation='7'/></filter><g filter='url(#f)' stroke='#000' stroke-width='10'>${rects}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function Calm({ color, zones }: { color: string; zones: ReturnType<typeof quietZones> }) {
  const mask = zoneMask(zones);
  return <div className="pc-layer" aria-hidden style={{ background: color, maskImage: mask, WebkitMaskImage: mask, maskSize: "100% 100%", WebkitMaskSize: "100% 100%" }} />;
}

const mm = (v: number) => `calc(var(--mm) * ${v})`;

/**
 * The moving part of a card's background, drawn over its normal background effect.
 * The still frame is painted before the browser shows the card; movement starts from that frame.
 */
export function MotionLayer(props: Props) {
  const motion = cleanMotion(props.spec.background.motion);
  if (!motion || motion.off) return null;
  return MOTION_FAMILIES[motion.family].canvas ? <CanvasMotion {...props} /> : <CssMotion {...props} />;
}

function CanvasMotion({ spec, side, wMm, hMm, layout, still }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  /** Where the movement is, so that an edited card moves on from there. */
  const at = useRef(0);
  const key = useMemo(() => JSON.stringify(sceneOf(spec, side, { wMm, hMm }, layout)), [spec, side, wMm, hMm, layout]);
  // The same picture stays the same scene, whatever else on the card changed.
  const scene = useMemo<Scene>(() => JSON.parse(key), [key]);

  useEffect(() => { booted = true; }, []);

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { loop } = MOTION_FAMILIES[scene.motion.family];
    let frame: Frame | null = null;
    let phase = at.current;
    let stop: (() => void) | null = null;

    const size = () => {
      // offsetWidth: not affected by the card's 3D rotation.
      const w = canvas.offsetWidth, h = canvas.offsetHeight;
      if (!w || !h) return null;
      const paper = !!canvas.closest(".print-page");
      const want = paper ? 1500 : w * Math.min(window.devicePixelRatio || 1, 1.75);
      // Steps of 32 px, so resizing a window does not redraw at every pixel.
      const W = Math.min(paper ? 1500 : 960, Math.max(64, Math.ceil(want / 32) * 32));
      return { W, H: Math.max(32, Math.round((W * h) / w)) };
    };
    const resize = () => {
      const s = size();
      if (s && (canvas.width !== s.W || canvas.height !== s.H)) { canvas.width = s.W; canvas.height = s.H; frame = null; }
      return s;
    };
    const rest = () => {
      const s = resize();
      if (!s) return;
      const src = stillFrame(`${key}|${s.W}x${s.H}`, s.W, s.H, scene);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, s.W, s.H);
      ctx.drawImage(src, 0, 0);
      phase = at.current = 0;
    };
    const attempt = (work: () => void) => {
      try {
        work();
        return true;
      } catch (e) {
        stop?.();
        stop = null;
        giveUp(canvas, e);
        return false;
      }
    };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const held = () => still || reduce.matches || isLowPower();
    /** The still picture, or the movement where it was. */
    const paint = () => {
      if (!phase || held() || !resize()) return rest();
      frame ??= preparePainter(canvas.width, canvas.height, scene);
      frame?.(ctx, phase);
    };

    canvas.style.visibility = "";
    if (!attempt(paint)) return;
    if (!booted) {
      // The server sent the card without this canvas: bring it in softly.
      canvas.style.opacity = "0";
      void canvas.offsetWidth;
      canvas.classList.add(css.fade);
    }
    canvas.style.opacity = "1";

    let timer = 0;
    const resized = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const s = size();
        if (!s || (s.W === canvas.width && s.H === canvas.height)) return;
        attempt(paint);
      }, 120);
    });
    resized.observe(canvas);

    const follow = () => {
      stop?.();
      stop = null;
      if (held()) return void attempt(rest);
      stop = addRunner({
        el: canvas,
        rest: () => void attempt(rest),
        step: (dt) => void attempt(() => {
          frame ??= preparePainter(canvas.width, canvas.height, scene);
          phase = (phase + (dt * scene.motion.speed) / loop) % 1;
          at.current = phase;
          frame?.(ctx, phase);
        }),
      });
    };
    follow();
    reduce.addEventListener("change", follow);
    return () => {
      stop?.();
      reduce.removeEventListener("change", follow);
      resized.disconnect();
      window.clearTimeout(timer);
    };
  }, [scene, key, still]);

  return <canvas ref={ref} aria-hidden className={css.canvas} data-motion={scene.motion.family} style={{ opacity: 0 }} />;
}

const NOISE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 1.4 -.4'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E")`;

/** Sliding gradients and patterns, slow zoom and grain need no canvas: the compositor moves one layer. */
function CssMotion({ spec, side, wMm, hMm, layout, still }: Props) {
  const m = cleanMotion(spec.background.motion)!;
  const p = spec.palette;
  const bg = spec.background;
  const time = `${(MOTION_FAMILIES[m.family].loop / m.speed).toFixed(2)}s`;
  const moving = still ? "" : css.moving;
  const rad = ((m.direction - 90) * Math.PI) / 180;
  const colors = motionColors(bg, p);

  if (m.family === "grain") {
    return <div className="pc-layer" aria-hidden><div className={`${css.grain} ${moving}`} data-motion="grain" style={{ "--t": time, backgroundImage: NOISE, opacity: 0.12 + m.density * 0.2, mixBlendMode: isDark(p.background) ? "soft-light" : "multiply" } as CSSProperties} /></div>;
  }

  if (m.family === "zoom") {
    if (!bg.imageUrl) return null;
    const style = { "--t": time, "--to": (1.08 + m.scale * 0.08).toFixed(3), "--dx": `${(Math.cos(rad) * -2.5).toFixed(2)}%`, "--dy": `${(Math.sin(rad) * -2.5).toFixed(2)}%`, backgroundImage: `url("${bg.imageUrl}")` } as CSSProperties;
    return (
      <div className="pc-layer" aria-hidden>
        <div className={`${css.picture} ${moving}`} data-motion="zoom" style={style} />
        {/* The same wash as the still "image" effect. */}
        <div className="pc-layer" style={{ background: washPaint(spec) }} />
      </div>
    );
  }

  // pan: a pattern moves by exactly one tile, a gradient by exactly half of its doubled width.
  const patterned = ["grid", "dot-matrix"].includes(bg.effect);
  const quiet = quietStrength(inksOn(spec), p.background, patterned ? [] : colors, 5.4);
  if (patterned) {
    const tile = 5 * m.scale, ink = rgba(colors[0], 0.16 + bg.intensity * 0.3);
    const image = bg.effect === "grid" ? `linear-gradient(${ink} ${mm(0.12)}, transparent ${mm(0.12)}), linear-gradient(90deg, ${ink} ${mm(0.12)}, transparent ${mm(0.12)})` : `radial-gradient(circle, ${ink} ${mm(0.3)}, transparent ${mm(0.36)})`;
    return (
      <div className="pc-layer" aria-hidden style={{ background: p.background }}>
        <div className={`pc-layer ${css.tiles} ${moving}`} data-motion="pan" style={{ inset: mm(-tile), backgroundImage: image, backgroundSize: `${mm(tile)} ${mm(tile)}`, "--t": `${(8 / m.speed).toFixed(2)}s`, "--dx": mm(Math.round(Math.cos(rad)) * tile), "--dy": mm(Math.round(Math.sin(rad)) * tile) } as CSSProperties} />
      </div>
    );
  }
  const stops = [...colors, colors[0]].map((c, i, all) => `${c} ${((i / (all.length - 1)) * 50).toFixed(1)}%`);
  const twice = [...stops, ...[...colors, colors[0]].slice(1).map((c, i, all) => `${c} ${(50 + ((i + 1) / all.length) * 50).toFixed(1)}%`)];
  return (
    <div className="pc-layer" aria-hidden style={{ background: p.background }}>
      <div className={css.slideTurn} style={{ transform: `rotate(${(m.direction - 90).toFixed(1)}deg)` }}>
        <div className={`${css.slide} ${css.back} ${moving}`} data-motion="pan" style={{ "--t": time, background: `linear-gradient(90deg, ${twice.join(", ")})` } as CSSProperties} />
      </div>
      {quiet > 0 && <Calm color={rgba(p.background, quiet)} zones={quietZones(spec, layout, { wMm, hMm }, side)} />}
    </div>
  );
}
