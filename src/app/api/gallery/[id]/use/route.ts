import { applyDesign } from "@/lib/server/gallery";
import { ok, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";

export const POST = route(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await params;
  return ok(await applyDesign(user, id), { status: 201 });
});
