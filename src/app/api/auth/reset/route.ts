import { ok, parseJson, route } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { resetPassword, ResetSchema } from "@/lib/server/reset";

export const POST = route(async (request: Request) => {
  rateLimit(`reset:ip:${clientIp(request)}`, 10, 15 * 60_000);
  const { token, password } = await parseJson(request, ResetSchema);
  return ok(await resetPassword(token, password));
});
