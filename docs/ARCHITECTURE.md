# Pocket Cards — Architecture

Digital business cards: generate (LLM-assisted), animate, share by link/QR, collect
others' cards into a virtual card holder, print, and publish designs to a gallery.

Stack: Next.js 16 (App Router, `src/`), React 19, Tailwind v4, TypeScript, zod, `motion`,
`qrcode`, `nanoid`. Web first; the API is plain JSON so a mobile client can reuse it later.

## Shared contract (owned by lead — do not change shapes without coordinating)

- `src/lib/types.ts` — CardSpec, Card, PublicUser, HeldCard, PublishedDesign, GenerateRequest/Response, ApiResult.
- `src/lib/catalog.ts` — FORMATS, EFFECTS, FONTS, TYPOGRAPHY, LAYOUTS, ANIMATIONS, FINISHES, PALETTES + helpers.
- `src/lib/defaults.ts` — DEFAULT_SPEC, SAMPLE_CONTENT.

## Ownership

| Area | Owner | Paths |
|---|---|---|
| Persistence, auth, API routes, generator, uploads, QR, vCard | backend agent | `src/lib/server/**`, `src/lib/generator/**`, `src/app/api/**`, `src/proxy.ts` (if needed), `data/` |
| Design system, card renderer, all pages & components | UI agent | `src/app/**` (except `api/`), `src/components/**`, `src/lib/client/**`, `src/app/globals.css` |

## Persistence

Local JSON store at `data/db.json` (gitignored) behind a repository module
(`src/lib/server/db.ts`). Writes are serialized through an in-process queue and written
atomically (tmp file + rename). Swappable later for Postgres via the same functions.
Uploads saved to `data/uploads/<id>.<ext>`, served by `GET /api/files/[id]`.

**Hosted (Vercel):** when `SUPABASE_URL` + `SUPABASE_SECRET_KEY` are set, the same `readDb()` /
`mutate()` API stores the document in Supabase (`public.pocket_cards_state`, one jsonb row) with
optimistic versioned writes, so concurrent serverless instances retry instead of overwriting each
other (an API request reads the row once and shares it, see `withRequestReads()`), and uploads go to a private Storage bucket (`src/lib/server/supabase.ts`, schema in
`supabase/migrations/`). Rate limits and the LLM queue are per instance in that setup.

## Auth

Email + password (scrypt via node:crypto). Login/signup/forgot/reset are rate-limited in memory (`src/lib/server/ratelimit.ts`). Session = random token in an httpOnly cookie
`pc_session`, stored in db with expiry (30 days). No external provider for now.

## Server helpers usable from Server Components (backend implements, UI imports)

```ts
// src/lib/server/session.ts
getCurrentUser(): Promise<PublicUser | null>
// src/lib/server/queries.ts
getCardBySlug(slug: string): Promise<{ card: Card; owner: { name: string; handle: string } } | null>
getCardById(id: string): Promise<Card | null>
listMyCards(userId: string): Promise<Card[]>
listHolder(userId: string): Promise<HeldCard[]>
listPublishedDesigns(opts?: { q?: string; tag?: string }): Promise<PublishedDesign[]>
getPublishedDesign(id: string): Promise<PublishedDesign | null>
```

## HTTP API (all JSON, all return `ApiResult<T>`; 401 when auth required and missing)

