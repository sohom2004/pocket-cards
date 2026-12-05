import { getOrigin, notFound, route, shareUrl } from "@/lib/server/http";
import { parseQrOptions, qrResponse } from "@/lib/server/qr";
import { getCardBySlug } from "@/lib/server/queries";

export const GET = route(async (request: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const found = await getCardBySlug(slug);
  if (!found) throw notFound();
  return qrResponse(shareUrl(getOrigin(request), found.card.slug), parseQrOptions(new URL(request.url)), `card-${found.card.slug}`);
});
