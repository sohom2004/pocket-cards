import type { CardSpec } from "../types";
import { sanitizeSvg, validatePath } from "../generator/sanitize";
import { badRequest, forbidden } from "./http";

export const isPremiumSpec = (spec: CardSpec) => !!spec.customShape || spec.format === "custom";

/** Server-side guard for any spec we persist: premium gating + custom shape sanitising. */
export function sanitizeCardSpec(spec: CardSpec, premium: boolean): CardSpec {
  if (isPremiumSpec(spec) && !premium) throw forbidden("premium_required");
  if (spec.format === "custom" && !spec.customShape) throw badRequest("custom_shape_required");
  if (!spec.customShape) return spec;
  if (!validatePath(spec.customShape.path)) throw badRequest("invalid_custom_shape", "path must be a closed SVG path (≤ 8000 chars)");
  const out: CardSpec = { ...spec, customShape: { ...spec.customShape, path: spec.customShape.path.trim() } };
  if (spec.customShape.artwork) {
    const art = sanitizeSvg(spec.customShape.artwork);
    if (art) out.customShape!.artwork = art;
    else delete out.customShape!.artwork;
  }
  return out;
}