| Method & path | Body / query | Returns |
|---|---|---|
| POST `/api/auth/signup` | `{ name, email, password, handle? }` | `PublicUser` (sets cookie) |
| POST `/api/auth/login` | `{ email, password }` | `PublicUser` (sets cookie) |
| POST `/api/auth/logout` | — | `null` |
| POST `/api/auth/forgot` | `{ email }` | `null`, always (no account enumeration); emails a 30-min single-use link via Resend, else logs it |
| POST `/api/auth/reset` | `{ token, password }` | `PublicUser` (sets cookie; signs out all other sessions) — 400 `invalid_reset_token` |
| GET `/api/me` | — | `PublicUser \| null` |
| GET `/api/settings` | — | `UserSettings` |
| PATCH `/api/settings` | `{ premium?: boolean }` | `UserSettings` (`llm.ready`: the shared AI provider is configured) |
| GET `/api/cards` | — | `Card[]` (mine) |
| POST `/api/cards` | `{ name, spec, remixOf? }` | `Card` |
| GET `/api/cards/[id]` | — | `Card` (owner only) |
| PATCH `/api/cards/[id]` | `{ name?, spec?, primary? }` | `Card` |
| DELETE `/api/cards/[id]` | — | `null` |
| GET `/api/cards/[id]/qr?format=svg\|png&size=` | — | image (QR of `${origin}/c/${slug}`) — public by slug too via `/api/share/[slug]/qr` |
| GET `/api/share/[slug]` | — | `{ card: Card, owner: { name, handle }, inHolder: boolean }` (public) |
| GET `/api/share/[slug]/qr` | `?format=svg\|png` | image |
| GET `/api/share/[slug]/vcard` | — | `text/vcard` download |
| GET `/api/holder` | — | `{ entries: HeldCard[], capacity: number, used: number }` |
| POST `/api/holder` | `{ slug }` or `{ cardId }`, optional `note` | `HeldCard` — 409 `{error:"holder_full"}` if full |
| PATCH `/api/holder/[cardId]` | `{ note }` | `HeldCard` |
| DELETE `/api/holder/[cardId]` | — | `null` |
| POST `/api/holder/expand` | — | `PublicUser` (+1 holder; later gated by purchase) |
| POST `/api/generate` | `GenerateRequest` | `GenerateResponse` — signed-in only, 40/hour per user; `quick: true` skips the AI model and has its own 40/hour (`custom` mode → 403 unless premium) |
| POST `/api/uploads` | multipart `file` (image ≤ 4 MB: png/jpg/webp/svg) | `{ id, url }` |
| GET `/api/files/[id]` | — | the file |
| GET `/api/gallery` | `?q=&tag=` | `PublishedDesign[]` |
| POST `/api/gallery` | `{ cardId, name, description?, tags? }` | `PublishedDesign` (content replaced with SAMPLE_CONTENT) |
| POST `/api/gallery/[id]/use` | — | `Card` (new card for me: design spec + my primary card's content) |
| DELETE `/api/gallery/[id]` | — | `null` (author only) |
| POST `/api/account/delete` | `{ password }` signed in, or `{ email, password }` signed out | `null` — deletes the user, their cards, uploads, holder and published designs; 401 `invalid_credentials` |
| POST `/api/reports` | `{ kind: "card"\|"design", target: slug\|designId, reason, details? }` | `null` (public; stored in `db.reports`, emailed to the support address; 10/hour per address) |
| GET `/.well-known/assetlinks.json` | — | Digital Asset Links for the Android app (`ANDROID_CERT_SHA256`) |

Capacity = `user.holders * HOLDER_SLOT_SIZE` (10). Users start with 1 holder.

## Generator (cheap-LLM friendly)

`src/lib/generator/`:
1. **Context** — if `website` given, fetch it server-side (5 s timeout, 500 KB cap), extract
   `<title>`, meta description, og:image, theme-color, favicon/logo, visible text snippet
   (≤ 1500 chars), and hex colours that appear in inline styles/CSS.
2. **Prompt** — built from the catalog arrays (id + one-line description), so the model only
   *picks ids* and writes short copy + hex palette. Asks for N variants in one JSON object.
3. **Provider** — any OpenAI-compatible Chat Completions endpoint (`LLM_BASE_URL`,
   `LLM_API_KEY`, `LLM_MODEL`, optional `LLM_VISION=true` to pass the reference image).
   Works with OpenRouter, Groq, Together, DeepSeek, Gemini's OpenAI endpoint, Ollama, Anthropic's OpenAI-compat endpoint…
   Uses `response_format: {type:"json_object"}` when supported, tolerant JSON extraction otherwise.
4. **Validate & repair** — zod schema; unknown ids snapped to nearest valid id; colours
   normalised to hex; contrast between ink and background enforced (WCAG ≥ 4.5).
5. **Fallback** — no key or LLM error → deterministic heuristic generator (keyword → mood →
   palette/typography/effect), so the app always works.
   The wizard sends a `quick` request next to the normal one: built-in designs show at once and
   the AI ones are added below them when the model answers.
6. **Custom (premium)** — prompt asks for an SVG `path` outline + artwork in the card
   viewBox. Artwork is sanitised with an allowlist (path, rect, circle, ellipse, line,
   polyline, polygon, g, text, linearGradient, radialGradient, stop, defs; no scripts,
   no event handlers, no external hrefs). Fallback includes a few built-in custom shapes
   (microchip, ticket stub, guitar pick, leaf, shield…) matched by keyword.

## Android app

`android/` is a Kotlin app that hosts these pages in a WebView (see `android/README.md`). Pages
detect it through `src/lib/client/native.ts`: the user agent carries `PocketCardsAndroid/<v>`,
`<html>` gets `data-native="android"` before first paint, and `window.PocketCardsNative`
offers share, print, haptics, tilt and "server unreachable". `Card3D` follows the phone's tilt
through `subscribeTilt()`. Everything is a no-op in a browser.

**App updates:** `ANDROID_APP_VERSION` (`src/lib/client/app-links.ts`) is the newest published
version. An installed app older than it shows a dismissible notice in the shell and an Update
action in Settings (`src/components/shell/AppUpdate.tsx`). Release steps are in `android/README.md`.

Weak phones get a cheaper rendering tier, `<html data-perf="low">` (`src/components/perf.ts`,
"Low-power tier" in `globals.css`): no backdrop blur or blurred glows, looping card effects held
still, card light redrawn a few times a second. It is set before first paint for touch devices
with at most 4 cores or 2 GB, or mid-session when the frame rate stays under ~33 fps. Desktop
browsers never get it. Elements marked `web-only` are hidden inside the app.

## Pages (UI)

- `/` — landing (signed out) / redirect to `/holder` (signed in)
- `/login`, `/signup`, `/forgot`, `/reset?token=`
- `/holder` — wallet-like card holder: stacked cards, swipe through, tap to open, capacity meter, "add holder"
- `/cards` — my cards; `/cards/new` — generator wizard; `/cards/[id]` — editor
- `/c/[slug]` — public single-card view (3D card, glow behind, hover anim, QR, save contact, add to holder)
- `/print/[id]` — print layout at exact physical size (single + sheet, optional crop marks)
- `/gallery` — published designs; use / remix
- `/settings` — profile, premium toggle, AI status (read-only), delete account, sign out
- `/privacy`, `/terms`, `/account/delete` — public; the last deletes an account with its email and password (required by Google Play)
