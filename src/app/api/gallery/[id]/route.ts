import { deleteDesign } from "@/lib/server/gallery";
import { notFound, ok, route } from "@/lib/server/http";
import { getPublishedDesign } from "@/lib/server/queries";
import { requireUser } from "@/lib/server/session";

type Ctx = { params: Promise<{ id: string }> };

/** Public: a single published design. */
export const GET = route(async (_request: Request, { params }: Ctx) => {
  const { id } = await params;
  const d = await getPublishedDesign(id);
  if (!d) throw notFound();
  return ok(d);
});

export const DELETE = route(async (_request: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  await deleteDesign(user.id, id);
  return ok(null);
});
