/**
 * Minimal OpenAI-compatible Chat Completions client (fetch, no SDK).
 * Works with OpenRouter, Groq, Together, DeepSeek, Gemini (OpenAI endpoint),
 * Ollama, Anthropic's OpenAI-compat endpoint, etc.
 */
import { readUpload } from "../server/uploads";
import { acquire } from "./gate";
import { modelProfile } from "./models";
import type { RaceSeat } from "./race";

export interface LlmConfig {
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** Tried when `model` is slow or fails, in this order (see race.ts). */
  fallbackModels?: string[];
  /** `model` accepts images, and the owner wants pictures sent. */
  vision: boolean;
}

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | Part[];
}

/** Big or "reasoning" models can take a while for 3 designs; override with LLM_TIMEOUT_MS. */
export const TIMEOUT_MS = Math.max(10_000, Number(process.env.LLM_TIMEOUT_MS) || 120_000);

/** How long a model works alone before the next one starts beside it. Longer than a good answer takes, short enough to wait for. */
export const SWITCH_AFTER_MS = Math.max(100, Number(process.env.LLM_SWITCH_AFTER_MS) || 6000);
/** The same for whole cards (custom shapes, photos), whose answers are many times longer: 20 s where ideas get 6 s. */
export const SWITCH_AFTER_MS_CARDS = Math.round((SWITCH_AFTER_MS * 10) / 3);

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

/** The configured model first, then its stand-ins, each once. */
export const modelChain = (cfg: LlmConfig): string[] => [...new Set([cfg.model, ...(cfg.fallbackModels ?? [])])];

/** `cfg` for one model of the chain, with the others as its stand-ins. Pictures go to models known to see them, and to LLM_MODEL unless it is known not to. */
export function configFor(cfg: LlmConfig, model: string): LlmConfig {
  return { ...cfg, model, fallbackModels: modelChain(cfg).filter((m) => m !== model), vision: cfg.vision && (modelProfile(cfg.baseUrl, model).vision ?? model === cfg.model) };
}

/** Requests in flight at once, over all users. A chain needs room for its spare requests. */
const maxInFlight = (cfg: LlmConfig) => Math.max(1, Math.floor(Number(process.env.LLM_CONCURRENCY)) || (modelChain(cfg).length > 1 ? 6 : 2));

/** 529: overloaded, as some hosts say it. */
const RETRYABLE = new Set([429, 500, 502, 503, 504, 529]);
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
  });

interface Reply {
  status: number;
  /** Body of a successful reply. */
  text: string;
  retryAfter: number;
}

/** One request, holding a slot until its answer is read. */
async function send(cfg: LlmConfig, body: Record<string, unknown>, seat: RaceSeat): Promise<Reply> {
  const release = await acquire(seat.signal, maxInFlight(cfg), { spare: seat.spare, blocked: seat.onBlocked });
  try {
    seat.onSend();
    const res = await post(cfg, body, seat.signal);
    const retryAfter = Number(res.headers.get("retry-after"));
    if (res.ok) return { status: res.status, text: await res.text(), retryAfter };
    await res.body?.cancel().catch(() => {});
    return { status: res.status, text: "", retryAfter };
  } finally {
    seat.onDone();
    release();
  }
}

/** Up to 3 retries on rate limits / overload, but only while there is no other model to try. */
async function sendWithRetry(cfg: LlmConfig, body: Record<string, unknown>, seat: RaceSeat): Promise<Reply> {
  const backoff = [2000, 5000, 10000];
  for (let attempt = 0; ; attempt++) {
    const reply = await send(cfg, body, seat);
    if (!RETRYABLE.has(reply.status) || attempt >= backoff.length || seat.canSwitch()) return reply;
    const wait = reply.retryAfter > 0 ? Math.min(reply.retryAfter * 1000, 20_000) : backoff[attempt];
    await sleep(wait + Math.random() * 500, seat.signal);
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

/** One chat completion → assistant text. Asks for JSON mode and little thinking, and drops those requests on 400/422. */
export async function chat(cfg: LlmConfig, messages: ChatMessage[], opts: { temperature?: number; maxTokens: number; seat: RaceSeat }): Promise<string> {
  const { extras, thinkingTokens = 0 } = modelProfile(cfg.baseUrl, cfg.model);
  const plain: Record<string, unknown> = { model: cfg.model, messages, temperature: opts.temperature ?? 0.8, max_tokens: opts.maxTokens + thinkingTokens };
  // JSON mode goes first: answers parse without it, while unlimited thinking can use up the time.
  const bodies = [{ ...plain, ...extras, response_format: { type: "json_object" } }, ...(extras ? [{ ...plain, ...extras }] : []), plain];
  let reply: Reply;
  try {
    let i = 0;
    do reply = await sendWithRetry(cfg, bodies[i], opts.seat);
    while ((reply.status === 400 || reply.status === 422) && ++i < bodies.length);
  } catch (e) {
    if (e instanceof LlmError) throw e;
    const name = (e as Error)?.name;
    throw new LlmError(name === "TimeoutError" || name === "AbortError" ? "LLM request was ended early" : "LLM endpoint unreachable");
  }
  const { status } = reply;
  if (status < 200 || status > 299) {
    const hint = status === 401 || status === 403 ? " (check the API key)" : status === 404 || status === 410 ? " (check base URL / model)" : status === 429 ? " (rate limited)" : "";
    throw new LlmError(`LLM responded ${status}${hint}`, status);
  }
  let data: unknown;
  try {
    data = JSON.parse(reply.text);
  } catch {
    throw new LlmError("LLM returned a non-JSON response");
  }
  const choice = (data as { choices?: Array<{ finish_reason?: string; message?: { content?: unknown; reasoning_content?: unknown } }> })?.choices?.[0];
  const content = choice?.message?.content;
  if ((content === null || content === "" || content === undefined) && choice?.finish_reason === "length") {
    throw new LlmError("LLM used its whole token budget thinking and returned no answer — try a faster or non-reasoning model");
  }
  const answer = Array.isArray(content) ? content.map((p) => (typeof p === "string" ? p : typeof p?.text === "string" ? p.text : "")).join("") : content;
  // The last model gets its repair round for a blank answer; before that, switching is quicker.
  if (typeof answer !== "string" || (!answer.trim() && opts.seat.canSwitch())) throw new LlmError("LLM returned an empty message");
  return answer;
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
