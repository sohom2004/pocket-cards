import { generateCards } from "@/lib/generator";
import { forbidden, ok, parseJson, route } from "@/lib/server/http";
import { GenerateRequestSchema } from "@/lib/server/schemas";
import { getCurrentUserRecord } from "@/lib/server/session";
import { effectiveLlmConfig } from "@/lib/server/settings";

/** Signed-out users may generate standard designs (env LLM or offline); custom mode needs a premium account. */
export const POST = route(async (request: Request) => {
  const body = await parseJson(request, GenerateRequestSchema);
  const user = await getCurrentUserRecord();
  if (body.mode === "custom" && !user?.premium) throw forbidden("premium_required");
  const result = await generateCards(body, { premium: !!user?.premium, llm: effectiveLlmConfig(user) });
  return ok(result);
});
