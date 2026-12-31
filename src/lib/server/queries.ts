/**
 * Read helpers usable from Server Components and route handlers.
 * They opt the caller into request-time rendering (Cache Components) via connection().
 */
import { connection } from "next/server";
import type { Card, HeldCard, PublishedDesign } from "../types";
import { readDb, type DbShape, type PublishedDesignRecord } from "./db";

/** Mark the render as request-time. No-op outside the Next.js runtime (scripts/tests). */
async function dynamic(): Promise<void> {
  if (process.env.NEXT_RUNTIME) await connection();
}

type Owner = { name: string; handle: string };

function ownerOf(db: Readonly<DbShape>, userId: string): Owner {
  const u = db.users.find((x) => x.id === userId);
  return u ? { name: u.name, handle: u.handle } : { name: "Unknown", handle: "unknown" };
}

/** A card as other people get it: what it remembers for its owner's editor stays behind. */
export function forOthers(card: Card): Card {
  const spec = { ...card.spec };
  delete spec.siteLook;
  return { ...card, spec };
}

export async function getCardBySlug(slug: string): Promise<{ card: Card; owner: Owner } | null> {
  await dynamic();
  const db = await readDb();
  const card = db.cards.find((c) => c.slug === slug.toLowerCase());
  return card ? { card: forOthers(card), owner: ownerOf(db, card.ownerId) } : null;
}

export async function getCardById(id: string): Promise<Card | null> {
  await dynamic();
  const db = await readDb();
  return db.cards.find((c) => c.id === id) ?? null;
}

export async function listMyCards(userId: string): Promise<Card[]> {
  await dynamic();
  const db = await readDb();
  return db.cards
    .filter((c) => c.ownerId === userId)
    .sort((a, b) => Number(b.primary) - Number(a.primary) || b.updatedAt.localeCompare(a.updatedAt));
}

export async function listHolder(userId: string): Promise<HeldCard[]> {
  await dynamic();
  const db = await readDb();
  return holderEntries(db, userId);
}

export function holderEntries(db: Readonly<DbShape>, userId: string): HeldCard[] {
  const out: HeldCard[] = [];
  for (const e of db.holders[userId] ?? []) {
    const card = db.cards.find((c) => c.id === e.cardId);
    if (card) out.push({ ...e, card: forOthers(card), owner: ownerOf(db, card.ownerId) });
  }
  return out.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

export function toPublishedDesign(db: Readonly<DbShape>, d: PublishedDesignRecord): PublishedDesign {
  return { ...d, author: ownerOf(db, d.authorId) };
}

export async function listPublishedDesigns(opts: { q?: string; tag?: string } = {}): Promise<PublishedDesign[]> {
  await dynamic();
  const db = await readDb();
  const q = opts.q?.trim().toLowerCase();
  const tag = opts.tag?.trim().toLowerCase();
  return db.publishedDesigns
    .map((d) => toPublishedDesign(db, d))
    .filter((d) => (tag ? d.tags.includes(tag) : true))
    .filter((d) =>
      q
        ? [d.name, d.description ?? "", d.tags.join(" "), d.author.name, d.author.handle].join(" ").toLowerCase().includes(q)
        : true,
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getPublishedDesign(id: string): Promise<PublishedDesign | null> {
  await dynamic();
  const db = await readDb();
  const d = db.publishedDesigns.find((x) => x.id === id);
  return d ? toPublishedDesign(db, d) : null;
}
