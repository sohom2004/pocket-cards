import { getOrigin, ok, parseJson, route } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { fileReport, ReportSchema } from "@/lib/server/reports";
import { getCurrentUserRecord } from "@/lib/server/session";

/** Flag a shared card or a gallery design. Open to everyone who can see it, signed in or not. */
export const POST = route(async (request: Request) => {
  rateLimit(`report:ip:${clientIp(request)}`, 10, 60 * 60_000);
  const body = await parseJson(request, ReportSchema);
  const user = await getCurrentUserRecord();
  await fileReport(body, user?.id, getOrigin(request));
  return ok(null, { status: 201 });
});
