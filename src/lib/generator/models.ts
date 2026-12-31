/**
 * What the app knows about particular AI models: which free NVIDIA models stand in for a slow
 * one, how to keep each from spending its answer on thinking, and which of them see pictures.
 * Taken from the models' pages on build.nvidia.com and docs.nvidia.com, and from measurements with
 * scripts/bench-models.mjs on the free endpoint, December 2026.
 */

interface ModelProfile {
  /** Request fields that switch thinking off, or as low as the model allows. */
  extras?: Record<string, unknown>;
  /** Extra output tokens for models that always think: thinking counts towards max_tokens. */
  thinkingTokens?: number;
  /** Accepts image_url parts on NVIDIA's endpoint. Unset: not known. */
  vision?: boolean;
  /** Good at short answers, but often leaves whole cards (custom shapes, photos) unfinished: there the others go first. */
  shortAnswersOnly?: boolean;
}

const NO_THINKING = { chat_template_kwargs: { enable_thinking: false } };
const LOW_EFFORT = { chat_template_kwargs: { reasoning_effort: "low" } };

const NVIDIA_PROFILES: Record<string, ModelProfile> = {
  "nvidia/nemotron-3-ultra-550b-a55b": { extras: NO_THINKING, vision: false, shortAnswersOnly: true },
  "nvidia/nemotron-3.5-super-vl-120b-a12b": { extras: NO_THINKING, vision: true },
  "nvidia/nemotron-3.5-lightning-30b-a3b": { extras: NO_THINKING },
  "z-ai/glm-5.3-flash": { extras: LOW_EFFORT, thinkingTokens: 4000, vision: true },
  "qwen/qwen4-35b-a3b": { extras: NO_THINKING, vision: true, shortAnswersOnly: true },
  "minimaxai/minimax-m3.1-flash": { extras: LOW_EFFORT, thinkingTokens: 4000, vision: true },
};

/** Tried in this order after LLM_MODEL when LLM_FALLBACK_MODELS is not set. */
const NVIDIA_FALLBACKS = ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "qwen/qwen4-35b-a3b"];

function isNvidia(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === "integrate.api.nvidia.com";
  } catch {
    return false;
  }
}

/** Other providers get no profile: a field they don't know could be refused. */
export function modelProfile(baseUrl: string, model: string): ModelProfile {
  return (isNvidia(baseUrl) && Object.hasOwn(NVIDIA_PROFILES, model) && NVIDIA_PROFILES[model]) || {};
}

/** The order for an answer with whole cards in it: models known to be weak at that go last. Nobody is left out. */
export function wholeCardOrder(baseUrl: string, models: string[]): string[] {
  const weak = (m: string) => !!modelProfile(baseUrl, m).shortAnswersOnly;
  return [...models.filter((m) => !weak(m)), ...models.filter(weak)];
}

/** Reads LLM_FALLBACK_MODELS (comma separated; "none" = only LLM_MODEL). Blank = the built-in list on NVIDIA, nothing elsewhere. */
export function fallbackModels(setting: string | undefined, baseUrl: string | undefined): string[] {
  const names = (setting ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!names.length) return baseUrl && isNvidia(baseUrl) ? NVIDIA_FALLBACKS : [];
  return names.filter((n) => n.toLowerCase() !== "none");
}
