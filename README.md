# Pocket Cards

Digital business cards that feel like objects. Design a card (with or without an LLM),
share it by link or QR, and keep the cards other people share with you in a virtual
card holder. Web first; the JSON API is plain enough for a mobile client to reuse.

## Features

- **Card generator** — describe your business, paste a website, drop in a logo or a
  reference image, and pick from three directions. Uses any OpenAI-compatible model, and
  falls back to a built-in offline designer when no key is configured.
- **Card renderer** — 11 formats (including round, pill, ticket and custom silhouettes),
  32 background effects (glass, metal, marble, topographic, holographic and more), 14 layouts,
  finishes, and pointer-driven 3D tilt with moving light. Cards can be any colour.
- **Editor** — content, format, layout and type, palette, effect, motion and finish, and
  the back face (QR, logo, text or pattern), with a live 3D preview and autosave.
- **Sharing** — a public page per card (`/c/<slug>`), QR as SVG or PNG, and vCard download.
- **Holder** — a wallet you swipe through; tap a card to open it, add a note, or remove it.
  Each holder has 10 slots; more holders can be added.
- **Gallery** — publish a design (your details are replaced with sample content) and let
  others start from it.
- **Print** — front, back or both, single card or a full A4 / US Letter sheet, with
  bleed and crop marks.
- **Premium** — custom card shapes described in words ("a card shaped like a microchip").

The app chrome is dark only, in the Liquid Glass style, and deliberately has no stock
hues. Cards themselves have no colour restrictions.

## Run it

Requires Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:3000
```

Sign up with any email and password (accounts are local). Other scripts:

```bash
npm run build      # production build
npm run start      # serve the production build
npx eslint src     # lint
npx tsc --noEmit   # type-check
```

`/dev/catalog` shows every format, effect, layout, typography set, finish and animation
on any palette.

## LLM configuration

The generator works with no configuration at all: without a key it uses the offline
heuristic designer. To use a model, copy `.env.example` to `.env.local` and fill it in:

```bash
LLM_BASE_URL=https://integrate.api.nvidia.com/v1   # any OpenAI-compatible Chat Completions endpoint
LLM_API_KEY=
LLM_MODEL=nvidia/nemotron-3-ultra-550b-a55b     # small, cheap models are fine
LLM_VISION=false                                # true sends reference images to models that accept them
```

On NVIDIA's endpoint other free models step in by themselves when this one is slow or fails;
`LLM_FALLBACK_MODELS` in `.env.example` changes that.

**Still on `minimaxai/minimax-m3.1-flash` or `z-ai/glm-5.3-flash`?** Change `LLM_MODEL` in the host's settings: in December 2026
neither answered on the free endpoint. The app tries `LLM_MODEL` first whatever it is, so somebody waits 6 seconds
(20 for a custom shape or a photo) for it every few minutes. The server log shows it as `[ai] model=… outcome=…`.

This one provider and key are shared by every user: there is no per-user key, and the key
never leaves the server. When hosting (Render, Vercel, Fly…), set the same variables in the
host's environment settings instead of a file. The prompt is built from the catalog in `src/lib/catalog.ts`, so the
model only ever picks from ids the renderer supports; anything invalid is normalised, and
a failed call falls back to the offline designer.

## Premium

Premium is a switch in **Settings** for now (`user.premium`); there is no billing yet. It
unlocks custom-shape designs in the generator.

## Data

Everything is stored locally in `data/` (gitignored): `data/db.json` for users, sessions,
cards, holders and published designs, and `data/uploads/` for images. Set
`POCKET_CARDS_DATA_DIR` to use another folder. Delete the folder to start fresh.

## Project structure

```
src/
  app/
    (app)/            signed-in pages: holder, cards, cards/new (generator), cards/[id] (editor), gallery, settings
    c/[slug]/         public card page
    print/[id]/       print layout
    dev/catalog/      renderer showcase
    api/              JSON API (auth, cards, holder, share, generate, uploads, gallery, settings)
    globals.css       design tokens, glass, and all card renderer CSS
  components/
    card/             CardRenderer, Card3D, effects, contours, shape geometry
    holder/ cards/ public/ print/ landing/ shell/
  lib/
    types.ts catalog.ts defaults.ts   shared contract: CardSpec, catalogs, defaults
    generator/        context extraction, prompt, LLM call, normalisation, offline fallback
    server/           JSON store, auth, sessions, queries, QR, vCard, uploads
    client/           typed API helpers, colour utilities
docs/ARCHITECTURE.md  API reference, ownership and design notes
```

Built with Next.js 16 (App Router, Cache Components), React 19, Tailwind CSS v4,
TypeScript, zod, `motion` and `qrcode`.

## Roadmap

- **Mobile app** — a native client on the same JSON API, with wallet-style holder,
  NFC / QR exchange and device tilt driving the card light.
- **Purchases** — additional holders and Premium as real purchases; today
  `POST /api/holder/expand` and the Premium switch are free.
- **Database** — swap the JSON store for Postgres. All access goes through
  `src/lib/server/db.ts`, so the API and UI stay as they are.
- Team cards, analytics on card views, and wallet passes.
