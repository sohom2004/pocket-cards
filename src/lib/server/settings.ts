import { z } from "zod";
import { isLlmUsable, type LlmConfig } from "../generator/llm";
import { fallbackModels } from "../generator/models";
import type { UserSettings } from "../types";
import { mutate, type UserRecord } from "./db";
import { notFound } from "./http";

/**
 * The app's one AI provider, shared by every user. It comes only from server env vars
 * (`.env.local` locally, the host's environment settings in production), so the key never
 * reaches a browser and users never enter their own.
 */
export function llmConfig(): Partial<LlmConfig> {
  const baseUrl = process.env.LLM_BASE_URL?.trim() || undefined;
  return {
    baseUrl,
    apiKey: process.env.LLM_API_KEY?.trim() || undefined,
    model: process.env.LLM_MODEL?.trim() || undefined,
    fallbackModels: fallbackModels(process.env.LLM_FALLBACK_MODELS, baseUrl),
    vision: /^(1|true|yes)$/i.test(process.env.LLM_VISION ?? ""),
  };
}

export function toSettings(user: UserRecord): UserSettings {
  return { premium: user.premium, llm: { ready: isLlmUsable(llmConfig()) } };
}

export const SettingsPatchSchema = z.object({
  premium: z.boolean().optional(),
});

export async function updateSettings(userId: string, patch: z.infer<typeof SettingsPatchSchema>): Promise<UserSettings> {
  const user = await mutate((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u) throw notFound();
    if (patch.premium !== undefined) u.premium = patch.premium;
    // Per-user AI keys are no longer supported; drop any saved by an older version.
    delete u.llm;
    return u;
  });
  return toSettings(user);
}
