import type { CardSpec } from "@/lib/types";
import { CardRenderer } from "./CardRenderer";
import { cardAspect } from "./shape";
import type { CSSProperties } from "react";

/** Static card preview for grids. Fits any format inside a fixed-ratio stage. */
export function CardThumb({ spec, slug, side = "front", aspect = "16 / 11", still = true, className = "" }: { spec: CardSpec; slug?: string; side?: "front" | "back"; aspect?: string; still?: boolean; className?: string }) {
  return (
    <div className={`pc-fit ${className}`} style={{ aspectRatio: aspect }}>
      <div className="pc-fit-inner" style={{ "--ar": cardAspect(spec) } as CSSProperties}>
        <CardRenderer spec={spec} slug={slug} side={side} still={still} />
      </div>
    </div>
  );
}
