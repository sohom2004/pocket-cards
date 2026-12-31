// Rule tests for the card generator. No server, no network, no AI.
// Run with `node --import ./tests/ts-loader.mjs --test tests/generator.test.mjs`.
// Contents (line):
//     59  offline designs
//    112  website themes
//    149  a website that moves
//    207  AI answers
//    245  measured rules
//    385  drawings and marks
//    417  round four rules
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const { designCards } = await import("@/lib/generator/index");
const { enforceDesignRules, designContext, designSet } = await import("@/lib/generator/design");
const { measureLogo } = await import("@/lib/generator/logo");
const { saveImageBuffer } = await import("@/lib/server/uploads");
const { readWishes } = await import("@/lib/generator/prompt");
const { siteTheme } = await import("@/lib/generator/theme");
const { buildContentPolicy, mergeContent } = await import("@/lib/generator/normalize");
const { readBrief, motifsFor, tasteOf, logoReads, logoSurface, UNCONVENTIONAL, isNeon } = await import("@/lib/generator/rules");
const { CardSpecSchema } = await import("@/lib/generator/schema");
const { contrast, hexToHsl } = await import("@/lib/generator/color");
const { planFront, monogram, textWidth, logoBox, MIN_TEXT_MM, MIN_ROLE_MM, MIN_WORDMARK_MM } = await import("@/components/card/fit");
const { placeFront } = await import("@/components/card/place");
const { cardGeometry } = await import("@/components/card/shape");
const { getTypography } = await import("@/lib/catalog");
const { DEFAULT_SPEC } = await import("@/lib/defaults");

const make = async (req, site = null, logoUrl) => {
  const profile = site && { website: site.url, logoUrl, colors: { palette: [] }, fonts: { all: [] } };
  const r = await designCards({ mode: "standard", variants: 3, seed: 1, quick: true, ...req }, { premium: true }, site, profile);
  return r.variants;
};
const key = (s) => `${s.layout}|${s.background.effect}|${s.typography}`;
const unusual = (s) => UNCONVENTIONAL.has(s.format) || s.orientation === "portrait";
const site = (brand, o = {}) => ({
  url: "https://brand.example/", siteName: "Brand", title: "Brand", description: "Tools for teams.", icons: [], text: "", emails: [], phones: [], socials: [],
  colors: [brand.primary, brand.secondary].filter(Boolean), fonts: [], scheme: "light", ...o, brand,
});

const PEOPLE = {
  accountant: { description: "Chartered accountant, tax and audit. Conservative.", content: { name: "Ravi Patel", title: "Chartered Accountant", company: "Patel & Associates", email: "ravi@example.com", phone: "+91 22 4005 1100" } },
  lawyer: { description: "Family law attorney.", content: { name: "Margaret O'Connell", title: "Attorney at Law", company: "O'Connell & Reed LLP", email: "m@example.com", phone: "+1 617 555 0143", address: "88 Beacon Street, Suite 400, Boston, MA 02108" } },
  long: { description: "Structural engineering consultancy", content: { name: "Venkatanarasimha Raghunathan Iyer", title: "Principal Structural Engineer & Partner", company: "Raghunathan Consulting Engineers Pvt Ltd", email: "venkatanarasimha.iyer@raghunathan-consulting.example", phone: "+91 44 2811 0000", website: "raghunathan-consulting.example", address: "14 Cathedral Road, Gopalapuram, Chennai 600086" } },
  photographer: { description: "Wedding photographer, elegant", content: { name: "Priya Sharma", title: "Photographer", email: "p@example.com" } },
  dj: { description: "Techno DJ, dark and energetic", content: { name: "KASIA V", title: "DJ" } },
  bare: { content: { name: "Sam Lee" } },
};
const SEEDS = [1, 2, 3, 7, 21, 99];

