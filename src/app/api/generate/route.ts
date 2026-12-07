import { generateCards } from "@/lib/generator";
import { forbidden, ok, parseJson, route } from "@/lib/server/http";
import { clientIp, rateLimit } from "@/lib/server/ratelimit";
import { GenerateRequestSchema } from "@/lib/server/schemas";
import { requireUser } from "@/lib/server/session";
import { llmConfig } from "@/lib/server/settings";

/**
 * Signed-in only: every call can use the app's shared AI key, so it is never open to the
 * public, and each account and address gets a fair hourly allowance.
 */
export const POST = route(async (request: Request) => {
  const user = await requireUser();
  rateLimit(`generate:user:${user.id}`, 40, 60 * 60_000);
  rateLimit(`generate:ip:${clientIp(request)}`, 80, 60 * 60_000);
  const body = await parseJson(request, GenerateRequestSchema);
  if (body.mode === "custom" && !user.premium) throw forbidden("premium_required");
  const result = await generateCards(body, { premium: user.premium, llm: llmConfig() });
  return ok(result);
});
