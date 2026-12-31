import { createCard } from "@/lib/server/cards";
import { ok, parseJson, route } from "@/lib/server/http";
import { listMyCards } from "@/lib/server/queries";
import { rateLimit } from "@/lib/server/ratelimit";
import { CreateCardSchema } from "@/lib/server/schemas";
import { requireUser } from "@/lib/server/session";

export const GET = route(async () => {
  const user = await requireUser();
  return ok(await listMyCards(user.id));
});

export const POST = route(async (request: Request) => {
  const user = await requireUser();
  rateLimit(`card-create:user:${user.id}`, 100, 10 * 60_000);
  const body = await parseJson(request, CreateCardSchema);
  return ok(await createCard(user, body), { status: 201 });
});