describe("offline designs", () => {
  test("the same seed gives the same cards", async () => {
    for (const p of Object.values(PEOPLE)) assert.deepEqual(await make({ ...p, seed: 5 }), await make({ ...p, seed: 5 }));
  });

  test("three different valid cards, all text fits, at most one unusual shape", async () => {
    for (const [who, p] of Object.entries(PEOPLE)) for (const seed of SEEDS) {
      const specs = (await make({ ...p, seed })).map((v) => v.spec);
      assert.equal(specs.length, 3);
      assert.equal(new Set(specs.map((s) => s.layout)).size, 3, `${who} ${seed}: layouts repeat`);
      assert.ok(specs.filter(unusual).length <= 1, `${who} ${seed}: too many unusual shapes`);
      for (const s of specs) {
        assert.ok(CardSpecSchema.safeParse(s).success);
        assert.ok(planFront(s).fits, `${who} ${seed}: ${s.layout}/${s.format} does not fit`);
        assert.ok(contrast(s.palette.ink, s.palette.background) >= 4.5);
        assert.ok(contrast(s.palette.muted, s.palette.background) >= 4.4);
      }
    }
  });

  test("conservative trades never get neon, loud full colour or playful shapes", async () => {
    for (const who of ["accountant", "lawyer"]) for (const seed of SEEDS) for (const { spec: s } of await make({ ...PEOPLE[who], seed })) {
      for (const c of [s.palette.background, s.palette.accent]) assert.ok(!isNeon(c), `${who}: neon ${c}`);
      const { s: sat, l } = hexToHsl(s.palette.background);
      assert.ok(sat < 0.45 || l < 0.2 || l > 0.85, `${who}: loud background ${s.palette.background}`);
      assert.ok(!["ticket", "circle", "pill", "square"].includes(s.format));
      assert.ok(!["avant", "futurist"].includes(s.typography));
    }
  });

  test("avoid gives a fresh set, three times over", async () => {
    for (const p of Object.values(PEOPLE)) {
      let avoid = [];
      for (let i = 0; i < 3; i++) {
        const keys = (await make({ ...p, avoid })).map((v) => key(v.spec));
        assert.deepEqual(keys.filter((k) => avoid.includes(k)), []);
        avoid = [...avoid, ...keys];
      }
    }
  });

  test("the user's own format, texture and type always win", async () => {
    for (const { spec: s } of await make({ ...PEOPLE.accountant, preferences: { format: "circle", effect: "marble", typography: "luxe" } })) {
      assert.deepEqual([s.format, s.background.effect, s.typography], ["circle", "marble", "luxe"]);
    }
  });

  test("trades are matched on whole words, and negated moods do not count", () => {
    assert.notEqual(readBrief({ description: "Smart career coach" }, null).field.id, "creative"); // "art" in "smart"
    assert.equal(readBrief({ description: "Warm, not playful" }, null).vibe.bold, false);
  });
});

describe("website themes", () => {
  const mesh = { kind: "mesh", base: "#ededed", colors: ["#f26bf2", "#a8cbed", "#f2c7b9"], confidence: 0.9 };

  test("a sure backdrop is used, an unsure one is ignored", async () => {
    const brand = { background: "#ededed", text: "#2b2b2b", primary: "#6755e6" };
    const [first] = await make(PEOPLE.photographer, site({ ...brand, backdrop: mesh }));
    assert.equal(first.spec.background.effect, "mesh");
    assert.equal(first.spec.background.colors.length, 3);
    assert.equal(siteTheme(site({ ...brand, backdrop: { ...mesh, confidence: 0.3 } }), readBrief({}, null)).backdrop, null);
  });

  test("a backdrop picture is on at most one card", async () => {
    const s = site({ background: "#fbf7f0", primary: "#8a4b2d", backdrop: { ...mesh, kind: "image", imageUrl: "/api/files/hotelphoto000000" } });
    for (const seed of SEEDS) assert.equal((await make({ ...PEOPLE.bare, seed }, s)).filter((v) => v.spec.background.effect === "image").length, 1);
  });

  test("black-and-white brands and pages painted in the brand colour get no foreign colour", async () => {
    for (const { spec: s } of await make(PEOPLE.bare, site({ background: "#ffffff", text: "#000000", primary: "#000000" }))) assert.ok(hexToHsl(s.palette.background).s < 0.12, s.palette.background);
    const painted = await make(PEOPLE.bare, site({ background: "#1d4ed8", text: "#ffffff", primary: "#1d4ed8" }));
    for (const { spec: s } of painted) {
      const { h, s: sat, l } = hexToHsl(s.palette.background);
      assert.ok(sat < 0.15 || l > 0.9 || Math.abs(h - 224) < 20, s.palette.background);
    }
    assert.equal(new Set(painted.map((v) => v.spec.palette.background)).size, 3);
  });

  test("a logo is only shown where it can be read", async () => {
    const url = "/api/files/logo000000000000";
    for (const logoTone of ["light", "dark", "color"]) for (const logoOpaque of [false, true]) for (const seed of SEEDS) {
      const s = site({ background: "#ffffff", text: "#17171a", primary: "#f26522", secondary: "#00377b", logoTone, logoOpaque });
      const cards = await make({ ...PEOPLE.accountant, seed, website: s.url }, s, url);
      for (const { spec } of cards) if (spec.content.logoUrl) assert.ok(logoReads({ tone: logoTone, opaque: logoOpaque, own: false, color: "#f26522" }, logoSurface(spec)), `${logoTone} ${logoOpaque} on ${logoSurface(spec)}`);
      if (!logoOpaque) assert.ok(cards.some((v) => v.spec.content.logoUrl), `${logoTone}: the logo is on no card`);
    }
  });
});

