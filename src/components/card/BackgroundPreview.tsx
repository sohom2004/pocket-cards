"use client";

import { useId, type CSSProperties } from "react";
import { DEFAULT_SPEC } from "@/lib/defaults";
import { isDark } from "@/lib/client/color";
import type { CardSpec, SiteLook } from "@/lib/types";
import { EffectLayers } from "./effects";
import { MotionLayer } from "./motion/MotionLayer";
import { cardGeometry } from "./shape";

/** A card's background alone, drawn by the same layers as on the card. It fills the width it is given. */
export function BackgroundPreview({ look, still = false, className = "" }: { look: SiteLook; still?: boolean; className?: string }) {
  const uid = `bp${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  // No words: nothing has to be kept calm for them.
  const spec: CardSpec = { ...DEFAULT_SPEC, layout: "classic", palette: look.palette, background: look.background, content: { name: "", socials: [] } };
  const geo = cardGeometry(spec);
  return (
    <div className={`pc-card overflow-hidden ${still ? "pc-still" : ""} ${className}`} style={{ aspectRatio: `${geo.wMm} / ${geo.hMm}` }} aria-hidden>
      <div className={`pc-face ${isDark(look.palette.background) ? "pc-dark" : "pc-light"}`} style={{ "--c-bg": look.palette.background, "--c-accent": look.palette.accent, "--c-accent2": look.palette.accent2 ?? look.palette.accent, "--pc-wmm": geo.wMm } as CSSProperties}>
        <div className="pc-layer pc-bg">
          <EffectLayers spec={spec} geo={geo} uid={uid} anchor={{ x: 50, y: 50 }} />
          {look.background.motion && <MotionLayer spec={spec} side="front" wMm={geo.wMm} hMm={geo.hMm} layout="classic" still={still} />}
        </div>
      </div>
    </div>
  );
}
