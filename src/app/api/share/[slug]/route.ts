import { isInHolder } from "@/lib/server/holder";
import { notFound, ok, route } from "@/lib/server/http";
import { getCardBySlug } from "@/lib/server/queries";
import { getCurrentUserRecord } from "@/lib/server/session";

export const GET = route(async (_request: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const found = await getCardBySlug(slug);
  if (!found) throw notFound();
  const user = await getCurrentUserRecord();
  const inHolder = user ? await isInHolder(user.id, found.card.id) : false;
  return ok({ card: found.card, owner: found.owner, inHolder });
});
