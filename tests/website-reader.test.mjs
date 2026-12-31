// What is read of a website's background: where it stands in the page, what its pictures are, pages that
// a browser fills in. All pages here are small ones written for the test; nothing is fetched.
// Run with `node --import ./tests/ts-loader.mjs --test tests/website-reader.test.mjs`.
// Contents (line):
//     53  where the background stands
//    119  words and pictures around the headline
//    138  what a picture is
//    185  pictures sent to do harm
//    239  which file of a picture
//    262  pages that a browser fills in
//    405  a pattern over a gradient
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { gzipSync } from "node:zlib";

const { contactsIn, extractContext } = await import("@/lib/generator/context");
const { extractLogoCandidates, readPage } = await import("@/lib/generator/brand");
const { settleBackdrop } = await import("@/lib/generator/backdrop");
const { readPixels } = await import("@/lib/generator/pixels");
const { asPhoto, asRaster, fullRendition, isPhoto, sourceOf, UnusablePicture } = await import("@/lib/generator/pictures");
const { withRaster } = await import("@/lib/generator/raster");
const { fillAppShell, isAppShell } = await import("@/lib/generator/app-shell");
const { Budget } = await import("@/lib/generator/budget");
const { readApart } = await import("@/lib/generator/app-worker");
const { themeSurfaces, siteTheme } = await import("@/lib/generator/theme");
const { buildContentPolicy, normalizeSpec } = await import("@/lib/generator/normalize");
const { CardSpecSchema } = await import("@/lib/generator/schema");
const { designCards } = await import("@/lib/generator/index");
const { showsSiteLook, withEffect, withSiteLook } = await import("@/lib/restyle");
const { DEFAULT_SPEC } = await import("@/lib/defaults");
const { CardRenderer } = await import("@/components/card/CardRenderer");

const HERO = `<header><a href="/">Home</a></header><main><section class="hero"><h1>Big headline here</h1><p>Some words that explain the thing.</p></section></main>`;
const PAGE = new URL("https://site.example/");
function read(body, css = "", { html = "", bodyAttrs = "", head = "" } = {}) {
  const text = `<!doctype html><html ${html}><head>${head}</head><body ${bodyAttrs}>${body}</body></html>`;
  return readPage(text, [{ css }], extractContext(text, PAGE, css)).scene;
}

/** Milliseconds of this process's own work, whatever else the machine is doing. */
const cpu = async (fn) => { const t = process.cpuUsage(); await fn(); const u = process.cpuUsage(t); return (u.user + u.system) / 1000; };

