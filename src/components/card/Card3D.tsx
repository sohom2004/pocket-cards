"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { CardSpec } from "@/lib/types";
import { isDark, luminance, mix } from "@/lib/client/color";
import { subscribeTilt } from "@/lib/client/native";
import { frameSample, isLowPower } from "@/components/perf";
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
 * finish-dependent sheen, optional glow, and a front/back flip. In the Android app the
 * card follows the phone's own tilt (gyroscope) instead of the idle sway.
 * Everything is driven through CSS variables so React never re-renders on pointer move.
 *
 * Cost model: changing --pc-px / --pc-py / --pc-hover repaints the whole card face (the light
 * is drawn with gradients), while rotating the card is a compositor transform that reuses the
 * painted face. On the low-power tier (see components/perf) the two are separated: the
 * rotation is written straight to the stage every frame and the light variables only a few
 * times a second, so a weak GPU re-rasters the card ~8 times a second instead of 30 to 60.
 */
const LIGHT_MS = 120;
/**
 * Phone tilt (Android app). The app reports -1..1 over 20 degrees of tilt either way; the card
 * reaches its full hover pose at half of that, so an ordinary turn of the wrist is enough,
 * and leans a little further than under a pointer because the phone turns with it.
 */
const TILT_GAIN = 2;
const TILT_REACH = 1.25;
/**
 * One Euro filter for the tilt readings: heavy smoothing while the phone is nearly still (an
 * accelerometer-only phone is noisy), almost none while it is turning, so the card neither
 * shivers nor lags.
 */
