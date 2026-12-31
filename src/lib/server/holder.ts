import { HOLDER_SLOT_SIZE, type HeldCard, type PublicUser } from "../types";
import { mutate, nowIso, readDb } from "./db";
import { badRequest, conflict, notFound } from "./http";
import { forOthers, holderEntries } from "./queries";
import { toPublicUser } from "./users";

export const capacityOf = (u: { holders: number }) => Math.max(1, u.holders) * HOLDER_SLOT_SIZE;

export async function holderSummary(userId: string, holders: number) {
  const db = await readDb();
  const entries = holderEntries(db, userId);
  return { entries, capacity: capacityOf({ holders }), used: entries.length };
}

export async function addToHolder(
  user: { id: string },
  input: { slug?: string; cardId?: string; note?: string },
): Promise<HeldCard> {
  return mutate((db) => {
    const card = input.cardId
      ? db.cards.find((c) => c.id === input.cardId)
      : db.cards.find((c) => c.slug === input.slug!.toLowerCase());
    if (!card) throw notFound("card_not_found");
    if (card.ownerId === user.id) throw badRequest("own_card");
    const u = db.users.find((x) => x.id === user.id);
    if (!u) throw notFound();
    const list = (db.holders[user.id] ??= []);
    // Drop dangling entries first so deleted cards don't consume capacity.
    db.holders[user.id] = list.filter((e) => db.cards.some((c) => c.id === e.cardId));
    const entries = db.holders[user.id];
    let entry = entries.find((e) => e.cardId === card.id);
    if (entry) {
      if (input.note !== undefined) entry.note = input.note;
    } else {
      if (entries.length >= capacityOf(u)) throw conflict("holder_full");
      entry = { cardId: card.id, addedAt: nowIso() };
      if (input.note) entry.note = input.note;
      entries.push(entry);
    }
    const owner = db.users.find((x) => x.id === card.ownerId);
    return { ...entry, card: forOthers(card), owner: { name: owner?.name ?? "Unknown", handle: owner?.handle ?? "unknown" } };
  });
}

export async function updateHolderNote(userId: string, cardId: string, note: string): Promise<HeldCard> {
  return mutate((db) => {
    const entry = (db.holders[userId] ?? []).find((e) => e.cardId === cardId);
    const card = db.cards.find((c) => c.id === cardId);
    if (!entry || !card) throw notFound();
    if (note) entry.note = note;
    else delete entry.note;
    const owner = db.users.find((x) => x.id === card.ownerId);
    return { ...entry, card: forOthers(card), owner: { name: owner?.name ?? "Unknown", handle: owner?.handle ?? "unknown" } };
  });
}

export async function removeFromHolder(userId: string, cardId: string): Promise<void> {
  await mutate((db) => {
    const list = db.holders[userId] ?? [];
    if (!list.some((e) => e.cardId === cardId)) throw notFound();
    db.holders[userId] = list.filter((e) => e.cardId !== cardId);
  });
}

/** +1 holder (later gated by purchase). */
export async function expandHolder(userId: string): Promise<PublicUser> {
  return mutate((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u) throw notFound();
    u.holders = Math.min(u.holders + 1, 100);
    return toPublicUser(u);
  });
}

export async function isInHolder(userId: string, cardId: string): Promise<boolean> {
  const db = await readDb();
  return (db.holders[userId] ?? []).some((e) => e.cardId === cardId);
}
