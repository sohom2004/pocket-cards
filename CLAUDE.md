@AGENTS.md

# Pocket Cards

Digital business card app (web first, mobile later). Read `docs/ARCHITECTURE.md` before changing anything.

## Rules
- Shared contract: `src/lib/types.ts`, `src/lib/catalog.ts`, `src/lib/defaults.ts`. Change shapes only deliberately and update every consumer.
- Colour: black background with a faint gradient; Apple-like glass UI. Never use generic hues (plain blue, green, orange, yellow, red, purple) for UI chrome or palettes. Use champagne, pearl, smoke, oxblood, sage-grey, ink-type tones.
- UI design follows the `apple-design` skill in `.claude/skills/apple-design` (HIG, Liquid Glass).
- The LLM generator must work with any cheap OpenAI-compatible model and must fall back to the offline heuristic generator when no key is configured.
- Premium is a settings toggle for now (`user.premium`); custom-shape designs require it.
- Local JSON persistence in `data/` (gitignored).
