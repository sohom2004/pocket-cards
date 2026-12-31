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
`supabase/migrations/`). Rate limits, the LLM queue and the memory of slow models are per instance in that setup.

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
| POST `/api/brand` | `{ website }` | `BrandReading`: what the site's look is, and in `look` the background a card would get — signed-in only, 30/hour |
| POST `/api/uploads` | multipart `file` (image ≤ 4 MB: png/jpg/webp/svg). The app makes large pictures smaller before it sends them (`lib/client/shrink-picture.ts`, inside `api.uploads.create`). Raster pictures are stored smaller (`generator/raster.ts`); 400 `picture_unreadable` or `picture_too_large`, 503 `pictures_busy`, with a message for the person | `{ id, url }` |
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

`src/lib/generator/` (reading a website, file by file: [CODEMAPS/website-reader.md](CODEMAPS/website-reader.md)):
1. **Context** (`context.ts`, `brand.ts`, `backdrop.ts`, `pixels.ts`…; `budget.ts` caps the work one page may cost) — if `website` is given, read
   it server-side: name, text, logo and its tone, brand colours, fonts, corners and page backdrop.
   - `backdrop.ts` — what lies behind the headline. A photo is never used as a backdrop by itself; the
     photo behind the headline, the still of its film or the picture beside it is stored and given as `BrandProfile.sitePhotoUrl`.
   - `pictures.ts` — which file of a picture to ask for, photo or not, and turning AVIF and SVG into files the store takes.
   - `raster.ts` — the only place that opens a raster picture from outside: known kinds by their first bytes (never SVG),
     a pixel limit per kind (the high one for a JPEG only when it is known to be read in strips), one at a time, users in
     turn (`turns.ts`); a file that ends too early is refused,
     except a JPEG that lacks only its end mark or its last few rows. `shrinkPicture` runs before anything is stored: longest side 1600 (photo) or
     1024 (logo, see-through picture), upright, no camera notes, WebP; small and moving pictures stay as they are.
   - `app-shell.ts` — a page that a browser fills in (empty HTML, the page in a script): writes down the first
     screen by reading the compiled JSX as text. Nothing from a site is run. Every character written is counted
     before it is added. `app-worker.ts` does this in a thread with 128 MB that is stopped after 3 s, as a second line: if
     it ends early, the read is partial ("app: …") and the server goes on. `js-scan.ts` finds brackets and blocks and pays
     the budget for every character; `js-names.ts` says what a name stands for at one place, or that it is unknown. E-mail and
     phone found only in a script count when the page makes a link of them.
   - `initial-theme.ts` — the dark or light theme an inline script would set for a first visit.
