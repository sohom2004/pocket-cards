import { addToHolder, holderSummary } from "@/lib/server/holder";
import { ok, parseJson, route } from "@/lib/server/http";
import { AddHolderSchema } from "@/lib/server/schemas";
import { requireUser } from "@/lib/server/session";

export const GET = route(async () => {
  const user = await requireUser();
  return ok(await holderSummary(user.id, user.holders));
});

export const POST = route(async (request: Request) => {
  const user = await requireUser();
  const body = await parseJson(request, AddHolderSchema);
  return ok(await addToHolder(user, body), { status: 201 });
});
