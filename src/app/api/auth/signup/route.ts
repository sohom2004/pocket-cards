import { signup, SignupSchema } from "@/lib/server/auth";
import { ok, parseJson, route } from "@/lib/server/http";

export const POST = route(async (request: Request) => {
  const body = await parseJson(request, SignupSchema);
  return ok(await signup(body), { status: 201 });
});