2. **One design engine** (`design.ts`), used with and without AI. For each card of a set it lists
   every look × layout × type × format the rules allow, lays the real text out in each, scores
   them and takes the best. A set is three ideas: one about its lettering, one with a single
   large drawing, one about colour or material. The seed only breaks ties; `avoid` pushes seen combinations out.
   - `rules.ts` — trades (whole-word matching) with their colours, recipes, typefaces and shapes,
     and those that do not suit them; subjects (`SUBJECTS`: what the person works with, which
     outranks the job title for drawing and colour); moods; the contact that leads; formats; where a logo can be read. A set has at most one unusual shape.
   - `recipes.ts` — hand-tuned looks (type, texture, finish, layouts that work together).
   - `theme.ts` — with a website, looks come from the brand instead: card 1 is the site itself,
     card 2 the same brand calmer or inverted, card 3 its main colour at full volume. Backdrops
     below 0.5 confidence are ignored; a backdrop picture is used on one card only. A pattern found over a
     gradient is drawn faintly over the card's (`background.texture`). If the site
     moves, card 1 carries that movement (`background.motion`), with the logo and no drawing; the
     other cards stay still. A model never supplies movement.
     `siteBackground` in the request says where the site's background goes: `all` cards, the `first` (default) or `none`.
     On all cards the layouts differ, and the colours are chosen to read on all of a picture (`ownSurface`).
     A plain page colour is no background here. In custom mode the field puts the background on the model's cards too;
     without it they keep the model's colours. The site's photo (`sitePhotoUrl`) goes the way of every picture background
     (`referenceImageUrl` with effect `image`).
     On a photo the words are near-white or near-black, with a soft shade behind each block of them and the rest left clear
     (`components/card/PhotoShade.tsx`). The shade is as strong as 4.5:1 over a pure white or black pixel needs, since a photo may have
     any colour anywhere. Whether the photo is bright is looked at once (`photo.ts` for a new card, `readPictureTone` in the
     editor), kept as `background.imageTone`, and the card's palette becomes a light or a dark one to match. Near-black words need a
     photo known to be bright: with an unknown or dark one (a palette picked afterwards) a light card gets white words too.
     Cards on a photo that were saved before this keep their look, the palette's own words on an even wash, until their photo is changed or they get one of the newer layouts
     (`NEW_LAYOUTS` in `fit.ts`; words there would not read on the old wash): they have neither a tone nor measured text.
     A website's soft backdrop picture is no photo. The reader notes its darkest and lightest colour, those that a wash of some hue can turn into them, and how far the page covers it
     (`background.soft`), and it lies under one even wash as strong as the site's own, stronger only where the words need it. `photo.test.mjs` measures the contrast and how much of the photo stays clear.
   - `motion.ts` — recognises movement in a page's HTML, CSS and scripts by reading them as text
     (nothing is run, no source is copied) and names one of our own families for it.
   - `components/card/fit.ts` — measures text with font width tables. The renderer draws the same
     plan, so what the engine accepts is what is shown: nothing is cut off, and no text is
     printed under 7 pt (contacts) or 6.5 pt (title line). It also sizes logos and initials and
     reports the empty part of the card (`free`). A custom shape is laid out as a smaller plain card whose words fill the
     largest box inside the outline (`textArea`), so no layout can run over the edge; where a layout has no room there, the
     words are centred. `custom-shape-text.test.mjs` checks this for every built-in outline and some that models drew.
   - `logo.ts` — measures the stored logo once: visible part, proportions, and whether it has a
     single colour, which part is the symbol and which small lettering, and its pixel height. Only a
     single-colour logo is ever repainted. Saved as `content.logoMark`. A mark known by its colours, or with nothing to
     cut through, is only shown `whole`; a logo of many colours gives neutral grounds; `shadow` drops a baked-in shadow.
     A logo uploaded later is measured when its card is saved (`server/logo-mark.ts`); until then, and in layouts it
     does not suit, `fit.ts` sets it as large as goes in, or shows the initials or the company.
   - `components/card/motifs.tsx` — the drawings (`spec.motif`), on exactly one card of a set, only in
     `free`. `motif: "logo"` is a website's own symbol cropped large. Not used on custom shapes or
     photo backgrounds. Each gets the ground (`g`) and a colour that shows on its main ink (`d`).
     A drawing ends at a trim, at a panel edge or whole inside its area (tested); one subject, one drawing.
   - The `marquee` layout sets the company name (`plan.word`) across the card, cut by the lower edge.
   - With a website, only its background, primary and secondary colour may fill a card or panel, and all
     cards of both sets keep its typeface (related faces only after "more variations").
   - What a model writes is untrusted, as it also reads the website: name, company, contacts and back text
     only print if the person or the site wrote them: a phone number as it stands there, a title only as a phrase about the person that is not denied, wished for or somebody else's (`facts.ts`).
   - A brand (a logo, or a website whose colours were read) never gets a hue that is not its own: without one in the site,
     the logo or the brief it stays black, white and grey (`siteTheme`; for a model's own palette `brandPalette`).
   - A trade the person's own words name for certain (`brief.trade`) limits the model's drawing to that trade's.
   **Prompt** (`prompt.ts`) — the model first reads the brief (`subject`, `feel`, `lead`), which
   feeds the same rules, then names three ideas (lettering, drawing, colour) with a drawing
   chosen from the described list (`MOTIF_LINES`), two alternatives and a reason. Type, colour, layout and format stay with
   the rules. The engine is told which set the user already sees (`instant`), so the AI set shows another drawing and other compositions. It writes no tagline: only the user's own or the site's short slogan is printed. The ideas never bypass the rules; missing or
   bad answers are filled in by the rules. Custom shapes and photo backgrounds use a free-form prompt.
3. **Provider** — any OpenAI-compatible Chat Completions endpoint (`LLM_BASE_URL`,
   `LLM_API_KEY`, `LLM_MODEL`, optional `LLM_VISION=true` to pass the reference image).
   Works with OpenRouter, Groq, Together, DeepSeek, Gemini's OpenAI endpoint, Ollama, Anthropic's OpenAI-compat endpoint…
   Uses `response_format: {type:"json_object"}` when supported, tolerant JSON extraction otherwise.
   Several models can stand in for each other (`LLM_FALLBACK_MODELS`, built in for NVIDIA): when
   one is slow or fails the next starts, the first usable answer wins and the rest are cancelled;
   whole cards (custom shapes, photos) start with the models that finish such long answers
   (`race.ts`, `gate.ts`, `models.ts`; details in `src/lib/generator/README.md`).
4. **Validate & repair** — zod schema, id snapping, hex colours, then `enforceDesignRules` as the
   last gate for every card: contrast, texture strength, logo readability, text fit.
5. **Fallback** — no key or LLM error → the same engine without wishes, so the app always works.
   The wizard sends a `quick` request next to the normal one: built-in designs show at once and
   the AI ones are added below them when the model answers.
6. **Custom (premium)** — prompt asks for an SVG `path` outline + artwork in the card
   viewBox. Artwork is sanitised with an allowlist (path, rect, circle, ellipse, line,
   polyline, polygon, g, text, linearGradient, radialGradient, stop, defs; no scripts,
   no event handlers, no external hrefs). Fallback includes a few built-in custom shapes
   (microchip, ticket stub, guitar pick, leaf, shield…) matched by keyword.

**Saved cards.** `background.colors` (up to 5 hex) and `angle` carry a gradient of their own. Every new
card has `colors` set, even if empty; the renderer uses the measured layout for those and
`FrontLegacy.tsx` for older cards, which therefore look exactly as before (`isMeasured` in `fit.ts`).
Picking a palette empties `colors` but never removes it, and picking an effect switches the
movement off (`src/lib/restyle.ts`), so the choice is always visible. So does uploading a picture the movement would cover.
`spec.siteLook` remembers the website's background and the colours that read on it, on every card made from a site that
has one, so the editor can offer it again (`withSiteLook`). Only the owner gets it: shared, held and published cards go without.

## Moving backgrounds

`background.motion` holds a family (`ribbons`, `strokes`, `streams`, `blend`, `blobs`, `particles`,
`waves`, `pan`, `zoom`, `grain`), pace, direction, seed and colours; `src/lib/motion.ts` validates it and
`backdropToBackground()` turns a site's backdrop into a card background. `components/card/motion/`
draws it: `paint.ts` paints a frame for a phase 0..1 (1 equals 0, so loops have no seam), `loop.ts`
is the one shared clock, `MotionLayer.tsx` the layer above the effect. Phase 0 is the still picture,
used for `still`, reduced motion and weak phones. Behind text the movement is covered as far as
readable text needs: the text boxes come from `components/card/place.ts`, which works out in mm where
every part of a front stands. `off: true` keeps the movement but does not show it.
A canvas that cannot be drawn is hidden and reported once in the console; the still background stays.

## Print version

`planPrint(spec, logoInk)` in `src/lib/print-spec.ts` draws both sides as flat shapes in mm when they
are needed; nothing is stored. Words are at least 6.5 pt and 7:1 on plain paper, lines at least
0.2 mm, and dark cards become light paper with areas of their colour. Every supplied detail is on
the front or the back; what truly cannot fit is listed in `omitted` and shown to the user.
- `print-front.ts` tries a new card in its own screen arrangement first (`place.ts`), with its
  drawing, large symbol, panel, frame or a flat scene of its background where that is clear of text.
  The `marquee` word, cut by the lower edge on purpose, is drawn out into the bleed by `PrintFace`.
- `print-spec.ts` arranges older cards, and those whose words need more room.
- `print-scene.ts` flat scenes for effects and movement; `print-model.ts` shared types, logo colours;
  `print-shape.ts` safe areas; `print-art.ts` custom-shape artwork, whose ids `scope-ids.ts` keeps apart on screen and paper; `components/print/PrintFace.tsx` the SVG.
- `components/card/inks.ts` colour choices that screen and print must make alike.
- `/dev/motion` (development only) shows cards from a JSON file live, still or as printed.

## Tests

`npm test` needs a production build (`npm run build`): it runs the rule tests (`generator`, `brand`,
`motion`, `print`, `restyle`, `logo`, `scope-ids`, `site-background`, `website-reader`, `place`, `photo`, `motion-layer`, `custom-shape-text`) and then the API tests against a temporary server. `place`
draws cards of every layout in an installed Chrome (or `CHROME_PATH`; without one it is reported as
skipped) and compares every text and logo with `place.ts`, so change a layout in both.
`motion-layer` opens a shared card in the same browser with no canvas to spare.
`npm run test:hosted` runs the hosted-storage tests with its own fake Supabase.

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
- `/print/[id]` — print layout at exact physical size (single + sheet, optional crop marks), print-friendly or as on screen
- `/gallery` — published designs; use / remix
- `/settings` — profile, premium toggle, AI status (read-only), delete account, sign out
- `/privacy`, `/terms`, `/account/delete` — public; the last deletes an account with its email and password (required by Google Play)