describe("a website that moves", () => {
  const LOGO = "/api/files/logo000000000000";
  const move = (family, colors) => ({ family, speed: 1, density: 0.5, scale: 1, direction: 90, seed: 5, colors });
  const SITES = {
    streams: { background: "#ededed", text: "#2b2b2b", primary: "#6755e6", backdrop: { kind: "image", imageUrl: "/api/files/backdrop00000000", base: "#ededed", colors: ["#f26bf2", "#a8cbed"], confidence: 0.9, motion: move("streams", ["#6755e6"]) } },
    strokes: { background: "#0b0c11", text: "#efe9dd", primary: "#e0cf9c", backdrop: { kind: "solid", base: "#0b0c11", colors: [], confidence: 0.95, motion: move("strokes", ["#111a2e", "#365c97", "#f1e3b2"]) } },
    ribbons: { background: "#ffffff", text: "#0a2540", primary: "#533afd", backdrop: { kind: "mesh", base: "#ffffff", colors: ["#ffcb8a", "#fec3f2"], confidence: 0.7, motion: move("ribbons", ["#c7c8fb", "#ff9615"]) } },
  };
  const person = { content: { name: "Maya Iyer", title: "Product Lead", company: "Brand", email: "maya@example.com", phone: "+91 98300 11223" } };
  const moving = (cards) => cards.filter((v) => v.spec.background.motion);

  /** An AI provider that answers every request with the same text. */
  async function withModel(answer, work) {
    const server = createServer((_, res) => res.setHeader("content-type", "application/json").end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] })));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    try {
      return await work({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: "test", vision: false });
    } finally {
      server.close();
    }
  }
  const generate = (req, s, llm) => designCards({ mode: "standard", variants: 3, seed: 1, ...person, ...req }, { premium: true, llm }, s, { website: s.url, logoUrl: LOGO, colors: { palette: [] }, fonts: { all: [] } });

  test("exactly one card moves, the one in the site's own colours, with the logo", async () => {
    for (const [family, brand] of Object.entries(SITES)) for (const seed of SEEDS) {
      const cards = await make({ ...person, seed }, site(brand), LOGO), [card, ...more] = moving(cards);
      assert.ok(card && !more.length, `${family} ${seed}: ${moving(cards).length} moving`);
      assert.equal(card.spec.background.motion.family, family);
      assert.equal(card.spec.background.motion.off, undefined);
      assert.equal(card.spec.content.logoUrl, LOGO);
      assert.equal(card.spec.motif, undefined, "a drawing would lie on the movement");
      const { parts, geo } = placeFront(card.spec);
      if (!geo.portrait) for (const p of parts) assert.ok(p.box.x + p.box.w < geo.wMm * 0.72, `${family} ${seed} ${card.spec.layout}: ${p.lines.join()} covers the scene`);
      assert.ok(contrast(card.spec.palette.background, brand.background) < 1.3, card.spec.palette.background);
      assert.ok(contrast(card.spec.palette.ink, card.spec.palette.background) >= 7);
    }
  });
  test("the same with an AI model, whatever it wishes for", async () => {
    for (const wishes of [[{ recipe: "swiss", tone: "dark" }, { recipe: "poster", tone: "bold" }, { recipe: "noir", tone: "dark" }], [{ background: { motion: move("blobs") } }], []])
      for (const [family, brand] of Object.entries(SITES)) {
        const r = await withModel({ variants: wishes }, (llm) => generate({}, site(brand), llm));
        assert.equal(moving(r.variants).length, 1, `${family}: ${JSON.stringify(wishes)}`);
        assert.equal(moving(r.variants)[0].spec.content.logoUrl, LOGO);
        if (wishes.length === 3) assert.equal(r.source, "llm");
      }
  });
  test("asking for a still card, or for another effect, switches the movement off", async () => {
    for (const req of [{ preferences: { animated: false } }, { preferences: { effect: "marble" } }, { mode: "custom", customPrompt: "marble background" }]) {
      const cards = moving(await make({ ...person, ...req }, site(SITES.strokes), LOGO));
      assert.ok(cards.every(({ spec }) => spec.background.motion.off === true), JSON.stringify(req));
    }
  });
  test("an unsure reading of the site moves nothing", async () => {
    const unsure = { ...SITES.streams, backdrop: { ...SITES.streams.backdrop, confidence: 0.45 } };
    for (const seed of SEEDS) assert.equal(moving(await make({ ...person, seed }, site(unsure), LOGO)).length, 0);
  });
});

