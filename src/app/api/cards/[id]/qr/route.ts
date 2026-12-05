import { forbidden, getOrigin, notFound, route, shareUrl } from "@/lib/server/http";
import { parseQrOptions, qrResponse } from "@/lib/server/qr";
import { getCardById } from "@/lib/server/queries";
import { requireUser } from "@/lib/server/session";

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await params;
  const card = await getCardById(id);
  if (!card) throw notFound();
  if (card.ownerId !== user.id) throw forbidden();
  return qrResponse(shareUrl(getOrigin(request), card.slug), parseQrOptions(new URL(request.url)), `card-${card.slug}`);
});
