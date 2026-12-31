# Map: reading a website

From an address to `BrandProfile` (`src/lib/types.ts`). Entry point: `analyzeBrand` in `src/lib/generator/brand.ts`.
How the parts fit together: "Generator" in [ARCHITECTURE.md](../ARCHITECTURE.md). Files are in `src/lib/generator/`.

| Step | File | Does |
|---|---|---|
| Fetch | `context.ts` | SSRF guard, retries, size limits, stylesheets; name, text, contacts, fonts |
| | `app-shell.ts` | fills an empty page from the app's script, read as text |
| | `app-worker.ts`, `app-script.ts` | reads that script in a thread with little memory, which can be stopped; `app-script.ts` is what runs there |
| | `js-scan.ts`, `js-names.ts` | brackets and blocks of that script; what a name stands for |
| | `budget.ts` | caps the work one page may cost |
| Parse | `dom.ts` | small HTML tree |
| | `css.ts`, `css-color.ts` | cascade, custom properties; colours |
| | `initial-theme.ts` | dark or light theme set by an inline script |
| Look | `backdrop.ts` | layers behind the headline; what its pictures are |
| | `pictures.ts` | which file of a picture, photo or not, conversion for the store |
| | `raster.ts` | opens PNG, JPEG, WebP, AVIF within limits; makes a picture smaller before it is stored |
| | `pixels.ts` | colours and detail of a picture |
| | `svg-pixels.ts`, `svg-numbers.ts` | draws an SVG in a process of its own |
| | `turns.ts` | one queue for each kind of heavy work (drawings, pictures, app scripts), users in turn |
| | `motion.ts` | names the movement behind the headline |
| Logo | `logo-svg.ts`, `sanitize.ts` | takes an inline logo out of the page; cleans SVG |
| | `logo.ts` | measures the stored logo |
| Use | `theme.ts` | surfaces of the cards from the brand |

Tests: `tests/brand.test.mjs` (whole read, with a stand-in network), `tests/website-reader.test.mjs` (background, pictures, app pages), `tests/motion.test.mjs`, `tests/logo.test.mjs`.