describe("AI answers", () => {
  test("sloppy answers are read, junk is dropped", () => {
    assert.equal(readWishes({ variants: { 1: { recipe: "swiss" }, 2: { recipe: 7 } } }).length, 2);
    for (const junk of [null, 3, "x", [], {}, { variants: "no" }]) assert.doesNotThrow(() => readWishes(junk));
  });

  const lines = (model, req = {}, s = null) => mergeContent(model, req, buildContentPolicy(req, s)).tagline;
  test("the model writes no tagline; the user's own and the site's short slogan are printed", () => {
    const s = (title) => ({ ...site({ primary: "#6755e6" }), title });
    for (const t of ["Trusted since 1923", "Rooms shaped with care", "Bridges and tunnels, built to last"]) assert.equal(lines({ name: "Ada Lin", tagline: t }, { description: "Bridges and tunnels" }), undefined);
    assert.equal(lines({ tagline: "Something else" }, { content: { name: "Ada Lin", tagline: "Get more done" } }, s("Brand | Tools that last")), "Get more done");
    assert.equal(lines({ tagline: "Something else" }, {}, s("Brand | Tools that last")), "Tools that last");
    for (const title of ["Brand", "Home | Brand", "Brand | The best cheap tools online", "Brand | Tools, seals, pumps and valves"]) assert.equal(lines({}, {}, s(title)), undefined, title);
  });

  test("video links are no profiles, but a link the person typed stays", () => {
    const video = { platform: "youtube", url: "https://youtu.be/abc123xyz00" }, page = { platform: "github", url: "https://github.com/brand" };
    const s = { ...site({ primary: "#6755e6" }), socials: [video, page] };
    assert.deepEqual(mergeContent({}, {}, buildContentPolicy({}, s)).socials.map((x) => x.platform), ["github"]);
    const req = { content: { name: "Ada Lin", socials: [video] } };
    assert.deepEqual(mergeContent({}, req, buildContentPolicy(req, s)).socials.map((x) => x.url), [video.url]);
  });
});

test("the last gate repairs low contrast and text that does not fit", () => {
  const out = enforceDesignRules({ ...DEFAULT_SPEC, format: "slim", layout: "monogram", content: { ...PEOPLE.long.content, socials: [] }, palette: { ...DEFAULT_SPEC.palette, background: "#ffffff", ink: "#dddddd", muted: "#eeeeee" } }, {});
  assert.ok(contrast(out.palette.ink, "#ffffff") >= 7);
  assert.ok(contrast(out.palette.muted, "#ffffff") >= 4.5);
  assert.ok(planFront(out).fits);
});

test("gradient colours: hex only, at most five", () => {
  const bg = (colors) => CardSpecSchema.safeParse({ ...DEFAULT_SPEC, background: { effect: "mesh", intensity: 0.5, colors } }).success;
  assert.ok(bg(["#ffffff", "#000000"]));
  assert.ok(!bg(["url(x)"]));
  assert.ok(!bg(Array(6).fill("#ffffff")));
});

