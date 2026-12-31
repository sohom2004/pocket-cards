// Unit tests for the website brand extractor. No network: pages are small fixtures.
// Run with `node --test tests/brand.test.mjs`. TypeScript is transpiled with the installed `typescript`.
// Contents (line):
//     84  framework defaults
//    103  dark or light
//    122  backdrop
//    166  partial reads
//    317  slow lines
//    454  missing stylesheets
//    509  fonts
//    517  logo
//    598  social links
//    629  safety
//    814  colour syntax
//    826  what the person is told
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { Worker } from "node:worker_threads";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dirname, "..");
const GEN = path.join(ROOT, "src/lib/generator");
let dir, web, brand, context, backdropMod, pixels, colors, css, logoSvg, socials, sanitize, budget, store;

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "pc-brand-"));
  mkdirSync(path.join(dir, "generator"));
  mkdirSync(path.join(dir, "server"));
  symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"));
  for (const f of ["app-script", "app-shell", "app-worker", "brand", "backdrop", "budget", "color", "context", "css", "css-color", "dom", "initial-theme", "js-names", "js-scan", "logo-svg", "motion", "pictures", "pixels", "raster", "sanitize", "socials", "svg-numbers", "svg-pixels", "turns"]) {
    const js = ts.transpileModule(readFileSync(path.join(GEN, `${f}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
    writeFileSync(path.join(dir, "generator", `${f}.mjs`), js.replace(/(from\s+")(\.[^"]+)(")/g, "$1$2.mjs$3").replace(/from "node:https"/, 'from "../server/https.mjs"').replace("./app-script.ts", "./app-script.mjs"));
  }
  // No network: https requests are answered by `web.answer(url, attempt)` (see "partial reads").
  writeFileSync(path.join(dir, "server", "https.mjs"), `import http from "node:http"; import { EventEmitter } from "node:events"; import { Readable } from "node:stream";
    export const web = { answer: () => null, seen: new Map(), port: 0 };
    class Agent { destroy() {} }
    function request(url, opts, cb) {
      web.asked?.(url.pathname);
      // A real server on this machine; the extractor itself would refuse the address.
      if (web.port) return http.request({ host: "127.0.0.1", port: web.port, path: url.pathname, headers: opts.headers, signal: opts.signal, agent: false }, cb);
      const req = new EventEmitter();
      const n = (web.seen.get(url.pathname) ?? 0) + 1; web.seen.set(url.pathname, n);
      let timer;
      req.end = () => {
        const a = web.answer(url.pathname, n) ?? { status: 404 };
        opts.signal?.addEventListener("abort", () => { clearTimeout(timer); req.emit("error", opts.signal.reason); }, { once: true });
        timer = setTimeout(() => {
          if (a.error) return req.emit("error", Object.assign(new Error(a.error), { code: a.error }));
          cb(Object.assign(Readable.from([Buffer.from(a.body ?? "")]), { statusCode: a.status ?? 200, headers: { "content-type": a.type ?? "text/html" } }));
        }, a.delay ?? 0);
      };
      return req;
    }
    export default { Agent, request };`);
  // The store is not under test.
  writeFileSync(path.join(dir, "server", "uploads.mjs"), "export const sanitizeUploadedSvg = (s) => s; export const sniffImage = (b) => (b[0] === 0x89 ? { mime: 'image/png', ext: 'png' } : String(b).startsWith('<svg') ? { mime: 'image/svg+xml', ext: 'svg' } : null); export const SHARED = 'system'; export const owners = []; export const saveImageBuffer = async (owner) => (owners.push(owner), { id: 'x', url: '/api/files/x' });");
  const load = (f) => import(pathToFileURL(path.join(dir, "generator", `${f}.mjs`)));
  ({ web } = await import(pathToFileURL(path.join(dir, "server", "https.mjs"))));
  [brand, context, backdropMod, pixels, colors, css, logoSvg, socials, sanitize, budget] = await Promise.all(["brand", "context", "backdrop", "pixels", "css-color", "css", "logo-svg", "socials", "sanitize", "budget"].map(load));
  store = await import(pathToFileURL(path.join(dir, "server", "uploads.mjs")));
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Read a fixture: `styles` are the site's own CSS; `lib` is framework CSS. */
function read(body, styles = "", { lib = "", htmlAttrs = "", head = "" } = {}) {
  const html = `<!doctype html><html ${htmlAttrs}><head>${head}</head><body>${body}</body></html>`;
  const url = new URL("https://site.example/");
  const site = context.extractContext(html, url, styles);
  const page = brand.readPage(html, [{ css: lib, lib: true }, { css: styles }], site);
  return { html, site, page, scene: page.scene, tokens: page.tokens, backdrop: page.scene.backdrop, colors: (logo) => brand.pickColors(page, logo, page.scene.backdrop.base) };
}
/** CPU time of this thread in ms: other work on the machine must not fail a test. */
const cpuTime = (fn) => { const now = () => { const u = (process.threadCpuUsage ?? process.cpuUsage).call(process); return (u.user + u.system) / 1000; }; const t = now(); fn(); return now() - t; };
const HERO = `<header><a href="/">Home</a></header><main><section class="hero"><h1>Big headline here</h1><p>Some words that explain the thing.</p><a class="btn btn-primary" href="/go">Go now</a></section></main>`;
const BOOTSTRAP = `/*! Bootstrap v3.3.7 */ body{font-family:"Helvetica Neue",Arial,sans-serif;color:#333;background-color:#fff} code{font-family:Menlo,Monaco,monospace} a{color:#337ab7} .btn-primary{color:#fff;background-color:#337ab7;border-color:#2e6da4} .btn-primary:hover{background-color:#286090} .text-success{color:#3c763d}`;

describe("framework defaults", () => {
  test("Bootstrap's stock colours and code font never become the brand", () => {
    const r = read(HERO, "", { lib: BOOTSTRAP });
    assert.equal(r.colors().primary, undefined);
    assert.equal(r.tokens.headingFont, undefined);
    assert.deepEqual(r.site.colors, []);
    assert.equal(r.colors(["#f26522"]).primary, "#f26522", "the logo's colour is used instead");
  });
  test("the site's own button colour wins over the framework's", () => {
    const r = read(HERO, `.btn-primary{background-color:#f26522}`, { lib: BOOTSTRAP });
    assert.equal(r.colors().primary, "#f26522");
  });
  test("library files are recognised, a Bootstrap build in the site's colours is not one", () => {
    assert.ok(context.isLibrarySheet("https://maxcdn.bootstrapcdn.com/bootstrap/3.3.7/css/bootstrap.min.css", ""));
    assert.ok(context.isLibrarySheet("https://a.example/app.css", "/*! Bootstrap v5.3.2 */ :root{--bs-primary:#0d6efd}"));
    assert.ok(!context.isLibrarySheet("https://a.example/app.css", "/*! Bootstrap v5.3.2 */ :root{--bs-primary:#a1207b}"));
  });
});

describe("dark or light", () => {
  test("a dark wrapper decides, not the white bar above it or an unused stylesheet rule", () => {
    const body = `<div class="bar">News</div><div class="frame">${HERO}</div>`;
    const r = read(body, `:root{--bg:#08090a} .bar{background:#fff} .frame{background:var(--bg);color:#f7f8f8} .promo{background:#0052ff} .a{background:#fff} .b{background:#fff}`);
    assert.equal(r.backdrop.base, "#08090a");
    assert.equal(r.tokens.text, "#f7f8f8");
    assert.notEqual(r.colors().primary, "#0052ff");
  });
  test("themes set by an inline next-themes script: system means light", () => {
    const css = `body{background:#111} [data-theme=light] body{background:#fdfdfd}`;
    const script = (d) => `<script>((a,b)=>{})("data-theme","theme","${d}",null,["dark","light"],null,true,true)</script>`.replace("((a,b)=>{})", "(function(){})");
    assert.equal(read(script("system") + HERO, css).backdrop.base, "#fdfdfd");
    assert.equal(read(script("dark") + HERO, css).backdrop.base, "#111111");
  });
  test("dark-mode media rules do not apply to a default visitor", () => {
    assert.equal(read(HERO, `body{background:#fafafa} @media (prefers-color-scheme:dark){body{background:#000}}`).backdrop.base, "#fafafa");
  });
});

describe("backdrop", () => {
  test("a plain page is solid with high confidence, whatever its buttons, text and footer do", () => {
    const r = read(HERO + `<footer class="f">x</footer>`, `body{background:#fff} .btn{background:linear-gradient(90deg,#f0f,#0ff)} h1{background:linear-gradient(#f00,#00f);-webkit-background-clip:text;background-clip:text} .f{background:linear-gradient(red,blue)}`);
    assert.deepEqual([r.backdrop.kind, r.backdrop.base, r.backdrop.colors], ["solid", "#ffffff", []]);
    assert.ok(r.backdrop.confidence >= 0.9);
  });
  test("linear gradient on the hero", () => {
    const { backdrop: b } = read(HERO, `.hero{background:linear-gradient(to right,#ff0080,#7928ca)}`);
    assert.deepEqual([b.kind, b.angle, b.colors], ["linear", 90, ["#ff0080", "#7928ca"]]);
  });
  test("blurred blobs behind the hero are a mesh, flattened onto the page colour", () => {
    const body = HERO.replace("<h1>", `<div class="glow" aria-hidden="true"><i class="one"></i><i class="two"></i></div><h1>`);
    const { backdrop: b } = read(body, `body{background:#fff} .hero{position:relative} .glow{position:absolute;inset:0} .glow i{position:absolute;width:300px;height:300px;filter:blur(80px)} .one{background:#ff0000;opacity:.5} .two{background:oklch(0.7 0.15 250)}`);
    assert.equal(b.kind, "mesh");
    assert.equal(b.colors[0], "#ff8080");
    assert.equal(b.colors.length, 2);
  });
  test("a grid drawn with thin gradients is a pattern; page-wide noise is grain", () => {
    const grid = read(HERO, `.hero{background-image:linear-gradient(#0002 1px,transparent 1px),linear-gradient(90deg,#0002 1px,transparent 1px);background-size:40px 40px}`).backdrop;
    assert.deepEqual([grid.kind, grid.pattern], ["pattern", "grid"]);
    const grain = read(HERO, `body{background:#0b0c11} body::after{content:"";position:fixed;inset:0;opacity:.04;background-image:url(/noise.png)} .hero{background:#0b0c11}`).backdrop;
    assert.deepEqual([grain.kind, grain.pattern], ["solid", "grain"]);
  });
  test("a tailwind arbitrary background image is found; off-screen preloads are not", () => {
    const body = `<div style="position:fixed;left:-9999px;width:1px"><img src="/slide.jpg"></div>` + HERO.replace('class="hero"', 'class="bg-[url(/brand/wave.jpg)] bg-cover"');
    const { scene } = read(body, String.raw`.bg-\[url\(\/brand\/wave\.jpg\)\]{background-image:url(/brand/wave.jpg)} .bg-cover{background-size:cover}`);
    assert.deepEqual(scene.images.map((i) => [i.url, i.covers]), [["https://site.example/brand/wave.jpg", true]]);
  });
  test("soft picture: kept with its colours; photo: left out, the page around it counts", async (t) => {
    let sharp;
    try { sharp = (await import("sharp")).default; } catch { return t.skip("sharp is not installed"); }
    const make = (fn) => { const d = Buffer.alloc(64 * 64 * 3); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) d.set(fn(x, y), (y * 64 + x) * 3); return sharp(d, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer(); };
    const soft = await make((x, y) => [255 - x * 2, 120 + y, 140 + x]);
    let s = 1;
    const photo = await make(() => [0, 0, 0].map(() => (s = (s * 16807) % 2147483647) % 256));
    const page = () => read(HERO, `body{background:#f3ede2} .hero{background:#202a26 url(/hero.jpg) center/cover;color:#fff}`).scene;
    const kept = await backdropMod.settleBackdrop(page(), async () => soft, async () => "/api/files/abc");
    assert.deepEqual([kept.kind, kept.imageUrl], ["image", "/api/files/abc"]);
    assert.ok(kept.colors.length >= 2);
    const left = await backdropMod.settleBackdrop(page(), async () => photo, async () => assert.fail("photos are not stored"));
    assert.deepEqual([left.kind, left.base, left.imageUrl], ["solid", "#f3ede2", undefined]);
  });
});

describe("partial reads", () => {
  const drop = () => Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
  const wait = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener("abort", () => { clearTimeout(t); no(signal.reason); }); });
  const png = async () => {
    const sharp = (await import("sharp")).default;
    const d = Buffer.alloc(64 * 64 * 3);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) d.set([255 - x * 2, 120 + y, 140 + x], (y * 64 + x) * 3);
    return sharp(d, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer();
  };
  const PAGE = `<html><head><link rel="stylesheet" href="/site.css"></head><body>${HERO}</body></html>`;
  const CSS = `body{background:#ededed;color:#222} .hero{background:url(/wave.png) center/cover}`;
  /** Serves the page; `over` may replace the answer for a path and attempt. */
  const serve = (image, over = () => undefined) => {
    web.seen.clear();
    web.answer = (p, n) => over(p, n) ?? { "/": { body: PAGE }, "/site.css": { body: CSS, type: "text/css" }, "/wave.png": { body: image, type: "image/png" } }[p];
  };

  test("a dropped fetch is tried once more, a refusal is not", async () => {
    let n = 0;
    assert.equal(await context.fetchWithRetry(async () => { if (++n === 1) throw drop(); return "ok"; }, { budgetMs: 1000, slowMs: 500 }), "ok");
    assert.equal(n, 2);
    n = 0;
    await assert.rejects(context.fetchWithRetry(async () => { n++; throw drop(); }, { budgetMs: 1000, slowMs: 500 }), /hang up/);
    assert.equal(n, 2, "two tries at most");
    n = 0;
    await assert.rejects(context.fetchWithRetry(async () => { n++; throw new Error("Refusing to fetch a private address"); }, { budgetMs: 1000, slowMs: 500 }), /private/);
    assert.equal(n, 1);
  });
  test("a stalled fetch gets a second try beside it, within the time limit", async () => {
    const aborted = [];
    const get = async (signal, _ms, attempt) => { signal.addEventListener("abort", () => aborted.push(attempt)); await wait(attempt === 1 ? 5000 : 20, signal); return attempt; };
    const t = performance.now();
    assert.equal(await context.fetchWithRetry(get, { budgetMs: 1000, slowMs: 60 }), 2);
    assert.ok(performance.now() - t < 500);
    assert.ok(aborted.includes(1), "the stalled try is stopped");
    const t2 = performance.now();
    await assert.rejects(context.fetchWithRetry((s) => wait(5000, s), { budgetMs: 400, slowMs: 60 }), /Timed out/);
    assert.ok(performance.now() - t2 < 800);
    const slowButFine = await context.fetchWithRetry(async (s, _ms, a) => { await wait(a === 1 ? 150 : 5000, s); return a; }, { budgetMs: 1000, slowMs: 60 });
    assert.equal(slowButFine, 1, "a slow first try may still win");
  });
  test("a lost picture: CSS gradients stand in, flat colour alone is not vouched for", async () => {
    const lost = async (css) => { const why = []; const b = await backdropMod.settleBackdrop(read(HERO, css).scene, async () => { throw drop(); }, async () => null, (e) => why.push(e.code)); assert.deepEqual(why, ["ECONNRESET"]); return b; };
    const blend = await lost(`.hero{background:radial-gradient(#ff80c0,transparent),radial-gradient(#80c0ff,transparent),url(/wave.png) center/cover}`);
    assert.equal(blend.kind, "mesh");
    assert.deepEqual(blend.colors.toSorted(), ["#80c0ff", "#ff80c0"]);
    assert.ok(blend.confidence >= 0.5);
    const flat = await lost(`body{background:#ededed} .hero{background:url(/wave.png) center/cover}`);
    assert.deepEqual([flat.kind, flat.base], ["solid", "#ededed"]);
    assert.ok(flat.confidence < 0.5);
  });
  test("a website's photo is stored for its owner, never used as the background by itself", async () => {
    const sharp = (await import("sharp")).default;
    const w = 640, h = 400, d = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set((((x / w) * 5) % 1 < 0.3 ? [40 + (y / h) * 30, 60 + (x / w) * 40, 90] : [200 + (x / w) * 30, 190 + (y / h) * 40, 170]).map(Math.round), (y * w + x) * 3);
    const photo = await sharp(d, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
    serve(photo);
    const behind = (await brand.analyzeBrand("https://photo.example/")).profile;
    assert.deepEqual([behind.sitePhotoUrl, behind.backdrop.kind, behind.backdrop.imageUrl], ["/api/files/x", "solid", undefined]);
    const film = `<html><head><link rel="stylesheet" href="/site.css"></head><body>${HERO.replace("<h1>", `<video poster="/still.png" style="position:absolute;inset:0"></video><h1>`)}</body></html>`;
    const show = (still) => serve(null, (p) => ({ "/": { body: film }, "/site.css": { body: "body{background:#ededed}", type: "text/css" }, "/still.png": still }[p]));
    show({ body: photo, type: "image/png" });
    assert.equal((await brand.analyzeBrand("https://film.example/")).profile.sitePhotoUrl, "/api/files/x");
    show({ body: await png(), type: "image/png" });
    assert.equal((await brand.analyzeBrand("https://plain-still.example/")).profile.sitePhotoUrl, undefined, "a blend of colours is no photo");
    show({ status: 404 });
    const gone = await brand.analyzeBrand("https://no-still.example/");
    assert.deepEqual([gone.profile.sitePhotoUrl, gone.partial], [undefined, []]);
  });
  test("a page that a browser fills in is read from its script; a lost script is noticed", async (t) => {
    const shell = `<html><head><script type="module" src="/app.js"></script><link rel="stylesheet" href="/site.css"></head><body><div id="root"></div></body></html>`;
    const js = `const A=()=>s.jsx("section",{className:"night",children:s.jsx("h1",{children:"Made for the dark"})});s.jsx("p",{});R.createRoot(n).render(s.jsx(A,{}));`;
    const show = (script) => serve(null, (p) => ({ "/": { body: shell }, "/site.css": { body: ".night{background:#0a0b10}", type: "text/css" }, "/app.js": script }[p]));
    show({ body: js, type: "text/javascript" });
    const { profile, partial } = await brand.analyzeBrand("https://filled.example/");
    assert.deepEqual([profile.backdrop.base, partial], ["#0a0b10", []]);
    show({ body: "nothing(that,we,know)", type: "text/javascript" });
    assert.ok((await brand.analyzeBrand("https://unknown-app.example/")).profile.backdrop.confidence < 0.5, "nobody saw the page");
    t.mock.method(console, "warn", () => {});
    show({ error: "ECONNRESET" });
    assert.deepEqual((await brand.analyzeBrand("https://unfilled.example/")).partial, ["app: ECONNRESET"]);
  });
  test("contacts found in a script are the site's own only as links a visitor can press", async () => {
    const shell = `<html><head><script type="module" src="/app.js"></script></head><body><div id="root"></div></body></html>`;
    const js = `const A=()=>s.jsxs("main",{children:[s.jsx("h1",{children:"Our firm"}),s.jsx("p",{children:"Jane, jane@customer.test, +1 555 010 9999"}),s.jsx("a",{href:"mailto:hello@firm.test",children:"Write"}),s.jsx("a",{href:"tel:+44 20 7946 0958",children:"Call"})]});s.jsx("p",{});R.createRoot(n).render(s.jsx(A,{}));`;
    serve(null, (p) => ({ "/": { body: shell }, "/app.js": { body: js, type: "text/javascript" } }[p]));
    const { site } = await brand.analyzeBrand("https://contacts.example/");
    assert.deepEqual([site.emails, site.phones], [["hello@firm.test"], ["+44 20 7946 0958"]]);
    assert.match(site.text, /Jane/, "its words are still read");
  });
  test("a picture that cannot be stored still gives its colours", async () => {
    const image = await png();
    const b = await backdropMod.settleBackdrop(read(HERO, CSS).scene, async () => image, async () => { throw new Error("disk"); });
    assert.equal(b.kind, "mesh");
    assert.ok(b.colors.length >= 2);
  });
  test("a lost script counts only when it may have held the background's movement", async () => {
    const draw = `requestAnimationFrame(t);var c=document.getElementById("scene").getContext("2d");c.lineCap="round";swirl(x,y);c.lineTo(3,4);var p=["#112233","#445566","#778899"]`;
    const page = (hero) => `<html><head><link rel="stylesheet" href="/site.css"></head><body><section class="hero">${hero}<h1>Paintings that move while you read</h1></section><script src="/app.js"></script></body></html>`;
    const canvas = `<canvas id="scene" style="position:absolute;inset:0"></canvas>`;
    const see = async (host, hero, script) => { serve(null, (p) => ({ "/": { body: page(hero) }, "/site.css": { body: "body{background:#fff}.hero{position:relative}", type: "text/css" }, "/app.js": script }[p])); return brand.analyzeBrand(host); };
    const lost = await see("https://moving-lost.example/", canvas, { error: "ECONNRESET" });
    assert.deepEqual(lost.partial, ["movement: ECONNRESET"]);
    const found = await see("https://moving.example/", canvas, { body: draw, type: "text/javascript" });
    assert.deepEqual([found.partial, found.profile.backdrop.motion?.family], [[], "strokes"]);
    const still = await see("https://still.example/", "", { error: "ECONNRESET" });
    assert.deepEqual([still.partial, still.profile.backdrop.motion], [[], undefined]);
  });
  test("one failure of the stylesheet and of the picture goes unnoticed", async () => {
    serve(await png(), (p, n) => (n === 1 && p === "/site.css" ? { error: "ECONNRESET" } : n === 1 && p === "/wave.png" ? { status: 503 } : undefined));
    const { profile, partial } = await brand.analyzeBrand("https://retry.example/");
    assert.deepEqual(partial, []);
    assert.deepEqual([profile.backdrop.kind, profile.backdrop.confidence], ["image", 0.9]);
  });
  test("a file the site itself refuses does not make the read partial", async () => {
    serve(await png(), (p) => (p === "/wave.png" ? { status: 404 } : undefined));
    const { partial, profile } = await brand.analyzeBrand("https://refused.example/");
    assert.deepEqual(partial, []);
    assert.equal(profile.backdrop.kind, "solid");
    assert.equal(web.seen.get("/wave.png"), 1);
  });
  test("a partial read is shared for 30 s, then read again; a complete one lasts and later stands in", async (t) => {
    const image = await png();
    t.mock.method(console, "warn", () => {});
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const get = () => brand.analyzeBrand("https://cache.example/");
    const down = (p) => (p === "/wave.png" ? { error: "ECONNRESET" } : undefined);

    serve(image, down);
    const [a, b] = await Promise.all([get(), get()]);
    assert.equal(a, b);
    assert.equal(web.seen.get("/"), 1, "requests of one generation share a read");
    assert.deepEqual(a.partial, ["backdrop: ECONNRESET"]);
    t.mock.timers.tick(20_000);
    assert.equal(await get(), a);

    serve(image);
    t.mock.timers.tick(11_000);
    const whole = await get();
    assert.deepEqual([whole.partial, whole.profile.backdrop.kind], [[], "image"]);
    t.mock.timers.tick(14 * 60_000);
    assert.equal(await get(), whole);
    assert.equal(web.seen.get("/"), 1);

    serve(image, down);
    t.mock.timers.tick(2 * 60_000);
    assert.equal(await get(), whole, "the last complete read is better than a partial new one");
    assert.equal(web.seen.get("/"), 1, "it did try");
  });
});

describe("slow lines", () => {
  const MB = 1024 * 1024;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const FILE = Buffer.alloc(50_000, 7);
  let server, tries;
  before(async () => {
    server = http.createServer(async (req, res) => {
      const n = ++tries;
      const send = async (from, to, pause) => { for (let i = from; i < to && !res.destroyed; i += 5000) { res.write(FILE.subarray(i, Math.min(to, i + 5000))); await sleep(pause); } };
      if (req.url === "/silent" || (req.url === "/silent-once" && n === 1)) return;
      if (req.url === "/drop-once" && n === 1) { await send(0, 10_000, 10); return res.destroy(); }
      if ((req.url === "/stall-once" && n === 1) || req.url === "/stall") return void send(0, 10_000, 10);
      await send(0, FILE.length, req.url === "/trickle" ? 50 : req.url === "/endless" ? 150 : 0);
      res.end();
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    web.port = server.address().port;
  });
  after(() => { web.port = 0; server.closeAllConnections(); server.close(); });
  /** Fetches as the backdrop does, with every limit a tenth or so. */
  const get = async (path, limits = { budgetMs: 1000, slowMs: 200, idleMs: 250 }) => {
    tries = 0;
    const t = performance.now();
    const out = await context.fetchWithRetry(
      (signal, timeoutMs, _n, onData) => context.safeFetchBytes(new URL(`https://slow.example${path}`), "*/*", MB, { signal, timeoutMs, onData }),
      limits,
    ).then((r) => r.bytes.length, (e) => e.message);
    return { out, tries, ms: performance.now() - t };
  };

  test("a download that keeps moving is left alone, however slow", async () => {
    const r = await get("/trickle");
    assert.deepEqual([r.out, r.tries], [FILE.length, 1]);
    assert.ok(r.ms > 400, "it took far longer than the wait for a second try");
  });
  test("silence, a stall half way and a dropped line each get a second try", async () => {
    for (const path of ["/silent-once", "/stall-once", "/drop-once"]) {
      const r = await get(path);
      assert.deepEqual([r.out, r.tries], [FILE.length, 2], path);
    }
  });
  test("a flow that stops is noticed sooner than an answer that has not begun", async () => {
    const r = await get("/stall-once", { budgetMs: 5000, slowMs: 3000 });
    assert.deepEqual([r.out, r.tries], [FILE.length, 2]);
    assert.ok(r.ms < 1500, `${r.ms | 0} ms`);
  });
  test("when nothing arrives any more it ends early; data without end stops at the cap", async () => {
    for (const path of ["/silent", "/stall"]) {
      const r = await get(path);
      assert.deepEqual([r.out, r.tries], ["Timed out", 2], path);
      assert.ok(r.ms < 800, `${path} ${r.ms | 0} ms`);
    }
    const r = await get("/endless");
    assert.deepEqual([r.out, r.tries], ["Timed out", 1]);
    assert.ok(r.ms >= 950 && r.ms < 1400, `${r.ms | 0} ms`);
  });
  /** A page of twelve stylesheets behind one line of `rate` bytes per 50 ms; `mute` never answers, `once` only the second time. */
  const page = async (rate, { mute, once, size = 6000 } = {}) => {
    const queue = new Set();
    let asked = 0;
    const slow = http.createServer((req, res) => {
      if (req.url === "/") return res.writeHead(200, { "content-type": "text/html" }).end(`<html><head>${Array.from({ length: 12 }, (_, i) => `<link rel=stylesheet href=/${i}.css>`).join("")}</head><body>${HERO}`);
      asked++;
      if (req.url === mute || mute === "all" || (req.url === once && !queue.once && (queue.once = true))) return;
      res.writeHead(200, { "content-type": "text/css" });
      queue.add(Object.assign(res, { left: size }));
      res.on("close", () => queue.delete(res));
    });
    const tick = setInterval(() => { for (const r of queue) { const n = Math.min(r.left, Math.ceil(rate / queue.size)); r.write(" ".repeat(n)); if (!(r.left -= n)) { queue.delete(r); r.end(); } } }, 50);
    await new Promise((r) => slow.listen(0, "127.0.0.1", r));
    const port = web.port;
    web.port = slow.address().port;
    const t = performance.now();
    try {
      const { sheets, missing, failed } = await context.fetchSitePage("https://line.example/");
      return { got: sheets.length, missing, failed, asked, ms: performance.now() - t };
    } finally { web.port = port; clearInterval(tick); slow.closeAllConnections(); slow.close(); }
  };
  test("stylesheets sharing a slow line all arrive, and nothing is asked for twice", async () => {
    const r = await page(900); // 72 KB at 18 KB/s: 4 s
    assert.deepEqual([r.got, r.missing, r.asked], [12, 0, 12]);
    assert.ok(r.ms > 3300, "longer than the limit that used to cut them off");
  });
  test("a stylesheet that gets no answer is asked for again; one that never answers costs only itself", async () => {
    assert.deepEqual((({ got, asked }) => [got, asked])(await page(1e6, { once: "/3.css" })), [12, 13]);
    const r = await page(1e6, { mute: "/3.css" });
    assert.deepEqual([r.got, r.missing, r.failed], [11, 1, ["stylesheet: Timed out"]]);
    assert.ok(r.ms < 4000, `${r.ms | 0} ms`);
    const none = await page(1e6, { mute: "all" });
    assert.ok(none.missing === 12 && none.ms < 4000, `${none.ms | 0} ms`);
  });
  /**
   * Runs `job` against a site in a thread of its own, which answers after 150 ms. This process stops for `ms`
   * right after it asked for `at`, before the request has left, and once more at once; or ("waiting") once, when the answer is on its way.
   */
  const pausedAt = async (at, ms, job, waiting = false) => {
    const site = new Worker(`
      require("node:http").createServer((req, res) => {
        if (req.url === "/mute") return;
        const sheets = Array.from({ length: 12 }, (_, i) => "<link rel=stylesheet href=/" + i + ".css>").join("");
        setTimeout(() => res.writeHead(200, { "content-type": req.url === "/" ? "text/html" : "text/css" }).end(req.url === "/" ? "<html><head>" + sheets : " ".repeat(6000)), 150);
      }).listen(0, "127.0.0.1", function () { require("node:worker_threads").parentPort.postMessage(this.address().port); });`, { eval: true });
    const port = web.port;
    [web.port] = await once(site, "message");
    const asked = [];
    const stop = () => { for (const end = Date.now() + ms; Date.now() < end;); };
    web.asked = (path) => {
      if (path === at && !asked.includes(at)) { if (waiting) setTimeout(stop, 100); else process.nextTick(() => { stop(); setTimeout(stop, 0); }); }
      asked.push(path);
    };
    try {
      return { ...(await job()), asked: asked.filter((u) => u !== "/").length };
    } finally { web.asked = undefined; web.port = port; await site.terminate(); }
  };
  test("a pause of our own is not taken for a silent website", async () => {
    for (const waiting of [false, true]) {
      const css = await pausedAt("/11.css", 2300, () => context.fetchSitePage("https://busy.example/"), waiting);
      assert.deepEqual([css.sheets.length, css.failed, css.asked], [12, [], 12]);
      const file = await pausedAt("/file", 2600, () => get("/file", { budgetMs: 9000, slowMs: 2000, idleMs: 2500 }), waiting);
      assert.deepEqual([file.out, file.asked], [6000, 1]);
    }
    // The limit for the whole download is over as well: what has arrived by then still counts.
    assert.equal((await pausedAt("/file", 3200, () => get("/file", { budgetMs: 3000, slowMs: 1500 }), true)).out, 6000);
  });
  test("a website that is silent is still given up in time after a pause of our own", async () => {
    const r = await pausedAt("/mute", 450, () => get("/mute", { budgetMs: 5000, slowMs: 300, idleMs: 400 }));
    assert.deepEqual([r.out, r.asked], ["Timed out", 2]);
    assert.ok(r.ms > 1300 && r.ms < 2500, `${r.ms | 0} ms`);
  });
  test("with the shared second tries used up, a slow answer still gets its time", async () => {
    tries = 0;
    const slow = context.fetchWithRetry(async () => { tries++; await sleep(300); return "ok"; }, { budgetMs: 1000, slowMs: 50, retries: { left: 0 } });
    assert.equal(await slow, "ok");
    assert.equal(tries, 1);
  });
});

describe("missing stylesheets", () => {
  const PLAIN = `<html><head><link rel="stylesheet" href="/site.css"></head><body>${HERO}</body></html>`;
  const serve = (sheet, page = PLAIN) => { web.seen.clear(); web.answer = (p) => ({ "/": { body: page }, "/site.css": sheet })[p]; };
  const good = { body: "body{background:#08090a;color:#f7f8f8;font-family:Acme Sans}", type: "text/css" };
  for (const [what, sheet] of Object.entries({
    dropped: { error: "ECONNRESET" }, "too slow": { ...good, delay: 20_000 }, "server error": { status: 503 }, "refused to us": { status: 403 }, "rate limited": { status: 429 },
  })) test(`${what}: partial, logged, and black on white is not passed off as the brand`, async (t) => {
    const log = t.mock.method(console, "warn", () => {});
    serve(sheet);
    const host = `https://${what.replaceAll(" ", "-")}.example/`;
    const { profile, partial } = await brand.analyzeBrand(host);
    assert.match(partial.join(), /^stylesheet: /);
    assert.match(log.mock.calls[0].arguments[0], /partial: stylesheet/);
    assert.deepEqual([profile.colors.background, profile.colors.text, profile.colors.primary, profile.scheme, profile.backdrop], [undefined, undefined, undefined, undefined, undefined]);
    // Read again soon, and then right.
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 31_000 });
    serve(good);
    const next = await brand.analyzeBrand(host);
    assert.deepEqual([next.partial, next.profile.colors.background, next.profile.fonts.heading], [[], "#08090a", "Acme Sans"]);
  });
  test("a colour the page itself states is kept, with little confidence", async (t) => {
    t.mock.method(console, "warn", () => {});
    serve({ status: 503 }, PLAIN.replace("<body>", `<body style="background:#f3ede2;color:#222">`));
    const { profile } = await brand.analyzeBrand("https://inline.example/");
    assert.equal(profile.colors.background, "#f3ede2");
    assert.ok(profile.backdrop.confidence < 0.5);
  });
  test("without its stylesheet a page still gives its theme-color, or the tone of its logo", async (t) => {
    t.mock.method(console, "warn", () => {});
    const look = async (host, page) => { serve({ status: 503 }, page); const { profile: p } = await brand.analyzeBrand(host); return [p.colors.background, p.colors.primary, p.scheme]; };
    const theme = (tags) => PLAIN.replace("<head>", `<head>${tags}`);
    assert.deepEqual(await look("https://theme.example/", theme(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000"><meta name="theme-color" media="(prefers-color-scheme: light)" content="#fafafa">`)), ["#fafafa", undefined, "light"]);
    assert.deepEqual(await look("https://night.example/", theme(`<meta name="theme-color" content="#08090a">`)), ["#08090a", undefined, "dark"]);
    assert.deepEqual(await look("https://coloured.example/", theme(`<meta name="theme-color" content="#1d70b8">`)), [undefined, "#1d70b8", undefined], "a brand colour is not the page");
    const drawn = (fill) => PLAIN.replace("<body>", `<body><header><a href="/" class="logo"><svg viewBox="0 0 200 80" aria-label="Acme, the company that makes everything (longer than an icon would be)"><path fill="${fill}" d="M10 10h90v60h-90z"/><path fill="${fill}" d="M120 10h60v60z"/></svg></a></header>`);
    assert.deepEqual(await look("https://ink.example/", drawn("#000000")), [undefined, "#111111", undefined]);
    assert.deepEqual(await look("https://pale.example/", drawn("#ffffff")), [undefined, "#f5f5f5", "dark"]);
    assert.deepEqual(await look("https://red.example/", drawn("#c02040")), [undefined, "#c02040", undefined]);
  });
  test("a lost hero picture: the page counts, not the dark placeholder and shade under it", async () => {
    const { scene } = read(HERO, `body{background:#f3ede2} .hero{background:linear-gradient(#0a1411cc,#172222cc),url(/night.jpg) center/cover,#202a26}`);
    const b = await backdropMod.settleBackdrop(scene, async () => { throw new Error("socket hang up"); }, async () => null);
    assert.equal(b.base, "#f3ede2");
    assert.ok(b.confidence < 0.5);
  });
  test("stylesheets inside comments for old browsers are not read", async () => {
    const page = `<html><head><!--[if IE]><link rel="stylesheet" href="/ie.css"><![endif]--><!--[if !IE]><!--><link rel="stylesheet" href="/site.css"><!--<![endif]--><style><!-- h1{color:#fff} --></style></head><body>${HERO}</body></html>`;
    serve(good, page);
    const { profile } = await brand.analyzeBrand("https://comments.example/");
    assert.equal(web.seen.get("/ie.css"), undefined);
    assert.equal(profile.colors.background, "#08090a");
    assert.equal(context.withoutComments("a<!-->b<!-- c -->d<script>'<!--'</script>e"), "abd<script>'<!--'</script>e");
  });
});

describe("fonts", () => {
  test("the headline's face wins over code fonts and icon sets", () => {
    const r = read(HERO, `@font-face{font-family:SourceCodePro;src:url(a)} @font-face{font-family:sohne-var;src:url(b)} body{font-family:sohne-var,sans-serif} code,pre,kbd{font-family:SourceCodePro,monospace}`);
    assert.deepEqual([r.tokens.headingFont, r.tokens.bodyFont], ["sohne-var", "sohne-var"]);
    assert.equal(r.site.fonts[0], "sohne-var");
  });
});

describe("logo", () => {
  test("an inline logo drawn through <use> is put together, and comes before the boxed schema logo", () => {
    const sprite = `<svg width="0" height="0"><symbol id="mark" viewBox="0 0 200 70"><path fill="currentColor" d="M0 0h200v70z"/></symbol></svg>`;
    const ld = `<script type="application/ld+json">{"@type":"Organization","logo":"https://site.example/logo.png"}</script>`;
    const body = sprite + HERO.replace('<a href="/">Home</a>', '<a href="/" aria-label="Site home"><svg viewBox="0 0 200 70"><use href="#mark"></use></svg></a>');
    const r = read(body, `a{color:#141414}`, { head: ld });
    const [first, second] = brand.extractLogoCandidates(r.html, r.page, r.site);
    assert.equal(first.source, "header");
    assert.match(first.svg, /viewBox="0 0 200 70".*<path/);
    assert.equal(first.ink, "#141414");
    assert.deepEqual([second.source, second.url], ["schema", "https://site.example/logo.png"]);
  });
  /** The first logo of a page whose home link holds `svg`, cleaned as the store does it. */
  const lifted = (svg, styles = "", around = "") => {
    const r = read(around + HERO.replace('<a href="/">Home</a>', `<a href="/" class="logo">${svg}</a>`), styles);
    const [first] = brand.extractLogoCandidates(r.html, r.page, r.site);
    return { ...first, clean: sanitize.sanitizeSvg(first.svg) };
  };
  const D = "M0 0h200v70z".padEnd(200, " ");
  test("gradients with generated ids survive the sanitiser", () => {
    const id = "_R_bapebstalb_-paint0";
    const l = lifted(`<svg viewBox="0 0 200 70" fill="none"><path d="${D}" fill="url(#${id})"/><defs><linearGradient id="${id}"><stop stop-color="#249361"/><stop offset="1" stop-color="#3ECF8E"/></linearGradient></defs></svg>`);
    const ref = l.clean.match(/fill="url\(#([\w-]+)\)"/)[1];
    assert.ok(l.clean.includes(`<linearGradient id="${ref}"`));
    assert.deepEqual(l.lost, []);
    assert.ok(!logoSvg.lostInCleaning(l.svg, l.clean));
  });
  test("a gradient defined in another drawing is brought along; one that is nowhere is reported", () => {
    const svg = `<svg viewBox="0 0 200 70"><path d="${D}" fill="url(#:r3:)"/></svg>`;
    const defs = `<svg width="0" height="0"><defs><linearGradient id="other"><stop stop-color="#111"/></linearGradient><linearGradient id=":r3:" href="#stops"/><linearGradient id="stops"><stop stop-color="#ff6a00"/></linearGradient></defs></svg>`;
    const l = lifted(svg, "", defs);
    assert.deepEqual(l.lost, []);
    assert.match(l.clean, /#ff6a00/);
    assert.doesNotMatch(l.clean, /#111/, "only what is used");
    assert.deepEqual(lifted(svg).lost, ["#:r3:"]);
  });
  test("colours from classes, custom properties and currentColor are written into the drawing", () => {
    const l = lifted(`<svg viewBox="0 0 200 70"><g class="mark"><path class="a" d="${D}"/></g><path class="b" d="${D}"/><path d="${D}" fill="currentColor"/><path class="gone" d="${D}"/></svg>`,
      `:root{--brand:#e4002b} .logo{color:#102030} .mark .a{fill:var(--brand)} .b{fill:none;stroke:#00aa55;stroke-width:4} .gone{display:none}`);
    const paths = l.clean.match(/<path[^>]*>/g);
    assert.match(paths[0], /fill="#e4002b"/);
    assert.match(paths[1], /fill="none".*stroke="#00aa55".*stroke-width="4"/);
    assert.match(paths[2], /fill="#102030"/);
    assert.match(paths[3], /display="none"/);
  });
  test("what the <svg> element says about painting reaches the shapes", () => {
    const l = lifted(`<svg viewBox="0 0 200 70" fill="none" stroke="#0a7" stroke-width="3" fill-rule="evenodd"><path d="${D}"/></svg>`);
    assert.match(l.clean, /^<g fill="none" stroke="#00aa77"[^>]*fill-rule="evenodd"[^>]*stroke-width="3"/);
  });
  test("a logo file keeps the colours of its own <style>", () => {
    const text = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><style>.st0{fill:#fff}.st1{fill:#c00}</style><path class="st1" d="M0 0h9v9z"/><path class="st0" d="M2 2h5v5z"/></svg>`;
    const { svg, lost } = logoSvg.liftSvg(text, { styles: new css.Styles([{ css: logoSvg.ownStyle(text) }]), ink: "#000000", base: { r: 255, g: 255, b: 255, a: 1 } });
    assert.match(svg, /fill="#cc0000".*fill="#ffffff"/);
    assert.deepEqual(lost, []);
  });
  test("a part that cannot be carried over is noticed", () => {
    assert.deepEqual(lifted(`<svg viewBox="0 0 200 70"><image href="data:image/png;base64,AAAA"/><path d="${D}" fill="#123456"/></svg>`).lost, ["<image>"]);
    assert.ok(lifted(`<svg viewBox="0 0 200 70"><use href="/sprite.svg#logo"/><path d="${D}"/></svg>`).lost.length);
    const long = lifted(`<svg viewBox="0 0 200 70"><path d="${"M0 0h200v70z".repeat(800)}" fill="#123456"/></svg>`);
    assert.ok(logoSvg.lostInCleaning(long.svg, long.clean), "the sanitiser drops very long values");
  });
  test("a partner's logo in the menu is not the site's own", () => {
    const r = read(`<header><nav><a href="/integrations/other"><img src="/logo-other.png">Works with Other</a><a href="/start"><img src="/logo.png" alt="Acme"></a></nav></header>${HERO}`);
    assert.deepEqual(brand.extractLogoCandidates(r.html, r.page, r.site).map((c) => c.url), ["https://site.example/logo.png"]);
  });
  test("a link to a part of the page is not the link home; a picture the page calls its icon may be the logo", () => {
    const r = read(`<header><a href="#features"><img src="/f.png"></a><a href="/#top"><img src="/mark.png"></a></header>${HERO}`, "", { head: `<link rel="icon" href="/mark.png"><link rel="icon" href="/fav.png">` });
    const urls = brand.extractLogoCandidates(r.html, r.page, r.site).map((c) => [c.source, c.url]);
    assert.deepEqual(urls[0], ["header", "https://site.example/mark.png"]);
    const body = read(`<div><img src="/mark.png"></div>${HERO}`, "", { head: `<link rel="icon" href="/mark.png">` });
    assert.deepEqual(brand.extractLogoCandidates(body.html, body.page, body.site).map((c) => [c.source, c.url]), [["icon", "https://site.example/mark.png"]]);
  });
  test("tone and own box", () => {
    const paint = (box, ink) => { const data = new Uint8Array(40 * 40 * 4); for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) data.set(x > 10 && x < 30 && y > 10 && y < 30 ? ink : box, (y * 40 + x) * 4); return pixels.logoLook({ data, w: 40, h: 40 }); };
    const clear = [0, 0, 0, 0];
    assert.deepEqual(paint(clear, [255, 255, 255, 255]), { tone: "light", opaque: false, colors: [] });
    assert.deepEqual(paint([255, 255, 255, 255], [10, 10, 10, 255]), { tone: "dark", opaque: true, colors: [] });
    assert.deepEqual(paint(clear, [242, 101, 34, 255]), { tone: "color", opaque: false, colors: ["#f26522"] });
  });
});

describe("social links", () => {
  test("profiles, channels and organisations are kept", () => {
    const same = ["https://www.linkedin.com/company/acme", "https://in.linkedin.com/school/acme", "https://x.com/acme", "https://www.instagram.com/acme.studio", "https://github.com/acme", "https://dribbble.com/acme", "https://www.behance.net/acme",
      "https://www.youtube.com/@acme", "https://www.youtube.com/user/acmechannel", "https://www.youtube.com/channel/UCabc123", "https://www.tiktok.com/@acme", "https://www.facebook.com/acme.india", "https://www.facebook.com/profile.php?id=100064000000"];
    for (const u of same) assert.equal(socials.profileLink(u)?.url, u);
    const tidied = { "https://www.youtube.com/@acme/shorts": "https://www.youtube.com/@acme", "https://github.com/orgs/acme/repositories": null, "https://github.com/orgs/acme": "https://github.com/acme", "https://www.linkedin.com/company/acme/posts/?x=1": "https://www.linkedin.com/company/acme", "https://twitter.com/acme?lang=en#top": "https://twitter.com/acme" };
    for (const [u, want] of Object.entries(tidied)) assert.equal(socials.profileLink(u)?.url ?? null, want, u);
  });
  test("single posts, videos, files and share buttons are not", () => {
    for (const u of ["https://youtu.be/KS5dcvZXuUg", "https://youtu.be/@acme", "https://www.youtube.com/watch?v=KS5dcvZXuUg", "https://www.youtube.com/shorts/abc123", "https://www.youtube.com/live/abc123", "https://www.youtube.com/playlist?list=PL1", "https://www.youtube.com/embed/abc",
      "https://x.com/acme/status/123", "https://twitter.com/intent/tweet?text=a", "https://twitter.com/share", "https://x.com/i/spaces/1", "https://www.instagram.com/p/abc", "https://www.instagram.com/reel/abc", "https://www.instagram.com/acme/reel/abc",
      "https://www.linkedin.com/posts/acme_x", "https://www.linkedin.com/feed/update/urn:li:activity:1", "https://www.linkedin.com/shareArticle?url=a", "https://www.linkedin.com/pulse/x", "https://www.linkedin.com/company",
      "https://www.tiktok.com/@acme/video/1", "https://vm.tiktok.com/ZM1", "https://www.facebook.com/sharer/sharer.php?u=a", "https://www.facebook.com/sharer.php?u=a", "https://www.facebook.com/acme/posts/1", "https://www.facebook.com/watch/?v=1", "https://www.facebook.com/profile.php",
      "https://github.com/acme/app", "https://github.com/acme/app/blob/main/README.md", "https://github.com/features", "https://gist.github.com/acme", "https://dribbble.com/shots/1-x", "https://www.behance.net/gallery/1/x", "https://site.example/acme", "", "not a url", `https://x.com/${"a".repeat(100_000)}`]) {
      assert.equal(socials.profileLink(u), null, u.slice(0, 80));
    }
  });
  test("a video earlier on the page does not hide the channel in its footer", () => {
    const r = read(`${HERO}<a href="https://youtu.be/KS5dcvZXuUg?si=x">Why</a><footer><a href="https://www.youtube.com/user/acmechannel">YouTube</a><a href="https://www.linkedin.com/in/someone/">Me</a><a href="https://www.linkedin.com/company/acme/">Us</a></footer>`);
    assert.deepEqual(r.site.socials.map((s) => s.url), ["https://www.youtube.com/user/acmechannel", "https://www.linkedin.com/company/acme"]);
  });
  test("a repository leads to its organisation only when it is the site's own", () => {
    const of = (...links) => socials.findProfiles(links, ["Site CSS", "site"]).map((s) => s.url);
    assert.deepEqual(of("https://github.com/sitelabs/site-css/issues"), ["https://github.com/sitelabs"]);
    assert.deepEqual(of("https://github.com/facebook/react"), []);
    assert.deepEqual(of("https://www.instagram.com/product", "https://www.instagram.com/site/"), ["https://www.instagram.com/site"]);
    assert.deepEqual(socials.findProfiles(["https://github.com/platform", "https://github.com/github/docs", "https://x.com/github"], ["GitHub"], "github.com").map((s) => s.url), ["https://x.com/github", "https://github.com/github"], "a network's own website");
    assert.deepEqual(of("https://github.com/sitelabs/site-css", "https://github.com/site-official"), ["https://github.com/site-official"]);
  });
});

describe("safety", () => {
  test("only DNS, connection and certificate failures lead to the www variant", () => {
    const err = (code) => Object.assign(new Error("x"), { code });
    for (const c of ["CERT_HAS_EXPIRED", "ERR_TLS_CERT_ALTNAME_INVALID", "ENOTFOUND", "ECONNREFUSED"]) assert.ok(context.isConnectionError(err(c)), c);
    assert.ok(!context.isConnectionError(new Error("Refusing to fetch a private address")));
    assert.ok(!context.isConnectionError(new Error("Website could not be read")));
  });
  test("private addresses are still refused", async () => {
    for (const u of ["http://127.0.0.1/", "http://10.0.0.8/", "http://[::1]/", "http://169.254.169.254/latest", "http://localhost.localdomain.internal/"]) await assert.rejects(context.fetchSitePage(u), /private|local|invalid/i, u);
  });
  test("IPv6 addresses that carry a private IPv4 one are private", () => {
    for (const ip of ["64:ff9b:1::7f00:1", "64:ff9b:1:a::1", "::ffff:0:7f00:1", "::ffff:0:10.0.0.1", "2001::1", "2001:0:4136:e378::1"]) assert.equal(context.isPrivateIp(ip), true, ip);
    for (const ip of ["2606:4700::1111", "2001:4860:4860::8888", "64:ff9b::808:808"]) assert.equal(context.isPrivateIp(ip), false, ip);
  });
  test("hostile input finishes quickly", () => {
    const n = 150_000;
    const pages = ["<style>".repeat(n), "<!--".repeat(n), "<".repeat(n * 5), "<svg".repeat(n), "<div>".repeat(n), "a".repeat(900_000), "<title>".repeat(n), `<a href="`.repeat(n)];
    const sheets = ["{".repeat(n * 3), "a{b:c}".repeat(n), "(".repeat(n * 3), "/*".repeat(n * 3), ":is(".repeat(n), `:root{${Array.from({ length: 40 }, (_, i) => `--v${i}:${`var(--v${i + 1})`.repeat(30)}`).join(";")}} body{background:var(--v0)}`, "* * * * * * * * *{color:red}".repeat(5000)];
    const slow = [];
    const time = (name, fn) => { const ms = cpuTime(fn); if (ms > 2000) slow.push(`${name} ${ms | 0}ms`); };
    const flat = { styles: new css.Styles([]), ink: "#000000", base: { r: 255, g: 255, b: 255, a: 1 } };
    const drawings = ["<g>".repeat(n), "<svg><g>".repeat(n), "<style>".repeat(n), "<use href='#a'/>".repeat(n), "</g>".repeat(n), Array.from({ length: 5000 }, (_, i) => `<use href="#x${i}"/>`).join(""), ""];
    drawings.forEach((d, i) => time(`drawing ${i}`, () => logoSvg.liftSvg(`<svg>${d}`, flat)));
    pages.push("<svg><svg></svg>".repeat(n / 3), `<svg><use href="#a"/></svg>`.repeat(n / 5));
    pages.forEach((p) => time("comments", () => context.withoutComments(p)));
    pages.forEach((p, i) => time(`page ${i}`, () => read(p)));
    sheets.forEach((s, i) => time(`sheet ${i}`, () => read("<div>".repeat(150) + HERO, s)));
    assert.deepEqual(slow, []);
  });
  test("a page that is too much work is cut short, whatever the work is", () => {
    const rows = (n, tag = "<p class=a>") => tag.repeat(n) + HERO;
    const heavy = {
      "siblings of every element": [rows(8800), "p:first-of-type{color:red}".repeat(40_000)],
      "a long class on many elements": [rows(50, `<p class="${"a ".repeat(9900)}">`), "p[class~=z]{color:red}".repeat(60_000)],
      "many declarations": [rows(1800), `${Array(400).fill("p").join(",")}{${"a:b;".repeat(4000)}}`.repeat(100)],
      "deep selectors": [rows(200) + "<i class=a></i>".repeat(8000), ".b .a .a .a .a .a .a .a{color:red}".repeat(60_000)],
    };
    for (const [what, [body, sheet]] of Object.entries(heavy)) {
      let r;
      const ms = cpuTime(() => { r = read(body, sheet); });
      assert.ok(ms < 2000, `${what}: ${ms | 0} ms`);
      assert.ok(r.page.styles.budget.spent, `${what}: not noticed`);
    }
    assert.ok(!read(HERO, BOOTSTRAP).page.styles.budget.spent, "a normal page is read to the end");
  });
  test("the clock stops work that is not counted, and waiting is free", async () => {
    const b = new budget.Budget(Infinity, 30);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(b.run(() => b.spend()), true);
    assert.ok(cpuTime(() => b.run(() => { while (b.spend(100)); })) < 1000);
    assert.ok(b.spent);
  });
  test("such a page still gives a result, marked as partial and logged", async (t) => {
    const log = t.mock.method(console, "warn", () => {});
    const page = `<html><body><header><a href="/">Home</a></header><h1>Big headline here</h1>${"<p>text</p>".repeat(8000)}</body></html>`;
    web.seen.clear();
    web.answer = (p) => (p === "/" ? { body: page.replace("<body>", `<head><title>Acme</title><link rel=stylesheet href=/site.css></head><body>`) } : p === "/site.css" ? { body: "body{background:#08090a}" + "p:first-of-type{color:red}".repeat(40_000), type: "text/css" } : null);
    const { profile, partial } = await brand.analyzeBrand("https://heavy.example/");
    assert.ok(partial.some((p) => /too much work/.test(p)), String(partial));
    assert.match(log.mock.calls.map((c) => c.arguments[0]).join(), /heavy\.example was partial/);
    assert.equal(profile.name, "Acme");
  });
  test("nested & is refused before it is built", () => {
    const bomb = `a{${`${Array(60).fill("&".repeat(300)).join(",")}{`.repeat(3)}color:red`;
    let s;
    assert.ok(cpuTime(() => { s = new css.Styles([{ css: bomb }]); }) < 500);
    assert.equal(s.rules.length, 0);
    const nested = read(`<div class="card dark"><h1>Big headline here</h1></div>`, ".card{&.dark{h1{color:#123456}}}");
    assert.equal(nested.page.styles.get(nested.scene.headline, "color"), "#123456");
  });
  test("stylesheets of one page share one allowance, imports included", async (t) => {
    t.mock.method(console, "warn", () => {});
    const links = Array.from({ length: 60 }, (_, i) => `<link rel=stylesheet href=/s${i}.css>`).join("");
    const many = (p) => (/^\/s/.test(p) ? Array.from({ length: 12 }, (_, i) => `@import "/i${p.slice(2, -4)}_${i}.css";`).join("") : " ".repeat(200_000));
    web.seen.clear();
    web.answer = (p) => (p === "/" ? { body: `<html><head>${links}</head><body>${HERO}` } : { body: many(p), type: "text/css" });
    const { sheets, failed } = await context.fetchSitePage("https://imports.example/");
    const requests = [...web.seen.values()].reduce((a, b) => a + b, 0);
    assert.ok(requests <= 100, `${requests} requests`);
    assert.ok(failed.some((f) => /more than are read/.test(f)), String(failed));
    // Large ones side by side: what is kept stays within the cap.
    web.seen.clear();
    web.answer = (p) => (p === "/" ? { body: `<html><head>${links}</head><body>${HERO}` } : { body: " ".repeat(1_000_000), type: "text/css" });
    const big = await context.fetchSitePage("https://big.example/");
    assert.ok(sheets.length && big.sheets.reduce((n, s) => n + s.css.length, 0) <= 3_100_000);
  });
  test("files of a site belong to nobody's account", async () => {
    web.seen.clear();
    store.owners.length = 0;
    const png = await (await import("sharp")).default({ create: { width: 200, height: 80, channels: 3, background: "#c02040" } }).composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><rect x="20" y="20" width="100" height="40" fill="#fff"/></svg>') }]).png().toBuffer();
    web.answer = (p) => ({ "/": { body: `<html><body><header><a href="/"><img class="logo" src="/logo.png"></a></header><h1>Big headline here</h1></body></html>` }, "/logo.png": { body: png, type: "image/png" } })[p];
    await brand.analyzeBrand("https://owner.example/", "user-1");
    assert.deepEqual([...new Set(store.owners)], ["system"]);
  });
  test("patterns stay linear on long input and still catch what they are for", () => {
    const n = 100_000;
    const jobs = {
      "variable name": () => context.extractScheme("", ` --${"bg".repeat(n)}`),
      "open rgb(": () => context.extractScheme("", " background:rgb(".repeat(n)),
      "open tags": () => sanitize.looksMalicious("<".repeat(n)),
      "open doctypes": () => sanitize.looksMalicious("<!doctype".repeat(n)),
      "tags as values": () => sanitize.sanitizeSvg("<g a=".repeat(40_000)),
      "spaces after href": () => sanitize.looksMalicious(`href=${" ".repeat(n)}`),
      "font shorthand": () => read(`<div style="font:${"1px ".repeat(4000)}">${HERO}</div>`),
    };
    for (const [what, job] of Object.entries(jobs)) { const ms = cpuTime(job); assert.ok(ms < 1000, `${what}: ${ms | 0} ms`); }
    for (const bad of ["<g onload=alert(1)>", "<g\n a='1'\n onclick = 'x'>", "<!DOCTYPE svg [<!ENTITY a 'b'>]>", "<!doctype svg [ ]>", "<image href='http://x.example/a.png'>", "<a href= javascript:x>", "<a href=x>", "<scr\0ipt>".replace("\0", "")]) assert.ok(sanitize.looksMalicious(bad), bad);
    for (const good of ["<!DOCTYPE svg PUBLIC 'x'><svg><path d='M0 0'/></svg>", '<use href="#a"/>', "<text>turn on = off [1]</text>"]) assert.ok(!sanitize.looksMalicious(good), good);
    assert.equal(context.extractScheme("", "a{--page-bg:#000;background:#111}"), "dark");
  });
  test("tags named like parts of an object are just tags", () => {
    for (const tag of ["constructor", "__proto__", "hasOwnProperty", "toString"]) assert.equal(read(`<${tag} ${tag}="x">x</${tag}>${HERO}`).scene.headline?.tag, "h1", tag);
    const svg = sanitize.sanitizeSvg(`<g constructor="x" toString="y"><path d="M0 0h9" fill="&constructor;"/></g>`);
    assert.ok(/<path/.test(svg) && !/constructor="|native code/.test(svg), svg);
  });
  test("however a reference is written, it is counted or removed", () => {
    const links = ["href", "xlink:href", "XLink:HREF", "HREF"].flatMap((n) => [`${n}="#ID"`, `${n}='#ID'`, `${n}=#ID`, `${n} = " #ID "`, `${n}="&#35;ID"`, `${n}="&#x23;ID"`, `${n}="\n#ID"`]);
    const forms = ["url(#ID)", `url(${" ".repeat(12)}#ID)`, "url(#ID )", "url(\n\t#ID\n)", "URL(#ID)", "url('#ID')", "url( '#ID' )", "url(&quot;#ID&quot;)", "url(&#35;ID)", "url(#ID) none", "none url(#ID)", "url(#ID", "url( #ID", "url('#ID", "url('#ID'", "url(/**/#ID)", "url(\\23 ID)", "url(%23ID)", "image(#ID)", "src('#ID')", "element(#ID)"];
    const values = ["mask", "clip-path", "fill", "stroke", "filter", "marker-end", "marker"].flatMap((n) => forms.flatMap((f) => [`${n}="${f}"`, `style="${n}:${f}"`, `style="opacity:1;${n.toUpperCase()} : ${f} ;"`]));
    const missed = [];
    for (const tag of ["g", "mask", "clipPath", "pattern", "symbol"]) for (const how of [...links, ...values]) {
      const el = /href/i.test(how) ? "use" : "rect";
      const levels = Array.from({ length: 7 }, (_, i) => `<${tag} id="a${i + 1}">${`<${el} width="9" height="9" ${how.replaceAll("ID", `a${i}`)}/>`.repeat(10)}</${tag}>`).join("");
      const out = sanitize.sanitizeSvg(`<defs><${tag} id="a0"><path d="M0 0h9"/></${tag}>${levels}</defs><${el} ${how.replaceAll("ID", "a7")}/>`);
      if (/#|url|a[0-6](?!")/i.test(out)) missed.push(`${tag} ${how}`);
    }
    assert.deepEqual(missed, []);
    assert.match(sanitize.sanitizeSvg(`<defs><mask id="m"><path d="M0 0h9"/></mask></defs><path d="M0 0h9" style="mask:url( '#m' )"/><path d="M0 0h9" mask="url(${" ".repeat(12)}#m)"/>`), /style="mask:url\(#m\)".*mask="url\(#m\)"/, "a few are kept");
    assert.doesNotMatch(sanitize.sanitizeSvg(`<use href="#elsewhere"/><path d="M0 0h9" fill="url(#elsewhere)"/>`), /elsewhere/, "names of another drawing on the page");
    assert.equal(sanitize.sanitizeSvg(`<path d="M0 0h9" mask="url(https://x.example/a.svg#m"/>`), `<path d="M0 0h9"/>`, "an address that is never closed");
  });
  test("a drawing is weighed by what it really draws, not by its number of elements", () => {
    const copies = (el, n) => `<defs><g id="t">${el}</g></defs>${'<use href="#t"/>'.repeat(n)}`;
    const line = (dash, more = "") => `<path d="M0 9h99" fill="none" stroke="#a33" stroke-dasharray="${dash}" ${more}/>`;
    const heavy = {
      "a long text, often": copies(`<text font-size="3" y="9">${"abc ".repeat(5000)}</text>`, 400),
      "a long path, often": copies(`<path d="M0 0${"L9 9L1 5".repeat(450)}"/>`, 400),
      "tiny dashes": line("0 .00001", 'stroke-linecap="round"'), "tiny dashes in a style": `<rect width="60" height="40" style="stroke:#a33;stroke-dasharray:.00001"/>`,
      "tiny dashes from the group": `<g stroke="#a33" stroke-dasharray=".00001"><circle r="20"/></g>`, "dashes along a stated length": line("1", 'pathLength="1e7"'),
      "layers in layers": copies(`${'<g opacity=".9">'.repeat(100)}<rect width="9" height="9"/>${"</g>".repeat(100)}`, 50),
      "many gradients": `<defs><linearGradient id="g"><stop stop-color="#a33"/></linearGradient><g id="t">${'<rect width="100%" height="100%" fill="url(#g)"/>'.repeat(20)}</g></defs>${'<use href="#t"/>'.repeat(400)}`,
      "dashes through <use>": `<defs><g id="t"><circle r="40"/></g></defs><use href="#t" stroke="#a33" stroke-dasharray=".00001"/>`,
      "a mask in a dashed group": `<g stroke="#a33" stroke-dasharray=".002"><mask id="m"><circle r="40"/></mask></g>${'<rect width="9" height="9" mask="url(#m)"/>'.repeat(500)}`,
      "dashes that an invalid value does not replace": `<g stroke="#a33" stroke-dasharray=".00001"><circle r="40" stroke-dasharray="4 -1"/></g>`,
      "a shape enlarged a million times": `<g transform="scale(1000)"><g transform="matrix(1000 0 0 1000 0 0)"><circle r="9" stroke="#a33" stroke-dasharray="1"/></g></g>`,
      "a tiny box shown large": `<symbol id="s" viewBox="0 0 .0001 .0001"><circle r="9"/></symbol><use href="#s"/>`,
      "a pattern for a whole group": `<defs><pattern id="p" width="9" height="9">${'<circle r="4"/>'.repeat(100)}</pattern></defs><g fill="url(#p)">${'<rect width="9" height="9"/>'.repeat(300)}</g>`,
      "dashes that keep their size when enlarged": `<g transform="scale(1000)"><g transform="matrix(1000 0 0 1000 0 0)"><circle r="9" stroke="#a33" stroke-dasharray="1" vector-effect="non-scaling-stroke"/></g></g>`,
    };
    const fine = [
      `${Array.from({ length: 8 }, (_, i) => `<path d="M0 ${i}C200 ${i} 400 300 889 ${i * 9}" fill="none" stroke="#a33"/>`).join("")}${line("4 4")}`, `<rect width="849" height="468" fill="none" stroke="#a33" vector-effect="non-scaling-stroke"/>`,
      `<text font-size="3" y="9">${"abc ".repeat(2000)}</text>`, copies(`<path d="M0 0${"L9 9L1 5".repeat(450)}"/>`, 5), line("4 2"), line("none"),
      `<path pathLength="1" d="M0 9h99" stroke-dasharray="0.0001 1"/>`, `<g opacity=".5"><rect width="9" height="9"/></g>`,
    ];
    // A wave of 40 curves, and a line of ten T curves that swings back and forth.
    fine.push(`<path d="M0 300${Array.from({ length: 40 }, (_, i) => `C${i * 26} 200 ${i * 26 + 13} 400 ${i * 26 + 26} 300`).join("")}" fill="none" stroke="#a33" stroke-dasharray="2 6"/>`);
    fine.push(`<path d="M0 300Q50 200 100 300${Array.from({ length: 9 }, (_, i) => `T${i * 100 + 200} 300`).join("")}" fill="none" stroke="#a33" stroke-dasharray="4 4"/>`);
    // Written the way it was counted: what a browser would ignore is gone, so both see the dashes of the group.
    const around = (circle) => `<g stroke-dasharray=".00001"><circle r="40" ${circle}/></g>`;
    const finest = 0.0508, circle = `<g stroke-dasharray="${finest}"><circle r="40"/></g>`;
    const rewritten = [
      ...['stroke-dasharray=""', 'stroke-dasharray="4 -1"', 'stroke-dasharray="1e9foo"', 'stroke-dasharray="900 9e"', 'stroke-dasharray="none!important"', 'stroke-dasharray="none" style="stroke-dasharray:unset"', 'vector-effect="non-scaling-stroke"'].map((odd) => [around(odd), circle]),
      [around('stroke-dasharray="9" style="stroke-dasharray:none"'), `<g stroke-dasharray="${finest}"><circle r="40" stroke-dasharray="none"/></g>`],
      ['<path d="M0 0h9" stroke-dasharray="calc(12.56) 25.12px"/>', '<path d="M0 0h9" stroke-dasharray="12.56 25.12"/>'],
      ['<path d="M0 0h9" stroke-dasharray="calc(1px / 1e7)"/>', '<path d="M0 0h9"/>'],
      ['<text font-size="50" stroke-dasharray=".001">abc</text>', '<text font-size="50" stroke-dasharray="none">abc</text>'],
      // Not a size, and a space that is none for a browser.
      ['<symbol id="s" viewBox="0 0 Infinity Infinity"><path d="M0 0h9"/></symbol>', '<symbol id="s"><path d="M0 0h9"/></symbol>'], ['<symbol id="s" viewBox="0 0 1e400 1e400"><path d="M0 0h9"/></symbol>', '<symbol id="s"><path d="M0 0h9"/></symbol>'],
      ['<g transform="scale(0.001\u00a0)"><path d="M0 0h9"/></g>', '<g><path d="M0 0h9"/></g>'],
      ['<rect width="100%" height="50%" x="1e9foo"/>', '<rect width="889" height="254"/>'], ['<g transform="scale(9foo)"><path d="M0 0h9l5"/></g>', '<g><path d="M0 0h9"/></g>'],
    ];
    for (const [what, art] of Object.entries(heavy)) for (const limits of [{}, { maxLength: 3_000_000, maxElements: 20000 }]) assert.equal(sanitize.sanitizeSvg(art, limits), "", what);
    for (const art of fine) assert.equal(sanitize.sanitizeSvg(art, { box: { w: 889, h: 508 } }), art.replace(/\s+\/>/g, "/>"));
    for (const [art, kept] of rewritten) assert.equal(sanitize.sanitizeSvg(art, { box: { w: 889, h: 508 } }), kept);
  });
  test("<use> that multiplies is refused, a drawing that repeats a part is not", () => {
    const levels = (deep, wide) => `<defs><g id="a0"><rect width="9" height="9"/></g>${Array.from({ length: deep }, (_, i) => `<g id="a${i + 1}">${`<use href="#a${i}"/>`.repeat(wide)}</g>`).join("")}</defs><use href="#a${deep}"/>`;
    assert.equal(sanitize.sanitizeSvg(levels(8, 10)), "");
    assert.match(sanitize.sanitizeSvg(levels(1, 20)), /<use/);
    assert.equal(sanitize.sanitizeSvg(`<g id="x"><use href="#x"/><path d="M0 0h9"/></g>`), "", "a drawing inside itself");
    const filled = `<defs><linearGradient id="g">${'<stop offset="0" stop-color="#fff"/>'.repeat(6)}</linearGradient></defs>${'<path d="M0 0h9" fill="url(#g)"/>'.repeat(6000)}`;
    assert.match(sanitize.sanitizeSvg(filled, { maxLength: 3_000_000, maxElements: 20_000 }), /<path/, "many shapes with one gradient");
  });
});

describe("colour syntax", () => {
  test("oklch, color-mix, calc and modern rgb", () => {
    const hex = (s) => { const c = colors.parseCssColor(s); return c && colors.hexOf(c); };
    assert.equal(hex("oklch(0.6279 0.2577 29.23)"), "#ff0000");
    assert.equal(hex("rgb(255 0 128 / 50%)"), "#ff0080");
    assert.equal(hex("hsl(calc(100 + 20) 100% 50%)"), "#00ff00");
    assert.equal(hex("color-mix(in srgb, #ffffff 100%, black)"), "#ffffff");
    assert.equal(hex("inherit"), null);
    assert.ok(css.mediaMatches("(min-width: 768px)") && !css.mediaMatches("(max-width: 600px)") && !css.mediaMatches("print"));
  });
});

test("a website that can't be read: a plain sentence for the person, the cause in the log", async () => {
  const lines = [], warn = console.warn;
  console.warn = (line) => lines.push(line);
  try {
    for (const [answer, told, logged] of [
      [{ error: "ENOTFOUND" }, /couldn\u2019t find that website\. Please check the address/, /ENOTFOUND/],
      [{ error: "ECONNREFUSED" }, /couldn\u2019t read that website this time/, /ECONNREFUSED/],
      [{ status: 503 }, /couldn\u2019t read that website this time/, /could not be read/],
      [{ status: 404 }, /couldn\u2019t find that page/, /404/],
      [{ status: 403 }, /doesn\u2019t let us read it/, /403/],
      [{ body: "%PDF", type: "application/pdf" }, /couldn\u2019t read that website this time/, /application\/pdf/],
    ]) {
      web.seen.clear();
      web.answer = () => answer;
      const url = `https://unreadable-${lines.length}.example/private?token=1`;
      const e = await brand.analyzeBrand(url).then(() => assert.fail("was read"), (x) => x);
      const said = context.websiteProblem(url, e);
      assert.match(said, told);
      assert.doesNotMatch(said, /[A-Z]{4}|\d|[()/]/);
      assert.match(lines.at(-1), logged);
      assert.doesNotMatch(lines.at(-1), /token/);
    }
    for (const odd of ["", "   ", "not a site", "ftp://x.example", "x".repeat(5000), "\u0000"]) assert.match(context.websiteProblem(odd, null), /check the address/);
  } finally {
    console.warn = warn;
  }
});
