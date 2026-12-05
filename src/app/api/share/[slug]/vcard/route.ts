import { getOrigin, notFound, route, shareUrl } from "@/lib/server/http";
import { getCardBySlug } from "@/lib/server/queries";
import { buildVCard, vcardFilename } from "@/lib/server/vcard";

/** `?v=4` for vCard 4.0 (default 3.0, best iOS/Android compatibility). */
export const GET = route(async (request: Request, { params }: { params: Promise<{ slug: string }> }) => {
  const { slug } = await params;
  const found = await getCardBySlug(slug);
  if (!found) throw notFound();
  const v = new URL(request.url).searchParams.get("v");
  const body = buildVCard(found.card, {
    version: v === "4" || v === "4.0" ? "4.0" : "3.0",
    shareUrl: shareUrl(getOrigin(request), found.card.slug),
  });
  const filename = vcardFilename(found.card);
  return new Response(body, {
    headers: {
      "content-type": "text/vcard; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "cache-control": "no-store",
    },
  });
});
