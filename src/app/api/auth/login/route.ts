import { login, LoginSchema } from "@/lib/server/auth";
import { ok, parseJson, route } from "@/lib/server/http";

export const POST = route(async (request: Request) => {
  const body = await parseJson(request, LoginSchema);
  return ok(await login(body));
});
