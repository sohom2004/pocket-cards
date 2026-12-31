import { generateCards } from "@/lib/generator";
import { drawingFor } from "@/lib/generator/svg-pixels";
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
  const body = await parseJson(request, GenerateRequestSchema);
  // Quick requests never reach the model, so they don't use up the AI allowance.
  const bucket = body.quick ? "generate-quick" : "generate";
  rateLimit(`${bucket}:user:${user.id}`, 40, 60 * 60_000);
  rateLimit(`${bucket}:ip:${clientIp(request)}`, 80, 60 * 60_000);
  if (body.mode === "custom" && !user.premium) throw forbidden("premium_required");
  const result = await drawingFor({ who: user.id }, () => generateCards(body, { premium: user.premium, llm: llmConfig(), signal: request.signal }));
  return ok(result);
});
