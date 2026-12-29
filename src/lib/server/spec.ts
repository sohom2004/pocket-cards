import { customShapeBox } from "../custom-shape";
import type { CardSpec } from "../types";
import { sanitizeSvg, validatePath } from "../generator/sanitize";
import { badRequest, forbidden } from "./http";

export const isPremiumSpec = (spec: CardSpec) => !!spec.customShape || spec.format === "custom";

/**
 * Server-side guard for any spec we persist: premium gating + custom shape sanitising. `stored` is the card
 * as it was saved before: artwork that was accepted then, in the same box, is kept, also when the rules have changed since.
 */
export function sanitizeCardSpec(spec: CardSpec, premium: boolean, stored?: CardSpec): CardSpec {
  if (isPremiumSpec(spec) && !premium) throw forbidden("premium_required");
  if (spec.format === "custom" && !spec.customShape) throw badRequest("custom_shape_required");
  if (!spec.customShape) return spec;
  if (!validatePath(spec.customShape.path)) throw badRequest("invalid_custom_shape", "path must be a closed SVG path (≤ 8000 chars)");
  const out: CardSpec = { ...spec, customShape: { ...spec.customShape, path: spec.customShape.path.trim() } };
  const { artwork } = spec.customShape;
  const box = customShapeBox(spec.customShape), before = stored?.customShape;
  const boxBefore = before && customShapeBox(before);
  const same = before?.artwork === artwork && boxBefore?.w === box.w && boxBefore.h === box.h;
  if (artwork?.trim() && !same) {
    const art = sanitizeSvg(artwork, { box });
    if (!art) throw badRequest("artwork_not_accepted", "The artwork is too complex to draw, or nothing in it can be used. The card was not saved.");
    out.customShape!.artwork = art;
  }
  return out;
}
