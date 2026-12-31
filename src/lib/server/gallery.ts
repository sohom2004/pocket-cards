import { SAMPLE_CONTENT } from "../defaults";
import type { Card, CardContent, PublishedDesign } from "../types";
import { mutate, nowIso } from "./db";
import { forbidden, notFound } from "./http";
import { uniqueSlug, updateCard } from "./cards";
import { newId } from "./ids";
import { toPublishedDesign } from "./queries";
import { isPremiumSpec } from "./spec";

const cleanTags = (tags: string[] = []) =>
  [...new Set(tags.map((t) => t.toLowerCase().replace(/[^a-z0-9 -]/g, "").trim().replace(/\s+/g, "-")).filter(Boolean))]
    .map((t) => t.slice(0, 24))
    .slice(0, 8);

export async function publishDesign(
  userId: string,
  input: { cardId: string; name: string; description?: string; tags?: string[] },
): Promise<PublishedDesign> {
  return mutate((db) => {
    const card = db.cards.find((c) => c.id === input.cardId);
    if (!card) throw notFound("card_not_found");
    if (card.ownerId !== userId) throw forbidden();
    // Never publish the author's real contact data (or their logo/avatar).
    const { logoUrl: _l, avatarUrl: _a, ...sample } = SAMPLE_CONTENT;
    void _l;
    void _a;
    const spec = structuredClone({ ...card.spec, content: { ...sample, socials: [...sample.socials] } });
    // The author's way back to their own website's colours is of no use to anyone else.
    delete spec.siteLook;
    if (spec.back.style === "logo") spec.back = { ...spec.back, style: "qr" };
    const rec = {
      id: newId(),
      cardId: card.id,
      authorId: userId,
      name: input.name,
      ...(input.description ? { description: input.description } : {}),
      tags: cleanTags(input.tags),
      spec,
      premium: isPremiumSpec(spec),
      uses: 0,
      createdAt: nowIso(),
    };
    db.publishedDesigns.push(rec);
    return toPublishedDesign(db, rec);
  });
}

/** Create a card for `user` from a published design, using their primary card's content. */
export async function applyDesign(user: { id: string; name: string; email: string; premium: boolean }, designId: string): Promise<Card> {
  const created = await mutate((db) => {
    const design = db.publishedDesigns.find((d) => d.id === designId);
    if (!design) throw notFound();
    if (design.premium && !user.premium) throw forbidden("premium_required");
    const mine = db.cards.filter((c) => c.ownerId === user.id);
    const source = mine.find((c) => c.primary) ?? mine[0];
    const content: CardContent = source
      ? structuredClone(source.spec.content)
      : { ...structuredClone(SAMPLE_CONTENT), name: user.name, email: user.email };
    const now = nowIso();
    const card: Card = {
      id: newId(),
      ownerId: user.id,
      slug: uniqueSlug(db),
      name: design.name,
      spec: { ...structuredClone(design.spec), content },
      primary: !mine.some((c) => c.primary),
      createdAt: now,
      updatedAt: now,
      remixOf: design.id,
    };
    db.cards.push(card);
    design.uses += 1;
    return card;
  });
  // The logo comes from an older card that may never have been measured.
  const { logoUrl, logoMark } = created.spec.content;
  return logoUrl && logoMark?.url !== logoUrl ? updateCard(user, created.id, { spec: created.spec }) : created;
}

export async function deleteDesign(userId: string, id: string): Promise<void> {
  await mutate((db) => {
    const d = db.publishedDesigns.find((x) => x.id === id);
    if (!d) throw notFound();
    if (d.authorId !== userId) throw forbidden();
    db.publishedDesigns = db.publishedDesigns.filter((x) => x.id !== id);
  });
}
