"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { CardSpec } from "@/lib/types";
import { isDark, luminance, mix } from "@/lib/client/color";
import { CardRenderer } from "./CardRenderer";
import { cardAspect } from "./shape";

export interface Card3DProps {
  spec: CardSpec;
  slug?: string;
  /** Controlled flip state. Omit for internal state. */
  flipped?: boolean;
  onFlippedChange?: (flipped: boolean) => void;
  /** Clicking the card flips it (always on when spec.animation === "flip"). */
  flipOnClick?: boolean;
  /** Soft glow behind the card derived from the palette accent. */
  glow?: boolean;
  /** Gentle idle sway so materials catch light without a pointer (touch devices). */
  ambient?: boolean;
  /** Freeze everything (no tilt, still effects). */
  still?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** A near-black accent cannot glow on a black canvas: lift it until it carries light. */
const lit = (hex: string) => {
  const l = luminance(hex);
  return l >= 0.2 ? hex : mix(hex, "#ffffff", Math.min(0.5, (0.2 - l) * 3));
};

/** Bloom colours for a card: its accent, then what its own surface would bounce back. */
export function glowColors(palette: CardSpec["palette"]): [string, string] {
  const second = isDark(palette.background)
    ? (palette.accent2 ?? mix(palette.accent, palette.surface, 0.5))
    : mix(palette.background, palette.accent, 0.3);
  return [lit(palette.accent), lit(second)];
}

const TILT: Record<string, number> = { tilt: 15, parallax: 13, magnetic: 11, none: 6 };

/**
 * 3D stage for a card: pointer-following tilt with moving specular light,
 * finish-dependent sheen, optional glow, and a front/back flip.
 * Everything is driven through CSS variables so React never re-renders on pointer move.
 */
export function Card3D({ spec, slug, flipped, onFlippedChange, flipOnClick, glow = true, ambient = true, still = false, className = "", style }: Card3DProps) {
  const root = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState(false);
  const isFlipped = flipped ?? inner;
  const hasBack = spec.back?.enabled !== false;
  const canFlip = hasBack && (flipOnClick || spec.animation === "flip");
  const maxTilt = TILT[spec.animation] ?? 9;
  const magnetic = spec.animation === "magnetic";

  const toggle = useCallback(() => {
    if (!canFlip) return;
    const next = !isFlipped;
    setInner(next);
    onFlippedChange?.(next);
  }, [canFlip, isFlipped, onFlippedChange]);

  useEffect(() => {
    const el = root.current;
    if (!el || still) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;

    const cur = { rx: 0, ry: 0, px: 50, py: 50, h: 0, tx: 0, ty: 0 };
    const vel = { rx: 0, ry: 0, tx: 0, ty: 0 };
    const target = { rx: 0, ry: 0, px: 50, py: 50, h: 0, tx: 0, ty: 0 };
    let hovering = false;
    let raf = 0;
    let visible = true;
    let last = 0;
    const t0 = performance.now();
    // Phones: the idle sway runs at ~30 fps. Every frame restyles the whole card, and
    // a slow sway looks the same at half the rate.
    const coarse = window.matchMedia("(hover: none), (pointer: coarse)").matches;
    const minFrameMs = coarse ? 1000 / 30 : 0;
    const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
      hovering = true;
      target.ry = nx * maxTilt;
      target.rx = -ny * maxTilt * 0.8;
      target.px = (nx + 1) * 50;
      target.py = (ny + 1) * 50;
      target.h = 1;
      if (magnetic) {
        target.tx = nx * 14;
        target.ty = ny * 10;
      }
      wake();
    };
    const onLeave = () => {
      hovering = false;
      target.rx = target.ry = target.tx = target.ty = 0;
      target.h = 0;
      wake();
    };

    const tick = (now: number) => {
      // Off screen: stop; the IntersectionObserver wakes the loop when it comes back.
      if (!visible) { raf = 0; return; }
      raf = requestAnimationFrame(tick);
      if (now - last < minFrameMs) return;
      last = now;
      if (!hovering && ambient) {
        const t = (now - t0) / 1000;
        target.ry = Math.sin(t * 0.55) * maxTilt * 0.42;
        target.rx = Math.cos(t * 0.4) * maxTilt * 0.2;
        target.px = 50 + Math.sin(t * 0.55) * 34;
        target.py = 42 + Math.cos(t * 0.4) * 22;
        target.h = 0.55;
      }
      // soft spring for rotation / drift, simple easing for light
      const k = magnetic ? 0.055 : 0.085;
      const damp = magnetic ? 0.8 : 0.74;
      for (const key of ["rx", "ry", "tx", "ty"] as const) {
        vel[key] = (vel[key] + (target[key] - cur[key]) * k) * damp;
        cur[key] += vel[key];
      }
      cur.px += (target.px - cur.px) * 0.14;
      cur.py += (target.py - cur.py) * 0.14;
      cur.h += (target.h - cur.h) * 0.1;
      const st = el.style;
      st.setProperty("--pc-rx", cur.rx.toFixed(3));
      st.setProperty("--pc-ry", cur.ry.toFixed(3));
      st.setProperty("--pc-px", cur.px.toFixed(2));
      st.setProperty("--pc-py", cur.py.toFixed(2));
      st.setProperty("--pc-hover", cur.h.toFixed(3));
      st.setProperty("--pc-tx", `${cur.tx.toFixed(2)}px`);
      st.setProperty("--pc-ty", `${cur.ty.toFixed(2)}px`);
      // At rest with nothing to animate: stop until the pointer moves again.
      if (!hovering && !ambient) {
        const moving = (["rx", "ry", "tx", "ty"] as const).some((k) => Math.abs(target[k] - cur[k]) > 0.01 || Math.abs(vel[k]) > 0.01)
          || Math.abs(target.px - cur.px) > 0.05 || Math.abs(target.py - cur.py) > 0.05 || Math.abs(target.h - cur.h) > 0.002;
        if (!moving) { cancelAnimationFrame(raf); raf = 0; }
      }
    };

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
    });
    io.observe(el);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointercancel", onLeave);
    wake();
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointercancel", onLeave);
      for (const v of ["--pc-rx", "--pc-ry", "--pc-px", "--pc-py", "--pc-hover", "--pc-tx", "--pc-ty"]) el.style.removeProperty(v);
    };
  }, [maxTilt, magnetic, ambient, still]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle();
    }
  };

  const [glow1, glow2] = glowColors(spec.palette);
  const vars = { "--c3d-glow": glow1, "--c3d-glow2": glow2, ...style } as CSSProperties;

  return (
    <div ref={root} className={`c3d ${className}`} style={vars}>
      {glow && <div className="c3d-glow" aria-hidden />}
      <div className="c3d-rot">
        <div
          className="c3d-flip"
          data-flipped={isFlipped}
          {...(canFlip
            ? { role: "button", tabIndex: 0, "aria-label": isFlipped ? "Show front of card" : "Show back of card", "aria-pressed": isFlipped, onClick: toggle, onKeyDown: onKey, style: { cursor: "pointer" } }
            : {})}
        >
          <div className="c3d-front" aria-hidden={isFlipped}>
            <CardRenderer spec={spec} slug={slug} interactive={!still} still={still} />
          </div>
          {hasBack && (
            <div className="c3d-back" aria-hidden={!isFlipped}>
              <CardRenderer spec={spec} slug={slug} side="back" interactive={!still} still={still} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Fits a card of any aspect ratio (landscape, portrait, round) inside a box. */
export function CardFit({ spec, aspect = "16 / 11", className = "", children, style }: { spec: CardSpec; aspect?: string | null; className?: string; children: React.ReactNode; style?: CSSProperties }) {
  return (
    <div className={`pc-fit ${className}`} style={{ ...(aspect ? { aspectRatio: aspect } : {}), ...style }}>
      <div className="pc-fit-inner" style={{ "--ar": cardAspect(spec) } as CSSProperties}>
        {children}
      </div>
    </div>
  );
}
