// The website's background on the cards: where the person wants it, readable everywhere, and the way back to it.
// Run: node --import ./tests/ts-loader.mjs --test tests/site-background.test.mjs
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

const { designCards, siteLookOf } = await import("@/lib/generator/index");
const { GenerateRequestSchema, CardSpecSchema } = await import("@/lib/generator/schema");
const { contrast, mix } = await import("@/lib/client/color");
const { quietStrength } = await import("@/lib/motion");
const { placeFront } = await import("@/components/card/place");
const { showsSiteLook, withEffect, withPalette, withPicture, withSiteLook } = await import("@/lib/restyle");
const { backgroundLabel, backgroundRequest } = await import("@/lib/site-background");
const { coloursBefore, keepColoursBefore } = await import("@/lib/client/colours-before");
const { PALETTES } = await import("@/lib/catalog");

const move = (family, colors) => ({ family, speed: 1, density: 0.5, scale: 1, direction: 90, seed: 5, colors });
const SITES = {
  mesh: { background: "#ededed", text: "#2b2b2b", primary: "#6755e6", backdrop: { kind: "mesh", base: "#ededed", colors: ["#f26bf2", "#a8cbed", "#f2c7b9"], confidence: 0.9 } },
  linear: { background: "#101828", text: "#ffffff", primary: "#7a5cff", secondary: "#22d3ee", backdrop: { kind: "linear", base: "#101828", colors: ["#101828", "#4b2bbf"], angle: 120, confidence: 0.85 } },
  // Two ends no one text colour reads on: the colours have to give way.
  harsh: { background: "#ffffff", text: "#222222", primary: "#0055ff", backdrop: { kind: "linear", base: "#ffffff", colors: ["#ffffff", "#111133"], angle: 90, confidence: 0.85 } },
  grid: { background: "#ffffff", text: "#111111", primary: "#e4572e", backdrop: { kind: "pattern", pattern: "grid", base: "#ffffff", colors: [], confidence: 0.8 } },
  image: { background: "#fbf7f0", text: "#222222", primary: "#8a4b2d", backdrop: { kind: "image", imageUrl: "/api/files/hotelphoto000000", base: "#fbf7f0", colors: ["#f2c7b9", "#a8cbed"], confidence: 0.9 } },
  // Bright lights on a dark picture: under white words they need most of the shade.
  lights: { background: "#101020", text: "#ffffff", primary: "#ff66cc", backdrop: { kind: "image", imageUrl: "/api/files/lights0000000000", base: "#101020", colors: ["#ff66cc", "#33ddff"], confidence: 0.9 } },
  // A mid grey with dark and light parts: neither black nor white words read on all of it.
  dusk: { background: "#808080", text: "#111111", primary: "#223355", backdrop: { kind: "image", imageUrl: "/api/files/dusk000000000000", base: "#808080", colors: ["#101010", "#f0f0f0"], confidence: 0.9 } },
  strokes: { background: "#0b0c11", text: "#efe9dd", primary: "#e0cf9c", backdrop: { kind: "solid", base: "#0b0c11", colors: [], confidence: 0.95, motion: move("strokes", ["#111a2e", "#365c97", "#f1e3b2"]) } },
  ribbons: { background: "#ffffff", text: "#0a2540", primary: "#533afd", backdrop: { kind: "mesh", base: "#ffffff", colors: ["#ffcb8a", "#fec3f2"], confidence: 0.7, motion: move("ribbons", ["#c7c8fb", "#ff9615"]) } },
};
const PLAIN = { background: "#ffffff", text: "#111111", primary: "#1d4ed8", backdrop: { kind: "solid", base: "#ffffff", colors: [], confidence: 0.95 } };
const site = (brand) => ({ url: "https://brand.example/", siteName: "Brand", title: "Brand", description: "Tools for teams.", icons: [], text: "", emails: [], phones: [], socials: [], colors: [brand.primary, brand.secondary].filter(Boolean), fonts: [], scheme: "light", brand });
const person = { content: { name: "Maya Iyer", title: "Product Lead", company: "Brand", email: "maya@example.com", phone: "+91 98300 11223", website: "brand.example" } };