const EURO_MIN_HZ = 1.2;
const EURO_BETA = 2;
const euroAlpha = (dt: number, hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
function euro(f: { v: number; d: number; at: number }, v: number, now: number): number {
  if (f.at < 0) { f.v = v; f.d = 0; f.at = now; return v; }
  const dt = Math.max(0.004, Math.min(0.25, (now - f.at) / 1000));
  f.at = now;
  f.d += ((v - f.v) / dt - f.d) * euroAlpha(dt, 1);
  f.v += (v - f.v) * euroAlpha(dt, EURO_MIN_HZ + EURO_BETA * Math.abs(f.d));
  return f.v;
}
const VARS = ["--pc-rx", "--pc-ry", "--pc-px", "--pc-py", "--pc-hover", "--pc-tx", "--pc-ty"] as const;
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
    const rot = el.querySelector<HTMLElement>(":scope > .c3d-rot");
    /** What the card's light was last painted with, and when (low-power tier). */
    const lit = { px: -1, py: -1, h: -1, rx: 0, ry: 0, at: 0 };
    let direct = false;

    const cur = { rx: 0, ry: 0, px: 50, py: 50, h: 0, tx: 0, ty: 0 };
    const vel = { rx: 0, ry: 0, tx: 0, ty: 0 };
    const target = { rx: 0, ry: 0, px: 50, py: 50, h: 0, tx: 0, ty: 0 };
    let hovering = false;
    /** Latest reading from the phone's motion sensors (Android app only): where it points, and when it last moved. */
    const tilt = { on: false, x: 0, y: 0, at: -1e9 };
    const fx = { v: 0, d: 0, at: -1 };
    const fy = { v: 0, d: 0, at: -1 };
    let raf = 0;
    let visible = true;
    let last = 0;
    const t0 = performance.now();
    // Phones: the idle sway runs at ~30 fps. Every frame restyles the whole card, and
    // a slow sway looks the same at half the rate.
    const coarse = window.matchMedia("(hover: none), (pointer: coarse)").matches;
    // (a little under two 60 Hz frames, so timer jitter does not push it to every third frame)
    const minFrameMs = coarse ? 1000 / 30 - 4 : 0;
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
    // Tilting the phone tilts the card. A finger on the card wins while it is down.
    // The app only reports changes, so the pose is kept: a phone held still at an angle keeps
    // the card at that angle.
    const onTilt = (x: number, y: number) => {
      tilt.on = true;
      const now = performance.now();
      tilt.x = euro(fx, Math.max(-1, Math.min(1, x * TILT_GAIN)), now);
      tilt.y = euro(fy, Math.max(-1, Math.min(1, y * TILT_GAIN)), now);
      tilt.at = now;
      wake();
    };

    const tick = (now: number) => {
      // Off screen: stop; the IntersectionObserver wakes the loop when it comes back.
      if (!visible) { raf = 0; return; }
      raf = requestAnimationFrame(tick);
      frameSample(now);
      // Following a moving phone needs every frame; a still phone and the idle sway do not.
      const moving = now - tilt.at < 400;
      if (!moving && now - last < minFrameMs) return;
      // The motion below is tuned per 60 fps frame. On a slow phone, or at the 30 fps idle
      // rate, run it once per frame that should have happened, so it takes the same time.
      const frames = last ? Math.max(0.25, Math.min(6, (now - last) / (1000 / 60))) : 1;
      const tilting = !hovering && tilt.on;
      // Under the phone's tilt the motion advances by the exact time that passed, so uneven
      // frames and 90/120 Hz screens do not make it stutter or speed up.
      const steps = tilting ? Math.ceil(frames) : Math.max(1, Math.round(frames));
      last = now;
      if (tilting) {
        // The phone's pose as the pointer: the same pose and full light as a hover, plus a
        // trace of the idle sway so the materials stay alive when the phone is still.
        const t = (now - t0) / 1000;
        const sway = ambient ? 0.04 : 0;
        const x = Math.max(-1, Math.min(1, tilt.x + Math.sin(t * 0.55) * sway));
        const y = Math.max(-1, Math.min(1, tilt.y + Math.cos(t * 0.4) * sway * 0.6));
        target.ry = x * maxTilt * TILT_REACH;
        target.rx = -y * maxTilt * TILT_REACH * 0.8;
        target.px = (x + 1) * 50;
        target.py = (y + 1) * 50;
        target.h = 1;
        if (magnetic) {
          target.tx = x * 14;
          target.ty = y * 10;
        }
      } else if (!hovering && ambient) {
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
      for (let i = 0; i < steps; i++) {
        // f: how much of a 60 fps frame this step covers (always 1 outside tilt).
        const f = tilting ? Math.min(1, frames - i) : 1;
        const d = f === 1 ? damp : Math.pow(damp, f);
        for (const key of ["rx", "ry", "tx", "ty"] as const) {
          vel[key] = (vel[key] + (target[key] - cur[key]) * k * f) * d;
          cur[key] += vel[key] * f;
        }
        cur.px += (target.px - cur.px) * (1 - Math.pow(1 - 0.14, f));
        cur.py += (target.py - cur.py) * (1 - Math.pow(1 - 0.14, f));
        cur.h += (target.h - cur.h) * (1 - Math.pow(1 - 0.1, f));
      }
      // At rest with nothing to animate: stop until the pointer moves again.
      let stopping = false;
      if (!hovering && !moving && !ambient) {
        const settling = (["rx", "ry", "tx", "ty"] as const).some((k) => Math.abs(target[k] - cur[k]) > 0.01 || Math.abs(vel[k]) > 0.01)
          || Math.abs(target.px - cur.px) > 0.05 || Math.abs(target.py - cur.py) > 0.05 || Math.abs(target.h - cur.h) > 0.002;
        stopping = !settling;
      }
      if (isLowPower() && rot) {
        // Rotation: compositor only, every frame.
        direct = true;
        rot.style.transform = `translate3d(${cur.tx.toFixed(2)}px, ${cur.ty.toFixed(2)}px, 0) rotateX(${cur.rx.toFixed(3)}deg) rotateY(${cur.ry.toFixed(3)}deg)`;
        // Light: repaints the face, so only when it has visibly moved and not too often.
        const changed = Math.abs(cur.px - lit.px) > 0.8 || Math.abs(cur.py - lit.py) > 0.8 || Math.abs(cur.h - lit.h) > 0.03 || Math.abs(cur.rx - lit.rx) > 0.5 || Math.abs(cur.ry - lit.ry) > 0.5;
        if (changed && (stopping || now - lit.at >= LIGHT_MS)) {
          lit.px = cur.px; lit.py = cur.py; lit.h = cur.h; lit.rx = cur.rx; lit.ry = cur.ry; lit.at = now;
          writeVars();
        }
      } else {
        writeVars();
      }
      if (stopping) { cancelAnimationFrame(raf); raf = 0; }
    };
    const writeVars = () => {
      const st = el.style;
      st.setProperty("--pc-rx", cur.rx.toFixed(3));
      st.setProperty("--pc-ry", cur.ry.toFixed(3));
      st.setProperty("--pc-px", cur.px.toFixed(2));
      st.setProperty("--pc-py", cur.py.toFixed(2));
      st.setProperty("--pc-hover", cur.h.toFixed(3));
      st.setProperty("--pc-tx", `${cur.tx.toFixed(2)}px`);
      st.setProperty("--pc-ty", `${cur.ty.toFixed(2)}px`);
    };

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
    });
    io.observe(el);
    const stopTilt = subscribeTilt(onTilt);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointercancel", onLeave);
    wake();
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      stopTilt?.();
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointercancel", onLeave);
      for (const v of VARS) el.style.removeProperty(v);
      if (direct) rot?.style.removeProperty("transform");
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