/** A picture from a function that gives [r, g, b] for each point. */
const draw = (w, h, fn) => { const d = Buffer.alloc(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(fn(x, y).map(Math.round), (y * w + x) * 3); return sharp(d, { raw: { width: w, height: h, channels: 3 } }); };
const soft = (w = 640, h = 400) => draw(w, h, (x, y) => [255 - (x / w) * 120, 120 + (y / h) * 60, 140 + (x / w) * 60]);
/** Soft everywhere but for upright things with an edge, as in a studio photo; no two neighbours quite alike. */
const studio = (w = 640, h = 400, dim = 1) => draw(w, h, (x, y) => (((x / w) * 5) % 1 < 0.3 ? [40 + (y / h) * 30, 60 + (x / w) * 40, 90] : [200 + (x / w) * 30, 190 + (y / h) * 40, 170]).map((v) => v * dim));

describe("where the background stands", () => {
  test("names on <body> for the state of the page are no logo and no cookie bar", () => {
    const s = read(HERO, `.hero{background:#123456}`, { bodyAttrs: `class="home wp-custom-logo cookies-not-set"` });
    assert.equal(s.headline?.tag, "h1");
    assert.equal(s.backdrop.base, "#123456");
  });
  test("a heading in the closed search box is not the headline, unless there is no other", () => {
    const search = `<div class="predictive-search"><h2>Popular products</h2></div>`;
    const css = `.hero{background:#123456}`;
    assert.equal(read(search + HERO.replaceAll("h1", "h2"), css).backdrop.base, "#123456");
    assert.equal(read(`<section class="hero"><div class="search-hero"><h2>Find a home</h2></div></section>`, css).backdrop.base, "#123456");
  });
  test("an element without a box of its own paints nothing", () => {
    const css = `body{background:#171717} .root{display:contents;background:#fff}`;
    assert.equal(read(`<div class="root">${HERO}</div>`, css).backdrop.base, "#171717");
  });
  test("a layer that a script fades in is seen; a glow that waits for the mouse is not", () => {
    const layer = (inner, inline) => read(HERO.replace("<h1>", `<div class="bg" style="${inline}">${inner}</div><h1>`), `body{background:#fff} .bg{position:absolute;inset:0} .red{position:absolute;inset:0;background:radial-gradient(#ff0000,transparent)}`).backdrop.kind;
    assert.equal(layer(`<i class="red"></i>`, "opacity:0.001;transform:none"), "mesh");
    assert.equal(layer("", "opacity:0;background:radial-gradient(#ff0000,transparent)"), "solid");
  });
  test("colour and place out of two custom properties written without a space", () => {
    const css = `.hero{--from:#ff0080;--at:0%;--to:#7928ca;--end:100%;--stops:var(--from)var(--at),var(--to)var(--end);background-image:linear-gradient(90deg,var(--stops))}`;
    assert.deepEqual(read(HERO, css).backdrop.colors, ["#ff0080", "#7928ca"]);
  });
  test("a dark theme set by older next-themes, Nuxt or a hand-written script", () => {
    const css = `body{background:#fafafa} .dark body,[data-theme=dark] body{background:#0a0a0a}`;
    const scripts = {
      "next-themes": (d) => `!function(){try{var d=document.documentElement,c=d.classList;c.remove('light','dark');var e=localStorage.getItem('theme');if('system'===e||(!e&&false)){var t='(prefers-color-scheme: dark)'}else if(e){c.add(e|| '')}else{c.add('${d}')}}catch(e){}}()`,
      nuxt: (d) => `const s=getStorageValue("localStorage","nuxt-color-mode")||"${d}";`,
      "hand-written": (d) => `(function(){let theme = '${d}'; const root = document.documentElement; root.setAttribute('data-theme', theme)})()`,
    };
    for (const [name, script] of Object.entries(scripts)) {
      assert.equal(read(HERO, css, { head: `<script>${script("dark")}</script>` }).backdrop.base, "#0a0a0a", name);
      assert.equal(read(HERO, css, { head: `<script>${script("light")}</script>` }).backdrop.base, "#fafafa", name);
    }
  });
  test("words lifted onto a picture that stands in the flow: the picture is the background", () => {
    const body = (words) => `<main><section class="banner"><div class="media"><img src="/hero.jpg" width="1600"></div><div class="${words}"><h1>Big headline here</h1></div></section></main>`;
    const css = `.over{position:absolute;inset:0} .banner{position:relative} .media img{width:100%;height:100%;object-fit:cover}`;
    assert.deepEqual(read(body("over"), css).images.map((i) => [i.url, i.covers]), [["https://site.example/hero.jpg", true]]);
    assert.deepEqual(read(body("beside"), css).images, [], "a picture next to the words is not behind them");
    const cells = (row) => `.banner{display:grid} .media{grid-row-start:1;grid-column-start:1} .beside{grid-row-start:${row};grid-column-start:1} .media img{width:100%;height:100%}`;
    assert.equal(read(body("beside"), cells(1)).images.length, 1, "two things in one cell of a grid lie on each other");
    assert.equal(read(body("beside"), cells(2)).images.length, 0);
  });
  test("glows: found beside the headline, weaker the wider the blur, gone when it is far wider than the shape", () => {
    const body = HERO.replace("</section>", `<div class="side"><i class="glow"></i></div></section>`);
    const glow = (size, blur) => read(body, `body{background:#fff} .glow{width:${size};height:${size};background:#ff0000;filter:blur(${blur}px)}`).backdrop;
    assert.equal(glow("400px", 60).colors[0], "#ff0000");
    assert.equal(glow("calc(.25rem*100)", 60).colors[0], "#ff0000", "Tailwind 4 writes sizes as a sum");
    assert.match(glow("240px", 120).colors[0], /^#ff[4-c]/);
    assert.equal(glow("100px", 700).kind, "solid");
  });
  test("a film gives its still, a page without film the picture beside the headline", () => {
    const film = read(HERO.replace("<h1>", `<video class="bg" autoplay poster="/still.jpg"></video><h1>`), `.bg{position:absolute;inset:0}`);
    assert.deepEqual(film.photos, ["https://site.example/still.jpg"]);
    const beside = (img) => read(HERO.replace("</section>", `<div><img ${img}></div></section>`)).photos;
    assert.deepEqual(beside(`src="/team.jpg" width="1200"`), ["https://site.example/team.jpg"]);
    assert.deepEqual(beside(`src="/partner-logo.png" width="1200"`), []);
    assert.deepEqual(beside(`src="/small.jpg" width="80"`), []);
    assert.deepEqual(read(HERO.replace("</section>", `<div class="face"><img src="/customer.jpg" width="1200"></div></section>`), `.face{width:28px}`).photos, [], "a face in a small circle");
    assert.deepEqual(read(HERO.replace("<h1>", `<video class="bg" poster="javascript:alert(1)"></video><h1>`), `.bg{position:absolute;inset:0}`).photos, []);
  });
});

describe("words and pictures around the headline", () => {
  test("the first picture of a slider above the headline counts, also while its slides wait for a script", () => {
    const page = (cls) => `<header><h2>Menu</h2></header><div class="${cls}"><div class="item"><img src="/film-logo.png"></div><div class="item"><img src="/slides/one.jpg"></div></div><main><h1>Seals for every pump</h1></main>`;
    assert.deepEqual(read(page("carousel slide"), ".item{display:none}").photos, ["https://site.example/slides/one.jpg"]);
    assert.deepEqual(read(page("client-carousel")).photos, [], "its customers");
    assert.deepEqual(read(page("list")).photos, []);
  });
  test("phone numbers are read from words and call links, not from drawings, ids and sizes", () => {
    const page = `<svg><path d="M16 16 0 0 1 30 8.1"/></svg><div data-id="1186779464" style="inset:0 0 210.37 70.75">Call <b>+44 20 7946 0958</b></div><a href="tel:+91-33-4000-1234">Call us</a>`;
    assert.deepEqual(contactsIn(page).phones.sort(), ["+44 20 7946 0958", "+91-33-4000-1234"]);
  });
  test("a customer's logo for visitors without scripts is not the site's own", () => {
    const html = `<html><head><link rel="apple-touch-icon" href="/touch.png"></head><body><h1>Our firm</h1><noscript><img src="/clients/acme-logo.png" alt="Acme logo"></noscript></body></html>`;
    const site = extractContext(html, PAGE);
    const urls = extractLogoCandidates(html, readPage(html, [], site), site).map((c) => c.url);
    assert.deepEqual(urls, ["https://site.example/touch.png"]);
  });
});

describe("what a picture is", () => {
  const scene = (css = "") => read(HERO, `body{background:#f3ede2} .hero{background:#202a26 url(/hero.jpg) center/cover} ${css}`);
  const settle = async (s, data) => { const got = { photo: null, failed: [] }; got.backdrop = await settleBackdrop(s, async () => (data instanceof Error ? Promise.reject(data) : data), async () => "/api/files/abc", (e) => got.failed.push(e), (d) => { got.photo = d; }); return got; };

  test("a photo with soft surfaces is no backdrop; it is handed over as a photo", async () => {
    const photo = await studio().png().toBuffer();
    const { backdrop, photo: kept } = await settle(scene(), photo);
    assert.deepEqual([backdrop.kind, backdrop.base, kept], ["solid", "#f3ede2", photo]);
    const blend = await settle(scene(), await soft().png().toBuffer());
    assert.deepEqual([blend.backdrop.kind, blend.photo], ["image", null]);
  });
  test("a photo under so deep a shade that only a colour is left gives that colour", async () => {
    const s = read(HERO, `body{background:#f3ede2} .hero{background:linear-gradient(#0c0a09f7,#0c0a09f7),url(/hero.jpg) center/cover}`);
    const { backdrop } = await settle(s, await studio().png().toBuffer());
    assert.equal(backdrop.kind, "solid");
    assert.match(backdrop.base, /^#[01]/);
  });
  test("a file nothing can be made of lowers the trust, but is no reason to read the page again", async () => {
    const { backdrop, failed } = await settle(scene(), new UnusablePicture("no"));
    assert.ok(backdrop.confidence < 0.5);
    assert.deepEqual(failed, []);
  });
  test("a screenshot with flat areas is not taken for a photo", async () => {
    const screen = await draw(640, 400, (x, y) => (x > 200 && x < 440 && y > 80 && y < 320 && y % 60 < 30 ? [30, 30, 40] : [255, 255, 255])).png().toBuffer();
    assert.equal(isPhoto(await readPixels(screen, 64)), false);
    assert.equal(isPhoto(await readPixels(await studio().png().toBuffer(), 64)), true);
  });
  test("AVIF and SVG become files the store takes; other bytes are nothing", async () => {
    const avif = await asRaster(await soft().avif({ effort: 0 }).toBuffer());
    assert.equal((await sharp(avif).metadata()).format, "webp");
    const svg = await asRaster(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 600"><rect width="1200" height="600" fill="#336699"/></svg>`));
    assert.equal((await sharp(svg).metadata()).format, "png", "an SVG from outside is only kept as pixels");
    const { data } = await sharp(svg).resize(1, 1).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([...data], [0x33, 0x66, 0x99]);
    await assert.rejects(asRaster(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>alert(1)</script><rect width="9" height="9"/></svg>`)), UnusablePicture);
    for (const odd of ["", "<html>not found</html>", "\0\0\0\u0020ftypmp42", "x".repeat(5000)]) assert.equal(await asRaster(Buffer.from(odd)), null, odd.slice(0, 20));
    await assert.rejects(asRaster(Buffer.from("\0\0\0\u0020ftypavif" + "x".repeat(400))), UnusablePicture);
  });
  test("a photo is kept small and without the camera's notes; a tiny one is not kept", async () => {
    const big = await studio(2400, 1500).withExif({ IFD0: { Artist: "Somebody" } }).jpeg().toBuffer();
    assert.ok((await sharp(big).metadata()).exif);
    const m = await sharp(await asPhoto(big)).metadata();
    assert.deepEqual([m.format, m.width, m.height, m.exif], ["webp", 1600, 1000, undefined]);
    assert.equal(await asPhoto(await studio(300, 200).png().toBuffer()), null);
  });
});

describe("pictures sent to do harm", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#c00"/></svg>`;
  test("a drawing dressed up as an AVIF, or packed, is never opened as a picture", async () => {
    // Text is a drawing: it goes through the sanitiser and the helper process, which gives a PNG.
    assert.equal((await sharp(await asRaster(Buffer.from(`<!--ftypavif-->${svg}`))).metadata()).format, "png");
    for (const file of [Buffer.from(`    ftypavif${svg}`), gzipSync(svg)]) {
      assert.equal(await asRaster(file), null);
      assert.equal(await readPixels(file, 32), null);
    }
  });
  test("a picture that would fill the memory is refused before it is unpacked, an ordinary large photo is not", async () => {
    const flat = (width, height) => sharp({ create: { width, height, channels: 3, background: "#336699" } });
    const bomb = await flat(7000, 7000).png({ compressionLevel: 9 }).toBuffer();
    const packed = await flat(4500, 4000).png({ progressive: true }).toBuffer();
    const phone = await flat(8160, 6120).jpeg({ quality: 50 }).toBuffer();
    assert.equal(await readPixels(bomb, 32), null);
    await assert.rejects(asPhoto(packed), /too large \(4500 × 4000\)/, "an interlaced one takes several times as much");
    assert.equal((await readPixels(phone, 32)).w, 32);
    await assert.rejects(asPhoto(await flat(5200, 3900).jpeg({ quality: 50, progressive: true }).toBuffer()), /too large/, "a JPEG in several passes");
  });
  test("a JPEG gets the high limit only when it is known to be read in strips", async () => {
    const part = (marker, body) => { const head = Buffer.from([0xff, marker, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, body]); };
    /** One flat colour: every block takes two bits. `scans`: the colours each scan brings. */
    const jpeg = (w, h, scans) => {
      const colours = scans.flat().length, blocks = Math.ceil(w / 8) * Math.ceil(h / 8);
      const frame = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, colours, ...scans.flat().flatMap((c) => [c, 0x11, 0])]);
      const codes = (table) => part(0xc4, Buffer.concat([Buffer.from([table, 1]), Buffer.alloc(16)]));
      return Buffer.concat([Buffer.from([0xff, 0xd8]), part(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 1)])), part(0xc0, frame), codes(0), codes(0x10),
        ...scans.flatMap((ids) => [part(0xda, Buffer.from([ids.length, ...ids.flatMap((c) => [c, 0]), 0, 63, 0])), Buffer.alloc(Math.ceil((blocks * ids.length * 2) / 8))]), Buffer.from([0xff, 0xd9])]);
    };
    const opened = (file) => withRaster(file, async (p) => p.width);
    assert.equal(await opened(jpeg(6400, 4800, [[1, 2, 3]])), 6400);
    assert.equal(await opened(jpeg(3200, 2400, [[1], [2], [3]])), 3200, "a small one may come colour by colour");
    await assert.rejects(opened(jpeg(6400, 4800, [[1], [2], [3]])), /too large \(6400 × 4800\)/);
    await assert.rejects(opened(jpeg(6400, 4800, [[1, 2], [3]])), /too large/);
    // A mark without a length, then comments that hide a harmless header where a reader that expects a length lands.
    const hidden = part(0xfe, Buffer.concat([part(0xc0, Buffer.from([8, 18, 192, 25, 0, 3, 1, 17, 0, 2, 17, 0, 3, 17, 0])), part(0xda, Buffer.from([3, 1, 0, 2, 0, 3, 0, 0, 63, 0]))]));
    const real = jpeg(6400, 4800, [[1], [2], [3]]);
    for (const mark of [0x01, 0xd0]) {
      const gap = 65538 - (4 + 65000 + 4); // from the first comment to the place the wrong length (0xfffe) leads to
      const trap = Buffer.concat([real.subarray(0, 2), Buffer.from([0xff, mark]), part(0xfe, Buffer.alloc(64996)), part(0xfe, Buffer.concat([Buffer.alloc(gap), hidden.subarray(4)])), real.subarray(2)]);
      await assert.rejects(opened(trap), /too large/, `mark ${mark}`);
    }
  });
  test("pictures are opened one after the other", async () => {
    const file = await soft().png().toBuffer();
    let open = 0, most = 0;
    await Promise.all([1, 2, 3, 4].map(() => withRaster(file, async () => { most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 5)); open--; })));
    assert.equal(most, 1);
    await assert.rejects(withRaster(file, async () => { throw new Error("no"); }));
    assert.equal(await withRaster(file, async (p) => p.kind), "png", "a failure does not hold up the next");
  });
});

describe("which file of a picture", () => {
  const img = (attrs) => sourceOf({ attrs });
  test("the smallest that is wide enough; the real one, not its placeholder", () => {
    assert.equal(img({ src: "/s.jpg", srcset: "/a.jpg 400w, /b.jpg 1300w, /c.jpg 3000w" }), "/b.jpg");
    assert.equal(img({ srcset: "/i/w_400,h_300/a.jpg 400w,/i/w_800,h_600/a.jpg 800w" }), "/i/w_800,h_600/a.jpg", "commas inside an address");
    assert.equal(img({ src: "data:image/gif;base64,R0", "data-src": "/real.jpg" }), "/real.jpg");
    assert.equal(img({ src: "/plain.jpg", srcset: "" }), "/plain.jpg");
    assert.equal(img({}), undefined);
    const t = performance.now();
    img({ src: "/x.jpg", srcset: "a".repeat(500_000) });
    assert.ok(performance.now() - t < 1000);
  });
  test("a srcset without an end costs next to nothing", async () => {
    const ms = await cpu(() => { for (let i = 0; i < 20; i++) img({ src: "/x.jpg", srcset: "a".repeat(20_000) }); });
    assert.ok(ms < 400, `${ms} ms`);
  });
  test("site builders' small stand-ins are asked for in full", () => {
    assert.match(fullRendition("https://static.wixstatic.com/media/ab_12~mv2.jpg/v1/fill/w_147,h_82,al_c,q_80,blur_2/ab_12~mv2.jpg"), /^https:\/\/static\.wixstatic\.com\/media\/ab_12~mv2\.jpg\/v1\/fit\/w_1400,/);
    assert.equal(fullRendition("https://images.squarespace-cdn.com/content/v1/a/b.jpg"), "https://images.squarespace-cdn.com/content/v1/a/b.jpg?format=1500w");
    assert.equal(fullRendition("https://site.example/a.jpg?w=20"), "https://site.example/a.jpg?w=20");
  });
});

describe("pages that a browser fills in", () => {
  const SHELL = `<!doctype html><html lang="en"><head><title>App</title><script type="module" src="/assets/index-1.js"></script></head><body><noscript>You need JavaScript to run this app.</noscript><div id="root"></div></body></html>`;
  const fill = (files, shell = SHELL) => fillAppShell(shell, PAGE, async (u) => files[new URL(u).pathname] ?? null);
  const words = (html) => html.replace(/^[\s\S]*<div id="root">/, "").replace(/<\/body>[\s\S]*/, "");

  test("only a page with nothing in it is one", () => {
    assert.equal(isAppShell(SHELL), true);
    assert.equal(isAppShell(SHELL.replace(`<div id="root"></div>`, `<div id="root"><h1>Hello</h1></div>`)), false);
    assert.equal(isAppShell(SHELL.replace("<noscript>", `<p>${"Words of a page. ".repeat(20)}</p><noscript>`)), false);
    for (const odd of ["", "<body>", "<".repeat(10_000), "<div id=root></div>"]) assert.equal(isAppShell(odd), false);
  });
  test("components, props, conditions and lists of a compiled app", async () => {
    const js = `const cn=(...e)=>e.filter(Boolean).join(" ");const kind={dark:"bg-black"};
      function Btn({children:e,big:t=!0}){return s.jsx("button",{className:cn("btn",t&&"btn-lg",!t&&"btn-sm"),onClick:()=>go(),children:e})}
      const Hero=({title:e})=>{const [open,setOpen]=u.useState(!1);return s.jsxs("section",{className:\`hero \${kind.dark}\`,style:{backgroundColor:"#010203",paddingTop:8},children:[open&&s.jsx("div",{className:"menu",children:"Menu"}),s.jsx("h1",{children:e}),s.jsx(Btn,{children:"Go"}),["a","b"].map(e=>s.jsx("li",{className:"item"},e))]})};
      function App(){return s.jsxs("div",{className:"app",children:[s.jsx("div",{className:"glow"}),s.jsx(Hero,{title:"Tea & <cake>"})]})}
      R.createRoot(document.getElementById("root")).render(s.jsx(App,{}));`;
    assert.equal(words(await fill({ "/assets/index-1.js": js })), `<div class="app"><div class="glow"></div><section class="hero bg-black" style="background-color:#010203;padding-top:8px"><h1>Tea &amp; &lt;cake></h1><button class="btn btn-lg">Go</button><li class="item"></li></section></div></div>`);
  });
  test("createElement, the page at / of a router, and a page in a file of its own", async () => {
    const old = `function A(e){return T.createElement("main",{className:"x"},T.createElement("h1",null,"Old"),T.createElement("p",null,"way"))}D.render(T.createElement(A,null),n);`;
    assert.match(words(await fill({ "/assets/index-1.js": old })), /<main class="x"><h1>Old<\/h1><p>way<\/p><\/main>/);
    const routed = `const H=()=>s.jsx("h1",{children:"Home"}),P=()=>s.jsx("h1",{children:"Prices"});function App(){return s.jsxs(Routes,{children:[s.jsx(Route,{path:"/prices",element:s.jsx(P,{})}),s.jsx(Route,{path:"/",element:s.jsx(H,{})})]})}s.jsx("div",{});R.createRoot(n).render(s.jsx(App,{}));`;
    const home = words(await fill({ "/assets/index-1.js": routed }));
    assert.ok(home.includes("Home") && !home.includes("Prices"), home);
    const lazy = `const L=x.lazy(()=>v(()=>import("./Home-2.js"),[]));function App(){return s.jsx("div",{className:"app",children:s.jsx(L,{})})}s.jsx("p",{});R.createRoot(n).render(s.jsx(App,{}));`;
    const files = { "/assets/index-1.js": lazy, "/assets/Home-2.js": `function H(){return s.jsx("h1",{children:"Late"})}export{H as default};` };
    assert.match(words(await fill(files)), /<div class="app"><h1>Late<\/h1><\/div>/);
    const asked = [];
    await fillAppShell(SHELL, PAGE, async (u) => { asked.push(u); return u.endsWith("index-1.js") ? lazy.replace("./Home-2.js", "https://other.example/Home-2.js") : null; });
    assert.deepEqual(asked, ["https://site.example/assets/index-1.js"], "other hosts are not asked");
  });
  test("a page full of unfinished tags is looked at once", async () => {
    for (const page of ["<div id=a".repeat(1500), "<div" + " id=a".repeat(4000), "<script ".repeat(20_000), "<div id=a>".repeat(18_000)]) {
      const ms = await cpu(() => isAppShell(`<body>${page}</body>`));
      assert.ok(ms < 400, `${page.slice(0, 12)} ${ms} ms`);
    }
  });
  test("brackets, expressions and calls that never end stop at the limit of work", async () => {
    const lib = `s.jsx("p",{});s.jsx("p",{});`;
    for (const part of ["(/[", ".render(", "{a:", "`${", "=>{", "}=", "export{", "function App(){"]) {
      const ms = await cpu(() => fill({ "/assets/index-1.js": lib + part.repeat(500_000 / part.length) + `R.createRoot(n).render(s.jsx(App,{}))` }));
      assert.ok(ms < 1800, `${part} ${ms} ms`);
    }
  });
  test("a name that gets its value at run time never shows the words of another part of the app", async () => {
    const other = `function Card(){const t="Jane Miller, jane@customer.example",e="/partners/acme-logo.svg",o="Quote";return s.jsx("p",{children:t})}`;
    const own = {
      state: `function App(){const[t,n]=u.useState();return s.jsxs("main",{children:[s.jsx("h1",{children:"Our firm"}),s.jsx("p",{children:t})]})}`,
      hook: `function App(){const{logo:e,name:t="x"}=useSite();return s.jsxs("main",{children:[s.jsx("h1",{children:"Our firm"}),s.jsx("img",{src:e,alt:t})]})}`,
      list: `function App(){return s.jsxs("main",{children:[s.jsx("h1",{children:"Our firm"}),useList().map((t,o)=>s.jsx("p",{title:o,children:t}))]})}`,
      later: `function App(){let t;load(e=>{t=e});return s.jsxs("main",{children:[s.jsx("h1",{children:"Our firm"}),s.jsx("p",{children:t})]})}`,
      nowhere: `function App(){return s.jsxs("main",{children:[s.jsx("h1",{children:"Our firm"}),s.jsx("p",{children:t})]})}`,
    };
    for (const [what, app] of Object.entries(own)) for (const js of [other + app, app + other]) {
      const html = words(await fill({ "/assets/index-1.js": `${js}R.createRoot(n).render(s.jsx(App,{}));` }));
      assert.ok(html.includes("<h1>Our firm</h1>") && !/Jane|acme|Quote/.test(html), `${what}: ${html}`);
    }
    const constant = `const t="Seals since 1923";${own.nowhere}${other}`;
    assert.match(words(await fill({ "/assets/index-1.js": `${constant}R.createRoot(n).render(s.jsx(App,{}));` })), /<p>Seals since 1923<\/p>/, "a name of the whole file is known");
  });
  test("a webpack bundle: short names used again in every module, a page behind a sequence", async () => {
    const noise = Array.from({ length: 300 }, (_, i) => `function k${i}(e){var i=e.${i % 2 ? "a" : "b"},o=function(e){return e+1};return i}`).join("");
    const js = `!function(){${noise}var l=n(1),i=function(e){return(0,l.jsx)("header",{children:(0,l.jsx)("h1",{children:e.data?e.data.title:"Loading"})})},_=(new(n.n(E)())("a"),function(){return(0,l.jsxs)("div",{children:[(0,l.jsx)(i,{data:t.Header})]})});r.render((0,l.jsx)(e.StrictMode,{children:(0,l.jsx)(_,{})}),q)}();`;
    assert.equal(words(await fill({ "/assets/index-1.js": js })), `<div><header><h1>Loading</h1></header></div></div>`);
  });
  test("a site named like a well-known tool still has its own scripts read", async () => {
    const js = `const A=()=>s.jsx("h1",{children:"Hi"});s.jsx("p",{});R.createRoot(n).render(s.jsx(A,{}));`;
    const load = async () => js;
    assert.match(await fillAppShell(SHELL, new URL("https://driftwood.example/"), load), /<h1>Hi/);
    assert.doesNotMatch(await fillAppShell(SHELL.replace("/assets/index-1.js", "https://js.driftt.example/drift.js"), PAGE, load), /<h1>Hi/);
  });
  test("the app's dark theme reaches <html>", async () => {
    const js = `function App(){return s.jsx(Theme,{defaultTheme:"dark",children:s.jsx("h1",{children:"Night"})})}s.jsx("p",{});R.createRoot(n).render(s.jsx(App,{}));`;
    const html = await fill({ "/assets/index-1.js": js });
    assert.match(html, /<html lang="en" class="dark" data-theme="dark">/);
    assert.equal(readPage(html, [{ css: `body{background:#fff} .dark body{background:#0a0a0a}` }], extractContext(html, PAGE, "")).scene.backdrop.base, "#0a0a0a");
  });
  test("a long colour in place of currentcolor is paid before it is written", async () => {
    const layer = `<div class="bg"><i class="bg"></i></div>`.repeat(40);
    const css = `.bg{position:absolute;inset:0;color:${"x".repeat(11_000)};background-image:linear-gradient(${"currentcolor,".repeat(850)}red)}`;
    const html = `<html><body><section>${layer}<h1>Hello there headline</h1></section></body></html>`;
    const site = extractContext(html, PAGE, css), budget = new Budget(12_000_000, 60_000); // no clock: the count alone has to stop it
    const ms = await cpu(() => budget.run(() => readPage(html, [{ css }], site, budget)));
    assert.equal(budget.spent, true);
    assert.ok(ms < 1500, `${ms} ms`);
  });
  test("one long text named hundreds of times does not grow past what a page may hold", async () => {
    const start = `s.jsx("p",{});s.jsx("p",{});R.createRoot(n).render(`;
    const long = "&".repeat(40_000), many = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join(",");
    const grown = {
      attributes: `const t="${long}";${start}s.jsx("h1",{${many(60, (i) => `a${i}:t`)},children:"Hi"}))`,
      sum: `const t="${long}";${start}s.jsx("h1",{title:${Array(300).fill("t").join("+")},children:"Hi"}))`,
      template: `const t="${long}";${start}s.jsx("h1",{title:\`${"${t}".repeat(300)}\`,children:"Hi"}))`,
      list: `const t="${long}";${start}s.jsx("h1",{className:cn(${many(300, () => "t")}),children:"Hi"}))`,
      style: `const t="${long}";${start}s.jsx("h1",{style:{${many(300, (i) => `a${i}:t`)}},children:"Hi"}))`,
      doubling: `const t0="${long}"${Array.from({ length: 20 }, (_, i) => `,t${i + 1}=t${i}+t${i}`).join("")};${start}s.jsx("h1",{title:t20,children:"Hi"}))`,
      parts: `const t="${long}";function P(){return s.jsx("p",{children:t})}${start}s.jsxs("div",{children:[s.jsx("h1",{children:"Hi"}),${many(300, () => "s.jsx(P,{})")}]}))`,
    };
    for (const [name, js] of Object.entries(grown)) {
      let html;
      const ms = await cpu(async () => { html = await fill({ "/assets/index-1.js": js }); });
      assert.ok(html.includes("Hi</h1>"), name);
      assert.ok(html.length < 450_000 && ms < 1500, `${name}: ${html.length} characters, ${ms} ms`);
    }
  });
  test("a parameter with brackets in what stands for it when it is missing", async () => {
    const js = (list) => `const t="Jane Miller",g=()=>1;function App(){return s.jsxs("main",{children:[s.jsx("h1",{children:"Our firm"}),useList().map(${list}s.jsx("p",{children:t}))]})}s.jsx("p",{});R.createRoot(n).render(s.jsx(App,{}));`;
    for (const list of ["({name:t=g()})=>", "(e,{a:[t]=[g(1)]})=>", "async(t)=>", "(t=(1,2))=>"]) {
      const html = words(await fill({ "/assets/index-1.js": js(list) }));
      assert.ok(html.includes("Our firm") && !html.includes("Jane"), `${list} ${html}`);
    }
  });
  test("scripts are read in a thread: the same page comes out, and its time is taken from the page's", async () => {
    const js = `function App(){return s.jsx("h1",{children:"Tea & cake"})}s.jsx("p",{});R.createRoot(n).render(s.jsx(App,{}));`;
    const page = new Budget();
    const html = await fillAppShell(SHELL, PAGE, async () => js, undefined, readApart(page));
    assert.equal(html, await fill({ "/assets/index-1.js": js }));
    assert.ok(page.usedMs > 0);
  });
  test("a thread that breaks is reported, and the next script is read", async () => {
    const read = readApart(new Budget());
    await assert.rejects(async () => read(null, false), TypeError);
    assert.match(await read(`s.jsx("p",{});s.jsx("p",{});R.render(s.jsx("h1",{children:"Hi"}))`, false), /Hi/);
  });
  test("odd, broken, endless and huge scripts leave the page as it was, quickly", async () => {
    const start = `s.jsx("p",{});R.createRoot(n).render(`;
    const odd = {
      empty: "", words: "not a script at all", open: `${start}s.jsx("div",{children:[`, quote: `${start}s.jsx("div",{children:"`, itself: `function A(){return s.jsx(A,{})}${start}s.jsx(A,{}))`,
      ring: `const a=b,b=a;${start}a)`, deep: `${start}${"(".repeat(200_000)}`, names: Array.from({ length: 60_000 }, (_, i) => `a${i}=${i}`).join(","), regex: `${start}/[/`.repeat(2000), prototype: `${start}s.jsx(constructor,{children:toString}))`,
    };
    for (const [name, js] of Object.entries(odd)) {
      const t = performance.now();
      const html = await fill({ "/assets/index-1.js": js });
      assert.ok(html.includes(`<div id="root">`) && !/native code|undefined/.test(html), name);
      assert.ok(performance.now() - t < 3000, `${name}: ${Math.round(performance.now() - t)} ms`);
    }
    const twice = Array.from({ length: 40 }, (_, i) => `function F${i}(){return s.jsxs("div",{children:[s.jsx(F${i + 1},{}),s.jsx(F${i + 1},{})]})}`).join("");
    const out = await fill({ "/assets/index-1.js": `${twice}${start}s.jsx(F0,{}))` });
    assert.ok(out.length < 2_000_000, "parts that double each other are cut short");
  });
});

describe("a pattern over a gradient", () => {
  const site = (backdrop) => ({ url: "https://site.example/", name: "Site", colors: [], icons: [], fonts: [], brand: { backdrop, text: "#ffffff", primary: "#ff8800" } });
  const spec = (texture) => ({ ...DEFAULT_SPEC, background: { effect: "mesh", intensity: 0.6, colors: ["#112244", "#221144"], ...(texture ? { texture } : {}) } });
  const front = (s) => renderToStaticMarkup(createElement(CardRenderer, { spec: s, side: "front", still: true }));

  test("is carried onto the card with the gradient", () => {
    const t = siteTheme(site({ kind: "linear", base: "#101020", colors: ["#101020", "#302050"], angle: 90, pattern: "dots", confidence: 0.85 }), { field: { id: "tech" } });
    const [own] = themeSurfaces(t, 0);
    assert.deepEqual([own.background.effect, own.background.texture], ["soft-gradient", "dots"]);
  });
  test("survives the way to the finished card, but only the site's own", () => {
    const own = { kind: "linear", base: "#101020", colors: ["#101020", "#302050"], pattern: "dots", confidence: 0.85 };
    const made = (texture) => normalizeSpec({ background: { effect: "soft-gradient", colors: ["#101020", "#302050"], texture } }, { req: { description: "", content: {} }, policy: buildContentPolicy({ description: "", content: {} }, site(own)), custom: false }).spec.background.texture;
    assert.equal(made("dots"), "dots");
    assert.equal(made("grid"), undefined, "a model cannot add one");
  });
  test("is not put on a card a model draws, even when it names the site's own", async () => {
    const answer = { variants: ["dots", "grid"].map((texture) => ({ name: "Card", spec: { layout: "centered", palette: { background: "#101020", ink: "#ffffff", accent: "#ff8800" }, background: { effect: "soft-gradient", colors: ["#101020", "#302050"], texture } } })) };
    const server = createServer((_, res) => res.setHeader("content-type", "application/json").end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] })));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      const from = { ...site({ kind: "linear", base: "#101020", colors: ["#101020", "#302050"], pattern: "dots", confidence: 0.85 }), siteName: "Site", emails: [], phones: [], socials: [], text: "" };
      const made = await designCards({ mode: "custom", variants: 2, customPrompt: "a hexagon", content: { name: "Ada Holm" } }, { premium: true, llm: { baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: "test", vision: false } }, from, null);
      assert.equal(made.source, "llm", String(made.warnings));
      assert.deepEqual(made.variants.map((v) => [v.spec.background.effect, v.spec.background.texture]), [["soft-gradient", undefined], ["soft-gradient", undefined]]);
    } finally {
      server.close();
    }
  });
  test("is accepted, drawn, and leaves with the gradient", () => {
    for (const kind of ["grid", "dots", "grain", "lines", "waves"]) {
      assert.equal(CardSpecSchema.parse(spec(kind)).background.texture, kind);
      assert.notEqual(front(spec(kind)), front(spec()), kind);
    }
    assert.equal(CardSpecSchema.safeParse(spec("<svg>")).success, false);
    assert.equal("texture" in withEffect(spec("grid"), "solid").background, false);
  });
  test("comes back with the site's look, in a saved card too", async () => {
    const backdrop = { kind: "linear", base: "#101020", colors: ["#101020", "#302050"], angle: 90, pattern: "dots", confidence: 0.85 };
    const from = { ...site(backdrop), siteName: "Site", emails: [], phones: [], socials: [], text: "", colors: ["#ff8800"] };
    const { variants } = await designCards({ mode: "standard", variants: 1, seed: 1, quick: true, siteBackground: "all", content: { name: "Ada Holm" } }, { premium: true }, from, { website: from.url, colors: { palette: [] }, fonts: { all: [] } });
    const saved = CardSpecSchema.parse(variants[0].spec);
    assert.deepEqual([saved.background.texture, saved.siteLook.background.texture], ["dots", "dots"]);
    const changed = withEffect(saved, "solid");
    assert.equal(showsSiteLook(changed), false);
    assert.equal(withSiteLook(changed).background.texture, "dots");
    assert.equal(showsSiteLook({ ...saved, background: { ...saved.background, texture: undefined } }), false, "the plain gradient is not the site's");
  });
});
