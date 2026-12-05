import { expandHolder } from "@/lib/server/holder";
import { ok, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";

export const POST = route(async () => {
  const user = await requireUser();
  return ok(await expandHolder(user.id));
});