describe("measured rules", () => {
  const LOGO = "/api/files/logo000000000000";
  const mark = (ratio, mono) => ({ url: LOGO, box: [0, 0, 1, 1], ratio, ...(mono ? { mono } : {}) });
  const facts = (ratio, mono, look = {}) => ({ mark: mark(ratio, mono), look: { tone: "dark", opaque: false, colors: [mono ?? "#cc2211"], ...look } });
  const content = { name: "Arjun Mehta", title: "Export Manager", company: "Brand", email: "arjun@example.com", phone: "+91 33 4000 1200", socials: [], logoUrl: LOGO };
  const brandSite = site({ background: "#ffffff", text: "#17171a", primary: "#f26522", secondary: "#00377b" }, { colors: ["#f26522", "#00377b", "#ed1c24", "#ff00aa"] });
  const set = (f, seed = 1, wishes = [], s = brandSite) => designSet(designContext({ mode: "standard", seed, content }, s, content, true, f), 3, wishes);

  test("type never goes below 7 pt for contacts and 6.5 pt for the title", async () => {
    assert.ok(MIN_TEXT_MM >= 7 * 0.3528 - 0.01 && MIN_ROLE_MM >= 6.5 * 0.3528 - 0.01);
    for (const p of Object.values(PEOPLE)) for (const seed of SEEDS) for (const { spec } of await make({ ...p, seed })) {
      const plan = planFront(spec);
      assert.ok(plan.contactSize >= MIN_TEXT_MM - 1e-6 && plan.roleSize >= MIN_ROLE_MM - 1e-6, `${spec.layout}/${spec.format}`);
    }
  });

  test("large initials stay 5 mm from the edge and clear of the text", () => {
    for (const name of ["Priya Sharma", "Will Morris", "Mona Wagner"]) for (const typography of ["luxe", "swiss", "avant", "futurist"]) for (const [format, orientation] of [["credit", "landscape"], ["credit", "portrait"], ["square", "portrait"], ["slim", "landscape"]]) {
      const spec = { ...DEFAULT_SPEC, layout: "monogram", format, orientation, typography, content: { name, title: "Photographer", email: "p@example.com", socials: [] } };
      const geo = cardGeometry(spec), plan = planFront(spec, geo);
      const w = textWidth(plan.initials, { font: getTypography(typography).display, size: plan.heroSize, tracking: -0.03 });
      if (plan.landscape) assert.ok(w <= geo.wMm * 0.44 - 5.1, `${name} ${typography} ${format}: ${w}`);
      else assert.ok(w <= geo.wMm - 10.9);
    }
  });

  test("initials skip titles and never read as a word", () => {
    assert.equal(monogram("Dr. Elena Rossi"), "ER");
    assert.equal(monogram("Prof. Dr. Jana Weiß, PhD"), "JW");
    assert.equal(monogram("Dott.ssa Carla Bianchi"), "CB");
    assert.equal(monogram("Nova Okafor", "Nova Motion"), "NM");
    assert.equal(monogram("Nova Okafor"), "");
    assert.equal(monogram("Ida Nord", "The Lantern Company Ltd"), "LC");
  });

  test("minor site colours never fill a card or panel, whatever the model asks", () => {
    for (const seed of SEEDS) for (const brand of ["#ed1c24", "#ff00aa", "#00ff00"]) {
      const cards = set(facts(2.5, "#ffffff"), seed, [{ tone: "light", brand }, { tone: "dark", brand }, { tone: "bold", brand, name: "Bold Red" }]);
      for (const c of cards) for (const hex of [c.basePalette.background, ...(["split", "sidebar", "band"].includes(c.spec.layout) ? [c.basePalette.accent] : [])]) {
        const { h, s, l } = hexToHsl(hex);
        assert.ok(s < 0.2 || l > 0.93 || Math.abs(h - 19) < 9 || Math.abs(h - 213) < 14, `${brand} became ${hex}`);
      }
      assert.notEqual(cards[2].name, "Bold Red");
    }
  });

  test("a real logo is on every card when it can be recoloured, and three layouts differ", () => {
    for (const seed of SEEDS) for (const ratio of [1, 2.5, 4.5]) {
      const cards = set(facts(ratio, "#111111"), seed);
      assert.ok(cards.every((c) => !c.dropLogo));
      assert.equal(new Set(cards.map((c) => c.spec.layout)).size, 3);
    }
    // Several colours: never repainted, so it must be readable as it is.
    for (const seed of SEEDS) for (const c of set(facts(2.5, undefined, { tone: "color" }), seed)) assert.ok(c.dropLogo || logoReads({ tone: "color", own: false, color: "#cc2211" }, logoSurface({ layout: c.spec.layout, palette: c.basePalette })));
  });

  test("a wide wordmark gets 18 mm or another layout", () => {
    assert.equal(logoBox(5, 60, 9, 8), null);
    assert.ok(logoBox(5, 60, 40, 8).w >= MIN_WORDMARK_MM);
    const spec = (layout) => ({ ...DEFAULT_SPEC, layout, content: { ...content, logoMark: mark(5, "#111111") } });
    assert.equal(planFront(spec("sidebar")).fits, false);
    for (const layout of ["classic", "stacked", "ledger", "centered", "split"]) assert.ok(planFront(spec(layout)).logo.w >= MIN_WORDMARK_MM - 0.1, layout);
  });

  test("a stale logo measurement is ignored", () => {
    const s = { ...DEFAULT_SPEC, layout: "classic", content: { ...content, logoMark: { ...mark(9), url: "/api/files/another000000000" } } };
    assert.notEqual(planFront(s).logo.w / planFront(s).logo.h, 9);
  });

  test("a long email stays on one line while any design can hold it", async () => {
    for (const seed of SEEDS) for (const { spec } of await make({ ...PEOPLE.long, seed })) assert.equal(planFront(spec).broken, false, `${seed}: ${spec.layout}/${spec.format}`);
  });

  test("initials are nobody else's mark, and a firm is abbreviated whole or not at all", () => {
    assert.equal(monogram("Lena Vogel", "Ember Hill Roasters"), "EHR");
    assert.equal(monogram("Lena Vogel"), "");
    assert.equal(monogram("Ines Tavares", "Institute of Marine Research"), "IMR");
    assert.equal(monogram("Ines Tavares", "Northern Institute of Marine Research"), "");
    assert.equal(monogram("Priya Sharma", "Priya Sharma Studio"), "");
  });

  test("a company's logo is never replaced by large personal initials", () => {
    for (const layout of ["monogram", "split", "badge"]) assert.equal(planFront({ ...DEFAULT_SPEC, layout, content: { ...content, logoMark: mark(1, "#111111") } }).hero, "logo", layout);
  });

  test("the subject of the brief picks drawing and colours, and trades avoid what does not suit them", async () => {
    const reef = { description: "I study how reefs recover after bleaching", content: { name: "Ana Reis", title: "Researcher", email: "ana@example.com" } };
    assert.equal(motifsFor(readBrief(reef, null))[0], "coral");
    const teacher = { description: "Preschool teacher, ages three to five", content: { name: "Ana Reis", title: "Preschool Teacher", email: "ana@example.com" } };
    const taste = tasteOf(readBrief(teacher, null).field);
    assert.equal(readBrief({ description: "Preschool teacher and children's book illustrator", content: { title: "Teacher & Illustrator" } }, null).field.id, "children");
    for (const seed of SEEDS) for (const { spec } of await make({ ...teacher, seed })) {
      assert.ok(!taste.notFaces.includes(spec.typography), spec.typography);
      assert.ok(!["marble", "titanium", "aurora"].includes(spec.background.effect), spec.background.effect);
    }
  });

  test("the number leads for trades people call in a hurry, and only for them", async () => {
    const plumber = { description: "Plumbing and heating, 24 hour callouts", content: { name: "Dave Collins", title: "Plumber", company: "Collins Heating", email: "dave@example.com", phone: "+44 7700 900123" } };
    for (const seed of SEEDS) for (const { spec } of await make({ ...plumber, seed })) {
      const plan = planFront(spec);
      assert.equal(plan.contacts[0], "+44 7700 900123");
      assert.ok(plan.lead.size > plan.contactSize && plan.lead.size > plan.roleSize && plan.lead.size < plan.name, `${spec.layout}/${spec.format}`);
    }
    for (const { spec } of await make(PEOPLE.accountant)) assert.equal(planFront(spec).lead, null);
  });

  test("a black-and-white dark site keeps its logo and gets no invented colour", () => {
    const dark = site({ background: "#161616", text: "#ffffff", primary: "#ffffff" }, { scheme: "dark", colors: ["#ffffff"] });
    for (const seed of SEEDS) for (const c of set(facts(4, "#000000"), seed, [], dark)) {
      assert.equal(c.dropLogo, false);
      for (const hex of [c.basePalette.background, c.basePalette.accent]) assert.ok(hexToHsl(hex).s < 0.12, hex);
    }
  });

  test("a site read without colours still gives three readable cards", () => {
    for (const brand of [{ primary: "#0a6b5e" }, { logoTone: "dark" }, {}]) {
      const cards = set(null, 1, [], site(brand));
      assert.equal(cards.length, 3);
      for (const c of cards) assert.ok(contrast(c.basePalette.ink, c.basePalette.background) >= 4.5);
    }
  });

  test("a logo's own margin, symbol and sharpness are measured from the picture", async () => {
    process.env.POCKET_CARDS_DATA_DIR = await mkdtemp(path.join(tmpdir(), "pocket-cards-logo-"));
    const box = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#111"/>`;
    const measure = async (back, art) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">${back}${art}</svg>`;
      return (await measureLogo((await saveImageBuffer("test", await sharp(Buffer.from(svg)).png().toBuffer())).url)).mark;
    };
    const disc = '<circle cx="100" cy="80" r="40" fill="#111"/>', word = [40, 60, 80, 100, 120, 140].map((x) => box(x, 135, 12, 15)).join("");
    const boxed = await measure('<rect width="200" height="200" fill="#fff"/>', disc);
    assert.deepEqual([boxed.boxed, ...boxed.box], [true, 0, 0, 1, 1]);
    const loose = await measure("", disc + word);
    assert.equal(loose.mono, "#111111");
    assert.ok(loose.box[2] < 0.7 && loose.emblem && loose.emblem[3] < 0.45 && loose.lettering > 0.1);
    assert.ok(Math.abs(loose.pixels - 80) <= 2, `${loose.pixels}`);
  });
});

