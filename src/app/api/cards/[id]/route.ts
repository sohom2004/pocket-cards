import { deleteCard, updateCard } from "@/lib/server/cards";
import { forbidden, notFound, ok, parseJson, route } from "@/lib/server/http";
import { getCardById } from "@/lib/server/queries";
import { UpdateCardSchema } from "@/lib/server/schemas";
import { requireUser } from "@/lib/server/session";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (_request: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const card = await getCardById(id);
  if (!card) throw notFound();
  if (card.ownerId !== user.id) throw forbidden();
  return ok(card);
});

export const PATCH = route(async (request: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  const body = await parseJson(request, UpdateCardSchema);
  return ok(await updateCard(user, id, body));
});

export const DELETE = route(async (_request: Request, { params }: Ctx) => {
  const user = await requireUser();
  const { id } = await params;
  await deleteCard(user.id, id);
  return ok(null);
});
