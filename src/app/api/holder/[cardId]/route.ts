import { removeFromHolder, updateHolderNote } from "@/lib/server/holder";
import { ok, parseJson, route } from "@/lib/server/http";
import { UpdateHolderSchema } from "@/lib/server/schemas";
import { requireUser } from "@/lib/server/session";

type Ctx = { params: Promise<{ cardId: string }> };

export const PATCH = route(async (request: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { cardId } = await params;
  const body = await parseJson(request, UpdateHolderSchema);
  return ok(await updateHolderNote(user.id, cardId, body.note));
});

export const DELETE = route(async (_request: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { cardId } = await params;
  await removeFromHolder(user.id, cardId);
  return ok(null);
});
