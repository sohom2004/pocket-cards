/**
 * Minimal OpenAI-compatible Chat Completions client (fetch, no SDK).
 * Works with OpenRouter, Groq, Together, DeepSeek, Gemini (OpenAI endpoint),
 * Ollama, Anthropic's OpenAI-compat endpoint, etc.
 */
import { readUpload } from "../server/uploads";

export interface LlmConfig {
  baseUrl: string;
  apiKey?: string;
  model: string;
  vision: boolean;
}

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | Part[];
}

/** Big or "reasoning" models can take a while for 3 designs; override with LLM_TIMEOUT_MS. */
const TIMEOUT_MS = Math.max(10_000, Number(process.env.LLM_TIMEOUT_MS) || 120_000);

/** Time limit to share between the calls of one generation. `caller` ends it early when nobody waits for the answer any more. */
export const llmDeadline = (caller?: AbortSignal): AbortSignal => {
  const limit = AbortSignal.timeout(TIMEOUT_MS);
  return caller ? AbortSignal.any([caller, limit]) : limit;
};

export class LlmError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "LlmError";
  }
}

export function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const h = new URL(baseUrl).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h === "host.docker.internal";
  } catch {
    return false;
  }
}

/** A config is usable when it has a base URL + model and either a key or a local endpoint (Ollama). */
export function isLlmUsable(cfg: Partial<LlmConfig> | null | undefined): cfg is LlmConfig {
  return !!cfg && !!cfg.baseUrl && !!cfg.model && (!!cfg.apiKey || isLocalBaseUrl(cfg.baseUrl));
}

function endpoint(baseUrl: string): string {
  const b = baseUrl.trim().replace(/\/+$/, "");
  return /\/chat\/completions$/.test(b) ? b : `${b}/chat/completions`;
}

/**
 * Free and cheap tiers rate-limit bursts. Requests from all users queue here, at most
 * LLM_CONCURRENCY (default 2) in flight, and a "slow down" (429) or overloaded (5xx) reply is
 * retried with backoff instead of dropping straight to the offline designer.
 */
const MAX_IN_FLIGHT = Math.max(1, Number(process.env.LLM_CONCURRENCY) || 2);
const g = globalThis as typeof globalThis & { __pcLlmGate?: { active: number; waiting: Array<() => void> } };
const gate = (g.__pcLlmGate ??= { active: 0, waiting: [] });

async function acquire(signal: AbortSignal): Promise<() => void> {
  if (gate.active >= MAX_IN_FLIGHT) {
    await new Promise<void>((resolve, reject) => {
      const go = () => { signal.removeEventListener("abort", stop); resolve(); };
      const stop = () => { gate.waiting = gate.waiting.filter((w) => w !== go); reject(signal.reason); };
      gate.waiting.push(go);
      signal.addEventListener("abort", stop, { once: true });
    });
  }
  gate.active++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    gate.active--;
    gate.waiting.shift()?.();
  };
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
  });

/** POST with queueing and up to 3 retries on rate limits / overload. */
async function postWithRetry(cfg: LlmConfig, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const backoff = [2000, 5000, 10000];
  for (let attempt = 0; ; attempt++) {
    const release = await acquire(signal);
    let res: Response;
    try {
      res = await post(cfg, body, signal);
    } finally {
      release();
    }
    if (!RETRYABLE.has(res.status) || attempt >= backoff.length) return res;
    await res.body?.cancel().catch(() => {});
    const after = Number(res.headers.get("retry-after"));
    const wait = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 20_000) : backoff[attempt];
    await sleep(wait + Math.random() * 500, signal);
  }
}

async function post(cfg: LlmConfig, body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
  if (cfg.apiKey) headers.authorization = `Bearer ${cfg.apiKey}`;
  // OpenRouter etiquette headers (generic, no personal info).
  if (/openrouter\.ai/.test(cfg.baseUrl)) {
    headers["x-title"] = "Pocket Cards";
  }
  return fetch(endpoint(cfg.baseUrl), { method: "POST", headers, body: JSON.stringify(body), signal });
}

