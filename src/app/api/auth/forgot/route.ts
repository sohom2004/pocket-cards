import { after } from "next/server";
import { getOrigin, ok, parseJson, route } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { ForgotSchema, requestPasswordReset, resetLinkOrigin } from "@/lib/server/reset";

export const POST = route(async (request: Request) => {
  const { email } = await parseJson(request, ForgotSchema);
  const ip = clientIp(request);
  rateLimit(`forgot:ip:${ip}`, 10, 15 * 60_000);
  rateLimit(`forgot:email-ip:${email}:${ip}`, 3, 15 * 60_000);
  // Caps emails sent to one inbox without letting one address block someone else for long.
  rateLimit(`forgot:email:${email}`, 10, 60 * 60_000);
  const origin = resetLinkOrigin(getOrigin(request));
  // Answer straight away and send afterwards, so the response looks and takes the same
  // whether or not the email has an account.
  after(() => requestPasswordReset(email, origin).catch((e) => console.error("[reset] request failed", e)));
  return ok(null);
});
