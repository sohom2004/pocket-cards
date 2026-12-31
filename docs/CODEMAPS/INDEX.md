# Codebase map

Where things live. How they work: `docs/ARCHITECTURE.md`. Update this when files or entry points move.

| Path | What |
|---|---|
| `src/app/(app)/` | Signed-in pages: holder, cards, generator wizard (`cards/new/page.tsx`), gallery, settings |
| `src/app/api/` | HTTP API, one `route.ts` per path; card generation is `generate/route.ts` |
| `src/app/c/`, `src/app/print/` | Public card page, print layout |
| `src/app/dev/` | Development only: `catalog` (all styles), `samples` (design lab) |
| `src/components/` | UI; `card/` draws the cards, `shell/` is the app frame |
| `src/lib/types.ts`, `catalog.ts`, `defaults.ts` | Shared contract |
| `src/lib/client/` | Browser helpers; `api.ts` calls the API, `shrink-picture.ts` makes a picture small enough to send, `colours-before.ts` remembers the colours a photo replaced, `native.ts` talks to the Android app |
| `src/lib/server/` | Store (`db.ts`), sessions, uploads, mail; `settings.ts` reads the `LLM_*` settings |
| `src/lib/generator/` | Card generator, see below |
| `android/` | Android app (own README) |
| `supabase/migrations/` | Hosted store schema |
| `src/lib/print-*.ts`, `motion.ts`, `restyle.ts`, `site-background.ts` | Print version, moving backgrounds, changing a card's look, choice of website background |
| `scripts/` | `sample-designs.mjs` (design lab), `bench-models.mjs` (compare AI models) |
| `tests/` | `run.mjs` starts the build and runs everything but `hosted` (`run-hosted.mjs`); `ts-loader.mjs` imports `src/` into Node, `chrome.mjs` opens a real browser, `built.test.mjs` reads the files of the build, `mock-*.mjs` are stand-ins |

## Card drawing (`src/components/card/`)

| File | What |
|---|---|
| `CardRenderer.tsx`, `FrontLegacy.tsx` | Both sides of a card; fronts saved before text was measured |
| `fit.ts`, `place.ts` | Text sizes and line breaks, the part of a custom shape words may use; where each piece stands in mm |
| `effects.tsx`, `contours.ts`, `motion/` | Still and moving backgrounds |
| `PhotoShade.tsx` | Colours and local shade of words on a photo, even wash over a website's soft backdrop |
| `motifs.tsx`, `inks.ts`, `shape.ts` | Drawings, their colours, card outlines |
| `BackgroundPreview.tsx` | A background without words |

## Generator (`src/lib/generator/`)

| File | What |
|---|---|
| `index.ts` | Entry points `generateCards()` and `designCards()`: website → AI or offline → checked cards |
| `brand.ts` and the files it uses | Reading the website: [website-reader.md](website-reader.md) |
| `theme.ts` | The site's look as a card |
| `photo.ts` | Whether a background photo is light or dark |
| `design.ts`, `rules.ts`, `recipes.ts` | The design engine, its knowledge of trades, its looks |
| `prompt.ts`, `custom.ts` | What the model is asked; custom shapes |
| `answers.ts` | Reading what the model wrote |
| `race.ts` | Which model runs when; first usable answer wins |
| `llm.ts` | One chat request, retries, finding JSON in answers |
| `gate.ts` | Queue shared by all AI requests |
| `models.ts` | Known NVIDIA models, stand-in list, order for whole cards, thinking switches |
| `normalize.ts`, `schema.ts`, `facts.ts` | Turning any answer into a valid card; which facts may be printed |
| `fallback.ts` | Offline designs |
| `sanitize.ts`, `color.ts` | SVG safety, colours |