/** One chat completion → assistant text. Tries JSON mode first, falls back without it on 400/422. */
export async function chat(cfg: LlmConfig, messages: ChatMessage[], opts: { json?: boolean; temperature?: number; maxTokens?: number; signal?: AbortSignal } = {}): Promise<string> {
  const signal = opts.signal ?? llmDeadline();
  const base: Record<string, unknown> = {
    model: cfg.model,
    messages,
    temperature: opts.temperature ?? 0.8,
    max_tokens: opts.maxTokens ?? 4000,
  };
  let res: Response;
  try {
    res = await postWithRetry(cfg, opts.json ? { ...base, response_format: { type: "json_object" } } : base, signal);
    if (opts.json && (res.status === 400 || res.status === 422)) {
      await res.body?.cancel().catch(() => {});
      res = await postWithRetry(cfg, base, signal);
    }
  } catch (e) {
    const name = (e as Error)?.name;
    throw new LlmError(
      name === "TimeoutError" || name === "AbortError"
        ? `LLM request timed out after ${Math.round(TIMEOUT_MS / 1000)}s — this model is too slow for card generation; try a faster one`
        : "LLM endpoint unreachable",
    );
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    const hint = res.status === 401 || res.status === 403 ? " (check the API key)" : res.status === 404 ? " (check base URL / model)" : res.status === 429 ? " (rate limited)" : "";
    throw new LlmError(`LLM responded ${res.status}${hint}`, res.status);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new LlmError("LLM returned a non-JSON response");
  }
  const choice = (data as { choices?: Array<{ finish_reason?: string; message?: { content?: unknown; reasoning_content?: unknown } }> })?.choices?.[0];
  const content = choice?.message?.content;
  if ((content === null || content === "" || content === undefined) && choice?.finish_reason === "length") {
    throw new LlmError("LLM used its whole token budget thinking and returned no answer — try a faster or non-reasoning model");
  }
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((p) => (typeof p === "string" ? p : typeof p?.text === "string" ? p.text : "")).join("");
  }
  throw new LlmError("LLM returned an empty message");
}

/** Tolerant JSON extraction: strips ``` fences / prose and parses the outermost {...}. */
export function extractJson(text: string): unknown {
  let s = text.trim();
  // Reasoning models sometimes prepend <think>…</think>.
  s = s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fence = s.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  try {
    return JSON.parse(s);
  } catch {
    /* fall through */
  }
  const start = s.indexOf("{");
  if (start === -1) throw new Error("No JSON object found");
  // Walk to the matching closing brace, respecting strings.
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const candidate = end === -1 ? s.slice(start) : s.slice(start, end + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    // Common small-model slips: trailing commas, single quotes around keys.
    const repaired = candidate
      .replace(/,\s*([}\]])/g, "$1")
      .replace(/([{,]\s*)'([^']+)'\s*:/g, '$1"$2":')
      .replace(/:\s*'([^']*)'/g, ': "$1"');
    return JSON.parse(repaired);
  }
}

/** Turn a reference image URL into something a vision model can fetch (local uploads → data URL). */
export async function imageForModel(url: string): Promise<string | null> {
  const local = url.match(/^\/api\/files\/([A-Za-z0-9_-]+)$/);
  if (local) {
    const file = await readUpload(local[1]);
    if (!file || file.mime === "image/svg+xml") return null; // most vision APIs reject SVG
    return `data:${file.mime};base64,${file.data.toString("base64")}`;
  }
  if (/^https:\/\//i.test(url)) {
    const ext = url.split("?")[0].split(".").pop()?.toLowerCase() ?? "";
    if (ext === "svg") return null;
    return url;
  }
  return null;
}

export function userMessage(text: string, imageUrl?: string | null): ChatMessage {
  if (!imageUrl) return { role: "user", content: text };
  return { role: "user", content: [{ type: "text", text }, { type: "image_url", image_url: { url: imageUrl } }] };
}
