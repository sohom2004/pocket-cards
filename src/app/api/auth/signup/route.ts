import { signup, SignupSchema } from "@/lib/server/auth";
import { ok, parseJson, route } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";

export const POST = route(async (request: Request) => {
  rateLimit(`signup:ip:${clientIp(request)}`, 10, 60 * 60_000);
  const body = await parseJson(request, SignupSchema);
  return ok(await signup(body), { status: 201 });
});
