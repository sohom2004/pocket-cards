# Card generator

`generateCards(req, { premium, llm })` → `GenerateResponse`.

Pipeline: **context** (`context.ts`, fetches `req.website` with SSRF guards) →
**LLM** (`prompt.ts` + `llm.ts`, raced by `race.ts`) or **offline fallback** (`fallback.ts`) →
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
one time limit for the whole generation (`LLM_TIMEOUT_MS`, 120 s); tolerant JSON extraction (fences, prose, `<think>`, trailing commas); one repair
round with the validation errors; missing variants are topped up offline. Any failure → offline
generator with a `warnings` entry, so generation always succeeds. With no provider configured the
offline generator is used directly (`source: "fallback"`).

## Several models

`LLM_MODEL` comes first, then `LLM_FALLBACK_MODELS`. Left blank on NVIDIA's endpoint, that is the
built-in list in `models.ts`; other providers then have one model. For whole cards (custom shapes, photo
backgrounds) models marked `shortAnswersOnly` there go to the end, `LLM_MODEL` too: they answer ideas
fastest but often leave cards unfinished.

- **Race** (`race.ts`): the next model starts beside the first after `LLM_SWITCH_AFTER_MS` (6 s;
  20 s for custom shapes and photo backgrounds), or at once when one fails: refused, retired,
  rate limited, overloaded, blank, or still not usable (no JSON, or cards without layout, type and colours) after
  its repair round. The first answer that
  makes cards wins and the other requests are closed; nothing a losing model said reaches the result. When the queue has no room for the next
  model, the slow one gives up its slot instead of running beside it. It gets another go, with twice the time, once no
  other model is left, and the last one left gets up to three times its time before that: not when it is known to be slow, and
  only what leaves the other one time for its new go. Retries with backoff happen
  only when no other model is left.
- **Memory**: a model that failed or was slow goes to the back of the list for 5 minutes, per
  server process, also for people already queueing for it. Ideas and whole cards are remembered apart, except that a model
  is gone or refuses the key (401, 403, 404, 410, 5xx). A good answer clears that. Refusals of
  one request or of the shared key (400, 402, 413, 422, 429) don't count.
- **Thinking** (`models.ts`): known NVIDIA models are asked to think little or not at all, because
  thinking uses up `max_tokens` and time. Dropped on 400/422, after JSON mode.
- **Pictures**: while `LLM_VISION` is on, `LLM_MODEL` gets the picture unless `models.ts` knows it can't see,
  and so do stand-ins known to see; the others get the prompt without a word about one.
- **Queue** (`gate.ts`): `LLM_CONCURRENCY` slots (6 with stand-ins, 2 without). A generation's
  second and later requests let everybody's first go ahead and leave one slot free, so with 1 or 2
  slots models take turns.
- **Log**: one line per attempt, `[ai] model=… ms=… outcome=…`, without user data or the key.

Compare models with your key: `node scripts/bench-models.mjs` (see the top of the file).

## Design engine

Offline and AI designs come from one engine (`design.ts`; rules in `rules.ts`, looks in `recipes.ts`,
website brands in `theme.ts`). The model only sends wishes. See docs/ARCHITECTURE.md, "Generator".

Custom shapes and photo backgrounds still use the free-form prompt in `prompt.ts`. `answers.ts` reads
both kinds of answer and refuses one that parses but chooses nothing.
Compare changes with the design lab: `node scripts/sample-designs.mjs` then open `/dev/samples`
on a dev server. LLM calls are queued and switch models (see "Several models").
