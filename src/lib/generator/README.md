# Card generator

`generateCards(req, { premium, llm })` → `GenerateResponse`.

Pipeline: **context** (`context.ts`, fetches `req.website` with SSRF guards) →
**LLM** (`prompt.ts` + `llm.ts`) or **offline fallback** (`fallback.ts`) →
**normalise** (`normalize.ts`: id snapping, colour parsing, contrast, content merge) →
every variant is validated with `CardSpecSchema` (`schema.ts`).
Custom shapes (premium): `custom.ts` (prompt section, built-in shapes) + `sanitize.ts` (SVG allowlist).

The prompt is built from `src/lib/catalog.ts`, so new catalog ids need no prompt change
(add synonyms to `SYNONYMS` in `normalize.ts` if models are likely to use other words).

## Plugging a provider

Any OpenAI-compatible `POST {baseUrl}/chat/completions` endpoint works. Configure in `.env.local`
(or the host's environment variables in production). One provider is shared by all users:

| Provider | `LLM_BASE_URL` | `LLM_MODEL` example |
|---|---|---|
| OpenRouter | `https://openrouter.ai/api/v1` | `google/gemini-2.5-flash-lite` |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.1-8b-instant` |
| Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash-lite` |
| OpenAI | `https://api.openai.com/v1` | `gpt-4.1-nano` |
| Anthropic (OpenAI compat) | `https://api.anthropic.com/v1` | `claude-haiku-4-5` |
| Together | `https://api.together.xyz/v1` | `meta-llama/Llama-3.3-70B-Instruct-Turbo` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Ollama (local, no key) | `http://localhost:11434/v1` | `llama3.1:8b` |

`LLM_API_KEY` is sent as `Authorization: Bearer …` (omit for local Ollama).
`LLM_VISION=true` sends the reference image as an `image_url` part (local uploads are
inlined as data URLs; SVGs are skipped).

Behaviour: tries `response_format: {type:"json_object"}` and retries without it on 400/422;
45 s timeout; tolerant JSON extraction (fences, prose, `<think>`, trailing commas); one repair
round with the validation errors; missing variants are topped up offline. Any failure → offline
generator with a `warnings` entry, so generation always succeeds. With no provider configured the
offline generator is used directly (`source: "fallback"`).