/** What a model may answer: whole cards for custom shapes, all in one layout; ideas otherwise. */
const CUSTOM = { variants: ["aurora", "marble", "mesh"].map((effect) => ({ name: effect, spec: { layout: "centered", palette: { background: "#331111", ink: "#ffffff", accent: "#ff0000" }, background: { effect, motion: move("blobs") } } })) };
const IDEAS = { variants: [{ idea: "lettering" }, { idea: "drawing" }, { idea: "colour" }] };
async function generate(brand, req = {}, ai = false) {
  const s = site(brand), profile = { website: s.url, colors: { palette: [] }, fonts: { all: [] } };
  const run = (llm) => designCards({ mode: "standard", variants: 3, seed: 1, customPrompt: "a microchip", ...person, ...req }, { premium: true, llm }, s, profile);
  if (!ai) return run(null);
  const server = createServer((_, res) => res.setHeader("content-type", "application/json").end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(req.mode === "custom" ? CUSTOM : IDEAS) } }] })));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const r = await run({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: "test", vision: false });
    assert.equal(r.source, "llm", String(r.warnings));
    return r;
  } finally {
    server.close();
  }
}
const WAYS = [["standard", false], ["standard", true], ["custom", false], ["custom", true]];
/** The parts of a background that tell it from another one. */
const ground = ({ effect, colors, imageUrl, motion }) => JSON.stringify([effect, colors, imageUrl, motion?.family]);
const isPicture = (b, brand) => b.effect === "image" && b.imageUrl === brand.backdrop.imageUrl;
const carrying = (r, brand) => r.variants.filter(({ spec: { background: b } }) => isPicture(b, brand) || ground(b) === ground(siteLookOf(site(brand)).background));

/** Lowest contrast of the card's words on whatever of the background can lie under them. */
function worstContrast(spec) {
  const { palette: p, background: b } = spec, inks = [p.ink, p.muted];
  const on = (c) => Math.min(...inks.map((ink) => contrast(ink, c)));
  // Movement is covered behind the words as far as they need (tested in motion.test.mjs); the ground is what is left.
  if (b.motion || !["mesh", "soft-gradient", "image"].includes(b.effect)) return on(p.background);
  if (b.effect !== "image") return Math.min(on(p.background), ...b.colors.map(on));
  // The wash over a picture (effects.tsx) is even, or with colours thins out to the right on wide cards and to the top on tall ones.
  const { parts, geo } = placeFront(spec);
  return Math.min(...parts.filter((x) => !x.panel).map(({ box }) => {
    const { colors } = Object.values(SITES).find((x) => x.backdrop.imageUrl === b.imageUrl).backdrop;
    if (!b.colors.length) return Math.min(...colors.map((c) => on(mix(c, p.background, 0.72 - b.intensity * 0.4))));
    const t = Math.min(1, geo.portrait ? 1 - box.y / geo.hMm : (box.x + box.w) / geo.wMm), end = 0.3 + (1 - b.intensity) * 0.3;
    const wash = t < 0.48 ? 0.94 - (t / 0.48) * 0.08 : 0.86 - ((t - 0.48) / 0.52) * (0.86 - end);
    return Math.min(...colors.map((c) => on(mix(c, p.background, wash))));
  }));
}

