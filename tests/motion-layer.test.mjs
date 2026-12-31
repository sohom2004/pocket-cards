// The moving background never takes the page down, and typing does not set it back to its start.
// The browser part needs the app at BASE_URL and an installed Chrome (or CHROME_PATH). `npm test` runs it.
// Alone: BASE_URL=http://localhost:3000 node --import ./tests/ts-loader.mjs --test tests/motion-layer.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { dumpDom, findChrome } from "./chrome.mjs";

const { sceneOf } = await import("@/components/card/motion/paint");
const { DEFAULT_SPEC } = await import("@/lib/defaults");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const spec = { ...DEFAULT_SPEC, layout: "classic", content: { name: "Mira Holt", company: "Elves", email: "mira@elves.studio", socials: [] },
  background: { effect: "solid", intensity: 0.5, colors: [], motion: { family: "blend", speed: 1, density: 0.5, scale: 1, direction: 90, seed: 4, colors: ["#111a2e", "#f1e3b2"] } } };

describe("the scene of a moving background", () => {
  const size = { wMm: 85, hMm: 55 }, scene = (s) => JSON.stringify(sceneOf(s, "front", size, s.layout));
  test("stays the same when an edit does not touch the picture", () => {
    for (const edit of [{ content: { ...spec.content, avatarUrl: "/api/files/abcdef" } }, { back: { enabled: true, style: "text", text: "Hello" } }, { finish: "foil" }]) assert.equal(scene({ ...spec, ...edit }), scene(spec), JSON.stringify(edit));
  });
  test("changes with the colours, the movement and where the words stand", () => {
    const { motion } = spec.background;
    for (const edit of [{ palette: { ...spec.palette, background: "#224466" } }, { background: { ...spec.background, motion: { ...motion, seed: 5 } } }, { content: { ...spec.content, name: "Maximiliana Featherstonehaugh" } }]) assert.notEqual(scene({ ...spec, ...edit }), scene(spec), JSON.stringify(edit));
  });
});

describe("a browser with no canvas to spare", () => {
  const chrome = findChrome();
  test("still shows the shared card, on its still background", { skip: chrome ? false : "no Chrome found; set CHROME_PATH" }, async () => {
    const post = async (path, body, cookie = "") => {
      const r = await fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body) });
      assert.ok(r.ok, `${path}: ${r.status} ${await r.clone().text()}`);
      return { data: (await r.json()).data, cookie: (r.headers.getSetCookie()[0] ?? "").split(";")[0] };
    };
    const { cookie } = await post("/api/auth/signup", { name: "Mira Holt", email: `motion-${Date.now()}@example.com`, password: "pw-motion-test" });
    const { data: card } = await post("/api/cards", { name: "Moving", spec }, cookie);
    const url = `/c/${card.slug}`;
    // Only canvases outside the page fail: those are the ones the still picture and the soft parts are made on.
    const poor = `<script>{const real=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(...a){return this.isConnected?real.apply(this,a):null}}</script>`;
    const open = (extra) => dumpDom(chrome, BASE, url, { [url]: (html) => html.replace(/<head[^>]*>/, (head) => head + extra) });
    const canvas = (html) => html.match(/<canvas[^>]*data-motion="blend"[^>]*>/)?.[0];
    const usual = canvas(await open(""));
    // Sent with opacity 0; only the running page shows it.
    assert.ok(usual && /opacity: 1/.test(usual) && !/visibility: hidden/.test(usual), `the movement is not drawn normally: ${usual}`);
    const html = await open(poor);
    assert.match(html, /class="[^"]*pc-content/, "the card is gone");
    assert.match(canvas(html) ?? "no canvas", /visibility: hidden/);
  });
});