describe("drawings and marks", () => {
  test("a drawing ends at the card's edge, at a panel's edge or whole inside its area", async () => {
    const { Motif } = await import("@/components/card/motifs");
    const { MOTIF_IDS } = await import("@/lib/generator/schema");
    // These cover their whole area by design.
    const full = new Set(["tiles", "weave", "dots", "pixels", "logo"]);
    const areas = [{ w: 25, h: 28 }, { w: 33, h: 40 }, { w: 46, h: 51 }].map((a) => ({ ...a, l: false, t: true })).concat([{ w: 29, h: 34, l: false, t: false }, { w: 42, h: 28, l: false, t: false }]);
    const P = 2, K = 8;
    for (const id of MOTIF_IDS.filter((x) => !full.has(x))) for (const f of areas) {
      const svg = renderToStaticMarkup(createElement(Motif, { id, ...f, a: "#000000", b: "#000000", g: "#ffffff", d: "#ffffff" }))
        .replace(/^<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-P} ${-P} ${f.w + 2 * P} ${f.h + 2 * P}" width="${(f.w + 2 * P) * K}" height="${(f.h + 2 * P) * K}">`);
      const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let left = info.width, top = info.height;
      for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 60) { left = Math.min(left, x); top = Math.min(top, y); }
      assert.ok(left >= P * K - 1, `${id} ${f.w}x${f.h}: cut on the text side`);
      if (!f.t) assert.ok(top >= P * K - 1, `${id} ${f.w}x${f.h}: cut under the text above it`);
    }
  });

  test("a logo known by its colours stays whole when it is large, a shadow is noticed", async () => {
    process.env.POCKET_CARDS_DATA_DIR = await mkdtemp(path.join(tmpdir(), "pocket-cards-mark-"));
    const measure = async (art) => measureLogo((await saveImageBuffer("test", await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">${art}</svg>`)).png().toBuffer())).url);
    const quarters = [["#f24e1e", 40, 40], ["#a259ff", 100, 40], ["#1abcfe", 40, 100], ["#0acf83", 100, 100]].map(([c, x, y]) => `<rect x="${x}" y="${y}" width="60" height="60" fill="${c}"/>`).join("");
    const many = await measure(quarters);
    assert.equal(many.many, true);
    assert.equal(many.mark.whole, true);
    const one = await measure('<rect x="40" y="40" width="120" height="120" fill="#f26522"/>');
    assert.equal(one.many, false);
    assert.ok(!one.mark.whole);
  });
});

describe("round four rules", () => {
  const many = { url: "https://colours.example/", siteName: undefined, title: "Colours: design together", description: "Design tool.", icons: [], text: "", emails: [], phones: [], socials: [], colors: ["#f24e1e", "#a259ff", "#1abcfe"], fonts: [], scheme: "light", brand: { background: "#ffffff", text: "#000000", primary: "#f24e1e", palette: ["#f24e1e", "#a259ff", "#1abcfe", "#0acf83"] } };

  test("a site without logo or site name still gives a company name, and no initials in its place", async () => {
    for (const s of [{ ...many, title: "Colours: design together" }, { ...many, title: "" }]) for (const seed of SEEDS) for (const { spec } of await make({ content: { name: "Will Turner", title: "Manager", email: "w@example.com" }, seed }, s)) {
      assert.ok(/colours/i.test(spec.content.company ?? ""), `company: ${spec.content.company}`);
      assert.ok(!["monogram", "badge"].includes(spec.layout), spec.layout);
    }
  });

  test("a logo of many colours gets neutral grounds, not one of its colours", () => {
    const brief = readBrief({}, many);
    for (const c of [siteTheme(many, brief, true)]) {
      assert.equal(c.primary, null);
      assert.ok(hexToHsl(c.base).s < 0.2 || hexToHsl(c.base).l > 0.9);
    }
  });

  test("a coloured symbol that would vanish on the brand's colour stands there in one light tone", () => {
    const url = "/api/files/logo000000000000", content = { name: "Rahul Das", title: "Founder", company: "Brand", email: "r@example.com", socials: [], logoUrl: url };
    const s = site({ background: "#f3ede2", text: "#1c1915", primary: "#d9481e" });
    const facts = (outline) => ({ mark: { url, box: [0, 0, 1, 1], ratio: 1 }, look: { tone: "dark", opaque: false, colors: ["#d9481e", "#1c1915"] }, many: false, darkPart: true, outline });
    const flat = (outline) => SEEDS.flatMap((seed) => designSet(designContext({ mode: "standard", seed, content }, s, content, true, facts(outline)), 3)).filter((v) => v.flatLogo);
    assert.ok(flat(true).length);
    for (const v of flat(true)) assert.ok(v.spec.layout === "monogram" && !v.dropLogo);
    // A filled tile in one colour is only a square.
    assert.equal(flat(false).length, 0);
  });

  test("different trades get different drawings", () => {
    const first = (description) => motifsFor(readBrief({ description }, null))[0];
    const all = ["Sourdough bakery", "Family winery", "Electrician", "Veterinary surgeon", "Classic car restoration", "Yoga teacher by the sea", "Indie game developer, pixel art", "Coffee roaster"].map(first);
    assert.equal(new Set(all).size, all.length, all.join(" "));
  });

  test("words from moods and idioms never pick a trade; the job title does", () => {
    // title | description with a trap | field | first drawing
    const people = [
      ["Personal Trainer", "Strength and boxing for busy parents. High energy.", "fitness", "kettlebell"],
      ["Violinist", "Chamber music, concerts and weddings.", "acoustic", "violin"],
      ["Pianist", "Jazz standards for hotel bars.", "acoustic", "waveform"],
      ["DJ", "Techno sets, club nights.", "events", "vinyl"],
      ["Barber", "Old school shop, fresh fades, clean lines.", "barber", "pole"],
      ["Private Chef", "Farm to table cooking, herbs from the garden.", "food", "plate"],
      ["Life Coach", "Find your spark and bridge the gap to a new career.", "education", "shapes"],
      ["Energy Healer", "Reiki. Light, calm and grounded.", "health", "petals"],
      ["Recruiter", "We build strong pipelines and vet every candidate.", "business", "quarter"],
      ["Management Consultant", "Tailored solutions that power growth.", "business", "quarter"],
      ["Marketing Consultant", "Game-changing campaigns for restaurants.", "business", "quarter"],
      ["Translator", "A bridge between languages.", "business", "quarter"],
      ["General Counsel", "Building strong foundations for growing companies.", "legal-finance", "engraving"],
      ["Lawyer", "Intellectual property for farms and game studios.", "legal-finance", "engraving"],
      ["Physiotherapist", "Back in the game after sports injuries.", "health", "ripple"],
      ["Biologist", "Cells and how they use energy.", "science", "dots"],
      ["Furniture Restorer", "Antiques brought back to life.", "architecture", "arches"],
      ["Sales Manager", "Surface coatings for industry.", "business", "quarter"],
      ["Operations Manager", "Orchestrating auditorium bookings, catering to every need.", "business", "quarter"],
      ["Founder", "Clean, fresh ideas with deep roots and a spark of power.", "business", "quarter"],
      // The same words where they do name the trade.
      ["Founder", "Solar panels and rewiring.", "engineering", "plug"],
      ["Founder", "Bridge engineers for old viaducts.", "engineering", "viaduct"],
      ["Founder", "Indie game studio, pixel art.", "business", "sprites"],
    ];
    for (const [title, description, field, drawing] of people) {
      const brief = readBrief({ description, content: { title } }, null);
      assert.deepEqual([brief.field.id, motifsFor(brief)[0]], [field, drawing], `${title}: ${description}`);
    }
    // A surname in the company name is no trade.
    assert.equal(readBrief({ description: "Wills and trusts.", content: { title: "Attorney", company: "Miller & Baker LLP" } }, null).field.id, "legal-finance");
  });

  test("the AI set shows a drawing and compositions the instant set does not have", () => {
    const req = { mode: "standard", seed: 4, description: "Sourdough bakery and cake maker", content: { name: "Agnes Kowalska", title: "Baker", company: "Crumb & Crust", email: "a@example.com", phone: "+48 600 100 200" } };
    const ctx = designContext(req, null, mergeContent({}, req, buildContentPolicy(req, null)), false, null);
    const instant = designSet(ctx, 3);
    const shown = instant.map((v) => v.motif).filter(Boolean);
    const second = designSet(ctx, 3, readWishes({ variants: [{ idea: "drawing", graphic: shown[0], others: ["sunrise"], name: "Oven" }, { idea: "lettering", name: "Name" }, { idea: "colour", name: "Crust" }] }), instant);
    assert.equal(second.length, 3);
    const drawn = second.map((v) => v.motif).filter(Boolean);
    assert.deepEqual(drawn, ["sunrise"]);
    const k = (v) => key(v.spec);
    assert.ok(!second.some((v) => instant.map(k).includes(k(v))));
  });

  test("odd ideas from a model are read or ignored, never fatal", () => {
    const wishes = readWishes({ variants: [{ idea: 7, graphic: ["x"], others: { a: 1 } }, { idea: "Drawing!", graphic: "dragon", others: "gem, fan" }, { idea: "", others: [null, 3, "x".repeat(5000)] }, null, "text"] });
    assert.equal(wishes.length, 3);
    assert.deepEqual(wishes[1].others, ["gem", "fan"]);
    const req = { mode: "standard", seed: 1, content: { name: "Clara Benoit", title: "Goldsmith" } };
    assert.equal(designSet(designContext(req, null, mergeContent({}, req, buildContentPolicy(req, null)), false, null), 3, wishes, []).length, 3);
  });

  test("the name leads, and a very long address moves to a card that holds it on one line", async () => {
    const long = { description: "Tunnel ventilation", content: { name: "Konstantinos Papadimitriou", title: "Engineer", company: "Papadimitriou Tunnel Services", email: "konstantinos.papadimitriou@papadimitriou-tunnels.example", phone: "+30 210 555 0133" } };
    for (const p of [long, ...Object.values(PEOPLE)]) for (const seed of SEEDS) for (const { spec } of await make({ ...p, seed })) {
      const plan = planFront(spec);
      assert.equal(plan.broken, false, `${p.content.name} ${seed} ${spec.layout}`);
      assert.ok(plan.name >= plan.contactSize * 1.8 - 0.01, `${p.content.name} ${seed} ${spec.layout}: ${plan.name} to ${plan.contactSize}`);
    }
  });

  test("the cut-off company name is large, inside the card's width and never the person's own name", () => {
    const base = { ...DEFAULT_SPEC, layout: "marquee", content: { ...DEFAULT_SPEC.content, name: "Giulia Ferrante", company: "Casa Marea", logoUrl: undefined } };
    const plan = planFront(base);
    assert.ok(plan.word && plan.word.size >= 13);
    assert.ok(!planFront({ ...base, content: { ...base.content, company: "Cantina Ferrante" } }).word);
  });
});