describe("where the background goes", () => {
  for (const [mode, ai] of WAYS) {
    const way = `${mode}, ${ai ? "AI" : "offline"}`;
    test(`${way}: on every design, on the first, on none`, async () => {
      for (const [name, brand] of Object.entries(SITES)) for (const seed of [1, 2, 7]) {
        const all = await generate(brand, { mode, seed, siteBackground: "all" }, ai);
        assert.equal(carrying(all, brand).length, 3, `${name}: all`);
        const first = await generate(brand, { mode, seed, siteBackground: "first" }, ai);
        assert.deepEqual(carrying(first, brand), [first.variants[0]], `${name}: first`);
        const none = await generate(brand, { mode, seed, siteBackground: "none" }, ai);
        assert.equal(carrying(none, brand).length, 0, `${name}: none`);
        assert.ok(none.variants.every((v) => !v.spec.background.motion && !v.spec.background.imageUrl && !v.spec.siteLook), `${name}: none`);
      }
    });
    test(`${way}: on every design the words read and no two layouts are the same`, async () => {
      for (const [name, brand] of Object.entries(SITES)) for (const seed of [1, 2, 7, 21, 99]) {
        const { variants } = await generate(brand, { mode, seed, siteBackground: "all" }, ai);
        for (const { spec } of variants) {
          assert.ok(CardSpecSchema.safeParse(spec).success);
          assert.ok(worstContrast(spec) >= 4.45, `${name} ${seed} ${spec.layout}: ${worstContrast(spec).toFixed(2)}`);
        }
        assert.equal(new Set(variants.map((v) => v.spec.layout)).size, 3, `${name} ${seed}: ${variants.map((v) => v.spec.layout)}`);
      }
    });
  }

  test("the AI set does not repeat a card of the instant set", async () => {
    for (const brand of Object.values(SITES)) {
      const key = ({ spec: s }) => `${s.layout}|${s.typography}`;
      const [instant, more] = [await generate(brand, { siteBackground: "all", quick: true }), await generate(brand, { siteBackground: "all" }, true)];
      assert.equal(new Set([...instant.variants, ...more.variants].map(key)).size, 6);
    }
  });
  test("without the field a request gives the cards it always gave", async () => {
    for (const brand of Object.values(SITES)) {
      assert.deepEqual(await generate(brand), await generate(brand, { siteBackground: "first" }));
      // A model's custom shapes keep their own colours, and it never supplies movement.
      const free = await generate(brand, { mode: "custom" }, true);
      assert.equal(carrying(free, brand).length, 0);
      assert.ok(free.variants.every((v) => !v.spec.background.motion));
    }
  });
  test("a plain page colour is not spread over the set, an unsure reading is not used", async () => {
    assert.equal(siteLookOf(site(PLAIN)), null);
    const unsure = { ...SITES.mesh, backdrop: { ...SITES.mesh.backdrop, confidence: 0.45 } };
    assert.equal(siteLookOf(site(unsure)), null);
    for (const brand of [PLAIN, unsure]) assert.deepEqual(await generate(brand, { siteBackground: "all" }), await generate(brand));
  });
  test("the person's own effect or picture comes before the website's background", async () => {
    for (const ai of [false, true]) {
      const marble = await generate(SITES.mesh, { mode: "custom", customPrompt: "a chip with a marble background", siteBackground: "all" }, ai);
      assert.ok(marble.variants.every((v) => v.spec.background.effect === "marble"));
    }
    for (const mode of ["standard", "custom"]) for (const siteBackground of ["all", undefined]) {
      const r = await generate(SITES.strokes, { mode, siteBackground, ...backgroundRequest("photo", true, "/api/files/herophoto0000000") });
      assert.ok(r.variants.every(({ spec: { background: b } }) => b.effect === "image" && b.imageUrl === "/api/files/herophoto0000000" && !b.motion && b.colors.length), mode);
    }
  });
  test("a still set carries the background without its movement", async () => {
    const r = await generate(SITES.ribbons, { siteBackground: "all", preferences: { animated: false } });
    assert.ok(r.variants.every((v) => v.spec.background.motion.off));
  });
  test("other values are refused, a request without the field is not", () => {
    for (const siteBackground of ["photo", "ALL", "", true, null, 1, ["all"]]) assert.equal(GenerateRequestSchema.safeParse({ siteBackground }).success, false, JSON.stringify(siteBackground));
    assert.equal("siteBackground" in GenerateRequestSchema.parse({ description: "x" }), false);
  });
});

describe("back to the website's background in the editor", () => {
  const colours = ({ background, surface, ink, muted, accent, accent2 }) => ({ background, surface, ink, muted, accent, accent2 });
  test("any card of the set can take it, after any change, and it reads", async () => {
    for (const [name, brand] of Object.entries(SITES)) {
      const { variants } = await generate(brand);
      assert.deepEqual(variants.map((v) => showsSiteLook(v.spec)), [true, false, false], name);
      for (const { spec } of variants) {
        const saved = CardSpecSchema.parse(JSON.parse(JSON.stringify(spec)));
        for (const change of [(s) => withPalette(s, colours(PALETTES[0])), (s) => withEffect(s, "marble"), (s) => withPicture(s, "/api/files/other"), (s) => withEffect(s, s.background.effect)]) {
          const changed = change(withSiteLook(saved));
          // The plain picture effect shows the same picture under the same shade.
          if (isPicture(changed.background, brand) && changed.background.imageOpacity === undefined && changed.palette === saved.siteLook.palette) continue;
          assert.equal(showsSiteLook(changed), false, `${name}: ${change}`);
          const back = withSiteLook(changed);
          assert.ok(showsSiteLook(back));
          assert.deepEqual(back.background, saved.siteLook.background);
          // The first card goes back to exactly what it was (below).
          if (spec !== variants[0].spec) assert.ok(worstContrast(back) >= 4.45, `${name} ${back.layout}`);
        }
      }
      const [first] = variants;
      assert.deepEqual(withSiteLook(withPalette(first.spec, colours(PALETTES[0]))), first.spec, `${name}: the card as it was`);
    }
  });
  test("a card without the memory is left as it is", async () => {
    const [{ spec }] = (await generate(PLAIN)).variants;
    assert.equal("siteLook" in spec, false);
    assert.equal(withSiteLook(spec), spec);
    assert.equal(showsSiteLook(spec), false);
    assert.equal("siteLook" in CardSpecSchema.parse(spec), false);
  });
});

