/**
 * The colours a card had before a photo turned them light or dark, so that taking the photo off brings them back.
 * Kept in the browser tab: they outlive a reload, and are of no use to anyone but the person editing.
 */
import type { CardPalette, CardSpec } from "../types";

export type ColoursBefore = Pick<CardSpec, "palette" | "background">;

const keyOf = (cardId: string) => `pocket-cards:colours-before:${cardId}`;
/** Saving a card may put its colours in another order. */
const same = (a: CardPalette, b: CardPalette) => (["background", "surface", "ink", "muted", "accent", "accent2"] as const).every((k) => a[k] === b[k]);

/** `turned` are the colours the photo brought, `before` the card without it. */
export function keepColoursBefore(cardId: string, turned: CardPalette, before: ColoursBefore): void {
  try {
    sessionStorage.setItem(keyOf(cardId), JSON.stringify({ turned, before: { palette: before.palette, background: before.background } }));
  } catch (e) {
    console.warn("The colours from before the photo could not be kept:", e);
  }
}

/** Null when no photo changed the colours, or the person did so since. */
export function coloursBefore(cardId: string, now: CardPalette): ColoursBefore | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(keyOf(cardId)) ?? "null") as { turned: CardPalette; before: ColoursBefore } | null;
    return kept?.turned && kept.before?.palette && kept.before.background && same(kept.turned, now) ? kept.before : null;
  } catch (e) {
    console.warn("The colours from before the photo could not be read:", e);
    return null;
  }
}
