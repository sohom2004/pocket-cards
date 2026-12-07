import type { Card } from "../types";

/**
 * A card the app just created, handed to the editor so it can render immediately instead of
 * fetching the same card again right after the navigation. The editor clears it once mounted.
 */
let handoff: Card | null = null;

export function handOffCard(card: Card): void {
  handoff = card;
}

export function peekHandedOffCard(id: string): Card | null {
  return handoff?.id === id ? handoff : null;
}

export function clearHandedOffCard(id: string): void {
  if (handoff?.id === id) handoff = null;
}
