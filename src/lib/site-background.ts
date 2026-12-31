/** Plain words for the background read from a website, and the choice of where it goes. Shared by the wizard and the editor. */
import type { EffectId } from "./catalog";
import { MIN_BACKDROP_CONFIDENCE, MOTION_FAMILIES } from "./motion";
import type { BrandProfile, CardBackground, GenerateRequest, SiteBackgroundUse } from "./types";

/** `photo`: the site's hero photo instead of its background. */
export type BackgroundChoice = SiteBackgroundUse | "photo";

const STILL: Partial<Record<EffectId, string>> = {
  "soft-gradient": "Gradient", mesh: "Gradient", image: "Picture", grid: "Pattern", "dot-matrix": "Pattern", waves: "Pattern", grain: "Fine grain",
};

/** "Moving gradient", "Pattern"… */
export function backgroundLabel({ effect, motion }: CardBackground): string {
  const kind = STILL[effect];
  if (!motion) return kind ?? "Plain colour";
  return kind ? `Moving ${kind.toLowerCase()}` : MOTION_FAMILIES[motion.family].opaque ? "Moving colours" : "Moving lines";
}

/** Why there is no background to offer: the page is plain, or it could not be told what visitors see. */
export const isPlainForSure = ({ backdrop }: BrandProfile) => !!backdrop && backdrop.confidence >= MIN_BACKDROP_CONFIDENCE;

/** The part of a generate request that carries the choice. `found`: the site has a background to use. `ownUrl`: a picture the person uploaded, which goes before the site's photo. */
export function backgroundRequest(choice: BackgroundChoice, found: boolean, photoUrl?: string, ownUrl?: string): Pick<GenerateRequest, "siteBackground" | "referenceImageUrl" | "preferences"> {
  // The photo takes the way every picture background takes, shade included.
  if (choice === "photo") return photoUrl ? { referenceImageUrl: ownUrl ?? photoUrl, preferences: { effect: "image" } } : {};
  return found ? { siteBackground: choice } : {};
}
