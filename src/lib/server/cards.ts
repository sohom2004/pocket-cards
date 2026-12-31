/** Card mutations. Reads live in ./queries.ts. */
import type { Card, CardSpec } from "../types";
import { mutate, nowIso, readDb, type DbShape } from "./db";
import { forbidden, notFound } from "./http";
import { newId, newSlug } from "./ids";
import { withLogoMark } from "./logo-mark";
import { sanitizeCardSpec } from "./spec";

export function uniqueSlug(db: DbShape): string {
  for (;;) {
    const s = newSlug();
    if (!db.cards.some((c) => c.slug === s)) return s;
  }
}

export async function createCard(
  user: { id: string; premium: boolean },
  input: { name: string; spec: CardSpec; remixOf?: string },
): Promise<Card> {
  const spec = await withLogoMark(sanitizeCardSpec(input.spec, user.premium), user.id);
  return mutate((db) => {
    const mine = db.cards.filter((c) => c.ownerId === user.id);
    const now = nowIso();
    const card: Card = {
      id: newId(),
      ownerId: user.id,
      slug: uniqueSlug(db),
      name: input.name,
      spec,
      primary: mine.length === 0 || !mine.some((c) => c.primary),
      createdAt: now,
      updatedAt: now,
    };
    if (input.remixOf) card.remixOf = input.remixOf;
    db.cards.push(card);
    return card;
  });
}

function ownCard(db: Readonly<DbShape>, userId: string, id: string): Card {
  const card = db.cards.find((c) => c.id === id);
  if (!card) throw notFound();
  if (card.ownerId !== userId) throw forbidden();
  return card;
}

async function readOwnCard(userId: string, id: string): Promise<Card> {
  const db = await readDb();
  // The card may have been made on another server a moment ago.
  return ownCard(db.cards.some((c) => c.id === id) ? db : await readDb({ latest: true }), userId, id);
}

export async function updateCard(
  user: { id: string; premium: boolean },
  id: string,
  patch: { name?: string; spec?: CardSpec; primary?: boolean },
): Promise<Card> {
  // Whose card it is comes before any work on it; checked again when it is written.
  const stored = patch.spec ? await readOwnCard(user.id, id) : undefined;
  const spec = patch.spec ? await withLogoMark(sanitizeCardSpec(patch.spec, user.premium, stored?.spec), user.id) : undefined;
  return mutate((db) => {
    const card = ownCard(db, user.id, id);
    if (patch.name !== undefined) card.name = patch.name;
    if (spec) card.spec = spec;
    if (patch.primary === true) {
      for (const c of db.cards) if (c.ownerId === user.id) c.primary = c.id === card.id;
    } else if (patch.primary === false) {
      card.primary = false;
    }
    card.updatedAt = nowIso();
    return card;
  });
}

export async function deleteCard(userId: string, id: string): Promise<void> {
  await mutate((db) => {
    const card = ownCard(db, userId, id);
    db.cards = db.cards.filter((c) => c.id !== id);
    if (card.primary) {
      const next = db.cards
        .filter((c) => c.ownerId === userId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (next) next.primary = true;
    }
    // Remove it from everyone's holder.
    for (const uid of Object.keys(db.holders)) {
      db.holders[uid] = db.holders[uid].filter((e) => e.cardId !== id);
    }
  });
}
