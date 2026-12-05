import { z } from "zod";
import type { LlmConfig } from "../generator/llm";
import type { UserSettings } from "../types";
import { mutate, type LlmOverride, type UserRecord } from "./db";
import { notFound } from "./http";

/** Env-provided default LLM config (may be partial). */
export function envLlmConfig(): Partial<LlmConfig> {
  return {
    baseUrl: process.env.LLM_BASE_URL?.trim() || undefined,
    apiKey: process.env.LLM_API_KEY?.trim() || undefined,
    model: process.env.LLM_MODEL?.trim() || undefined,
    vision: /^(1|true|yes)$/i.test(process.env.LLM_VISION ?? ""),
  };
}

const sameBase = (a?: string, b?: string) => !!a && !!b && a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

/**
 * Effective LLM config: the user's override where set, else env.
 * The env API key is never sent to a user-chosen base URL that differs from the env one.
 */
export function effectiveLlmConfig(user: Pick<UserRecord, "llm"> | null): Partial<LlmConfig> {
  const env = envLlmConfig();
  const o: LlmOverride = user?.llm ?? {};
  const baseUrl = o.baseUrl || env.baseUrl;
  const customBase = !!o.baseUrl && !sameBase(o.baseUrl, env.baseUrl);
  return {
    baseUrl,
    model: o.model || env.model,
    apiKey: o.apiKey || (customBase ? undefined : env.apiKey),
    vision: o.vision ?? env.vision ?? false,
  };
}

export function toSettings(user: UserRecord): UserSettings {
  const eff = effectiveLlmConfig(user);
  const llm: UserSettings["llm"] = { hasKey: !!eff.apiKey };
  if (eff.baseUrl) llm.baseUrl = eff.baseUrl;
  if (eff.model) llm.model = eff.model;
  if (eff.vision !== undefined) llm.vision = eff.vision;
  return { premium: user.premium, llm };
}

const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .refine((s) => s === "" || /^https?:\/\/[^\s]+$/i.test(s), "must be an http(s) URL");

export const SettingsPatchSchema = z.object({
  premium: z.boolean().optional(),
  llm: z
    .object({
      baseUrl: optionalUrl.optional(),
      model: z.string().trim().max(200).optional(),
      /** "" clears the stored key. */
      apiKey: z.string().trim().max(500).optional(),
      vision: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});

export async function updateSettings(userId: string, patch: z.infer<typeof SettingsPatchSchema>): Promise<UserSettings> {
  const user = await mutate((db) => {
    const u = db.users.find((x) => x.id === userId);
    if (!u) throw notFound();
    if (patch.premium !== undefined) u.premium = patch.premium;
    if (patch.llm === null) delete u.llm;
    else if (patch.llm) {
      const next: LlmOverride = { ...(u.llm ?? {}) };
      for (const k of ["baseUrl", "model", "apiKey"] as const) {
        const v = patch.llm[k];
        if (v === undefined) continue;
        if (v === "") delete next[k];
        else next[k] = v;
      }
      if (patch.llm.vision !== undefined) next.vision = patch.llm.vision;
      // Changing provider without a new key drops the old provider's key.
      if (patch.llm.baseUrl !== undefined && patch.llm.apiKey === undefined && !sameBase(patch.llm.baseUrl, u.llm?.baseUrl)) {
        delete next.apiKey;
      }
      if (Object.keys(next).length) u.llm = next;
      else delete u.llm;
    }
    return u;
  });
  return toSettings(user);
}