test("what was found has a plain name", () => {
  const names = Object.fromEntries(Object.entries(SITES).map(([k, b]) => [k, backgroundLabel(siteLookOf(site(b)).background)]));
  assert.deepEqual(names, { mesh: "Gradient", linear: "Gradient", harsh: "Gradient", grid: "Pattern", image: "Picture", lights: "Picture", dusk: "Picture", strokes: "Moving colours", ribbons: "Moving gradient" });
});

test("text on a moving scene is calmed for both text colours", () => {
  for (const name of ["strokes", "ribbons"]) {
    const { palette: p, background: b } = siteLookOf(site(SITES[name]));
    const need = quietStrength([p.ink, p.muted], p.background, b.motion.colors);
    for (const c of b.motion.colors) assert.ok(Math.min(contrast(p.ink, mix(c, p.background, need)), contrast(p.muted, mix(c, p.background, need))) >= 4.4, `${name} ${c}`);
  }
});

describe("what goes with the choice of a background", () => {
  test("a picture the person uploaded goes before the website's photo", () => {
    const [photo, own] = ["/api/files/herophoto0000000", "/api/files/ownphoto00000000"];
    assert.deepEqual(backgroundRequest("photo", true, photo, own), { referenceImageUrl: own, preferences: { effect: "image" } });
    assert.equal(backgroundRequest("photo", true, photo).referenceImageUrl, photo);
  });
});

describe("the colours from before a photo", () => {
  const dark = { background: "#101010", surface: "#1a1a1a", ink: "#ffffff", muted: "#cccccc", accent: "#d8c3a0", accent2: "#8c7a5b" };
  const light = { ...dark, background: "#fdfbf9", surface: "#eeeeee", ink: "#141417", muted: "#5a595b" };
  const before = { palette: dark, background: { effect: "mesh", intensity: 0.5, colors: ["#24303a"] } };
  const tab = (t, storage) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get: storage });
    t.after(() => (had ? Object.defineProperty(globalThis, "sessionStorage", had) : delete globalThis.sessionStorage));
  };
  const store = (t) => {
    const kept = new Map();
    tab(t, () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }));
    return kept;
  };

  test("come back for this card, also when saving put its colours in another order", (t) => {
    store(t);
    keepColoursBefore("a", light, before);
    assert.deepEqual(coloursBefore("a", Object.fromEntries(Object.entries(light).reverse())), before);
    assert.equal(coloursBefore("b", light), null);
  });
  test("stay away once the person chose other colours", (t) => {
    store(t);
    keepColoursBefore("a", light, before);
    assert.equal(coloursBefore("a", { ...light, accent: "#ff0000" }), null);
  });
  test("a browser without storage, and odd things in it, only cost the way back", (t) => {
    const warned = t.mock.method(console, "warn", () => {});
    const kept = store(t);
    keepColoursBefore("a", light, before);
    const [key] = kept.keys();
    for (const odd of ["", "{", "null", "[]", "7", '{"turned":{}}', '{"turned":{},"before":{}}']) {
      kept.set(key, odd);
      assert.equal(coloursBefore("a", light), null, odd);
    }
    tab(t, () => { throw new Error("blocked"); });
    warned.mock.resetCalls();
    keepColoursBefore("a", light, before);
    assert.equal(coloursBefore("a", light), null);
    assert.equal(warned.mock.callCount(), 2, "and it is said in the console");
  });
});
