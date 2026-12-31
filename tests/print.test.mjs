// The print-friendly version keeps its promises for every kind of card. Run: node --import ./tests/ts-loader.mjs --test tests/print.test.mjs
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";

const load = (m) => import(`@/${m}`);
let print, catalog, color, ink, art, fit, schema, face;
before(async () => {
  [print, catalog, color, ink, art, fit, schema, face] = await Promise.all(["lib/print-spec", "lib/catalog", "lib/client/color", "lib/logo-ink", "lib/print-art", "components/card/fit", "lib/generator/schema", "components/print/PrintFace"].map(load));
});

const PALETTES = [
  { background: "#ffffff", surface: "#eeeeee", ink: "#111111", muted: "#666666", accent: "#3355ff" },
  { background: "#0b0c11", surface: "#14161d", ink: "#efe9dd", muted: "#8a867c", accent: "#e0cf9c" },
  { background: "#c6480c", surface: "#a03a08", ink: "#ffffff", muted: "#ffe0d0", accent: "#ffffff" },
  { background: "#ffd23f", surface: "#ffe58a", ink: "#1c1606", muted: "#5a4a10", accent: "#1c1606" },
  { background: "#888888", surface: "#999999", ink: "#ffffff", muted: "#eeeeee", accent: "#777777" },
  { background: "#2a2835", surface: "#333333", ink: "#ededed", muted: "#aaaaaa", accent: "#ededed", accent2: "#ff5500" },
];
const SHORT = { name: "Mira Holt", title: "Studio Lead", company: "Elves", email: "mira@elves.studio", phone: "+44 20 7946 0958", website: "https://elves.studio", socials: [] };
const LONG = { name: "Maximiliana Featherstonehaugh-Vandermeer", title: "Senior Vice President of International Partnerships", company: "Northumberland Industrial Holdings", tagline: "Built to last since 1894", email: "maximiliana.featherstonehaugh@northumberland-industrial.example.com", phone: "+44 20 7946 0958 ext. 4471", website: "https://www.northumberland-industrial.example.com/people", address: "14 Threadneedle Street, London EC2R 8AH, United Kingdom", socials: [{ platform: "x", url: "https://x.com/northumberland" }, { platform: "linkedin", url: "https://linkedin.com/company/northumberland-industrial" }], logoUrl: "/api/files/x" };
const PICK = { path: "M445 508C250 508 0 230 30 100C60 -20 830 -20 860 100C890 230 640 508 445 508Z", viewBox: { w: 889, h: 508 }, artwork: `<defs><linearGradient id="g"/></defs><circle cx="80" cy="90" r="30" fill="url(#g)" opacity="0.9" filter="url(#f)"/>` };
const LAYOUTS = ["classic", "centered", "split", "corner", "stacked", "monogram", "sidebar", "badge"];

const USUAL = { name: "Priyanka Raghunathan", title: "Head of Partnerships", company: "Marigold Studio", tagline: "Design for small makers", email: "priyanka@marigoldstudio.com", phone: "+91 98200 41520", website: "https://marigoldstudio.com", address: "12 Hill Road, Bandra West, Mumbai 400050", socials: [{ platform: "linkedin", url: "https://linkedin.com/in/priyanka-r" }, { platform: "instagram", url: "https://instagram.com/marigold" }], logoUrl: "/api/files/x" };
const MARKS = [
  { url: "/api/files/x", box: [0.1, 0.2, 0.8, 0.6], ratio: 3.4, emblem: [0.1, 0.2, 0.24, 0.6], mono: "#101010", pixels: 200 },
  { url: "/api/files/x", box: [0, 0, 1, 1], ratio: 1.1, pixels: 900 },
  { url: "/api/files/x", box: [0, 0, 1, 1], ratio: 1.2, mono: "#d9481e" },
];
const isLong = (c) => c.name === LONG.name;

/** Cards of the current generator: measured text, every layout, drawings, a leading contact, measured logos. */
function* newCards() {
  let n = 0;
  for (const f of catalog.FORMATS) for (const { id: layout } of catalog.LAYOUTS) for (const orientation of ["landscape", "portrait"]) for (const base of [SHORT, USUAL, LONG]) {
    n++;
    const k = Math.floor(n / 3), logoMark = MARKS[k % 4], lead = [undefined, "phone", "website"][k % 3];
    const { logoUrl, ...plain } = base, content = { ...(k % 2 ? { ...plain, ...(logoUrl && logoMark ? { logoUrl, logoMark } : {}) } : plain), ...(lead ? { lead } : {}) };
    const motif = k % 4 === 3 ? undefined : content.logoMark && k % 3 ? "logo" : schema.MOTIF_IDS[k % (schema.MOTIF_IDS.length - 1)];
    const effect = k % 3 ? "solid" : catalog.EFFECTS[(k * 7) % catalog.EFFECTS.length].id;
    yield { version: 1, format: f.id, orientation, layout, typography: catalog.TYPOGRAPHY[(k * 5) % catalog.TYPOGRAPHY.length].id, palette: PALETTES[(k * 5 + (k >> 2)) % PALETTES.length],
      background: { effect, intensity: 0.5, colors: [], ...(effect === "image" ? { imageUrl: "/api/files/y" } : {}), ...(k % 7 === 0 ? { motion: { family: "strokes", speed: 1, density: 0.5, scale: 1, direction: 90, seed: n } } : {}) },
      animation: "tilt", finish: "matte", ...(f.id === "custom" ? { customShape: PICK } : {}), ...(motif ? { motif, motifSide: k % 2 ? "left" : "right" } : {}), content, back: { enabled: true, style: ["qr", "logo", "text", "pattern"][k % 4], text: "Come and see the workshop" } };
  }
}

function* everyCard() {
  let i = 0;
  for (const f of catalog.FORMATS) for (const layout of LAYOUTS) for (const orientation of ["landscape", "portrait"]) for (const content of [SHORT, LONG]) {
    // Counted per pair of contents, so long and short content meet the same palettes, effects and backs.
    const n = i >> 1, palette = PALETTES[n % PALETTES.length];
    const effect = catalog.EFFECTS[(n * 7) % catalog.EFFECTS.length].id;
    const typography = catalog.TYPOGRAPHY[(n * 3) % catalog.TYPOGRAPHY.length].id;
    const style = ["qr", "logo", "text", "pattern"][(n + (n >> 3)) % 4];
    i++;
    yield { version: 1, format: f.id, orientation, layout, typography, palette, background: { effect, intensity: 0.6, ...(effect === "image" ? { imageUrl: "/api/files/y" } : {}), ...(n % 5 === 0 ? { motion: { family: "strokes", speed: 1, density: 0.5, scale: 1, direction: 90, seed: i } } : {}) }, animation: "tilt", finish: "foil", ...(f.id === "custom" ? { customShape: PICK } : {}), content, back: { enabled: true, style, text: "Come and see the workshop" } };
  }
}
const label = (s, side) => `${s.format} ${s.orientation} ${s.layout} ${s.typography} ${s.background.effect} ${s.palette.background} ${side}`;
const hit = (a, b) => a.x < b.x + b.w - 0.05 && b.x < a.x + a.w - 0.05 && a.y < b.y + b.h - 0.05 && b.y < a.y + a.h - 0.05;

describe("print rules hold for every format, layout, orientation and side", () => {
  let models;
  const each = (fn) => {
    models ??= [...everyCard(), ...newCards()].flatMap((s) => ["front", "back"].map((side) => [print.toPrint(s, side), label(s, side), s, side]));
    for (const m of models) fn(...m);
  };

  test("type is at least 6.5 pt and reads at 7:1 (large marks 4.5:1, a company name 13 mm high 3:1)", () => each((m, l) => {
    for (const t of m.texts) {
      assert.ok(t.size >= 6.5 * print.PT - 0.002, `${l}: ${t.role} ${(t.size / print.PT).toFixed(2)} pt`);
      assert.ok(color.contrast(t.color, t.on) >= (t.role === "word" ? 3 : t.role === "mark" ? 4.5 : 7) - 0.01, `${l}: ${t.role} ${t.color} on ${t.on}`);
    }
  }));
  test("words stay inside the outline and off the edge", () => each((m, l) => {
    const pts = print.flatten(m.outline).map(([x, y]) => [x / 10, y / 10]);
    const inside = (px, py) => { let odd = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ax, ay] = pts[i], [bx, by] = pts[j]; if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) odd = !odd; } return odd; };
    for (const t of m.texts) if (t.role !== "word") for (const [x, y] of [[t.box.x, t.box.y], [t.box.x + t.box.w, t.box.y], [t.box.x, t.box.y + t.box.h], [t.box.x + t.box.w, t.box.y + t.box.h]]) assert.ok(inside(x, y), `${l}: "${t.text}" leaves the card at ${x.toFixed(1)},${y.toFixed(1)}`);
  }));
  test("words never touch each other, a logo or the code", () => each((m, l) => {
    m.texts.forEach((t, i) => {
      for (const o of m.texts.slice(i + 1)) assert.ok(!hit({ ...t.box, y: t.box.y + t.box.h * 0.15, h: t.box.h * 0.7 }, { ...o.box, y: o.box.y + o.box.h * 0.15, h: o.box.h * 0.7 }), `${l}: "${t.text}" over "${o.text}"`);
      for (const im of m.images) if (im.kind !== "photo" || t.role !== "mark") assert.ok(!hit(t.box, im.box), `${l}: "${t.text}" over ${im.kind}`);
      if (m.qr) assert.ok(!hit(t.box, m.qr.box), `${l}: "${t.text}" over the code`);
    });
  }));
  test("no coloured panel or drawing lies behind words on paper", () => each((m, l) => {
    for (const t of m.texts) if (t.on === m.paper) for (const s of m.shapes) if (s.clip) assert.ok(!hit(t.box, s.clip) || t.role === "mark", `${l}: drawing behind "${t.text}"`);
    if (m.drawing) for (const t of m.texts) assert.ok(!hit(t.box, m.drawing.clip), `${l}: drawing behind "${t.text}"`);
  }));
  test("lines are at least 0.2 mm, colours are flat", () => each((m, l) => {
    for (const s of m.shapes) {
      if (s.stroke) assert.ok(s.width >= 0.2, l);
      for (const c of [s.fill, s.stroke]) if (c) assert.match(c, /^#[0-9a-f]{6}$/i, l);
    }
  }));
  const flat = (v) => v.replace(/\s/g, "").toLowerCase();
  const said = (m) => flat(m.texts.map((t) => t.text).join(""));
  /** Every detail a person can fill in, as it is written on the card. */
  const supplied = (c) => [c.name, c.title, c.company, c.tagline, c.email, c.phone, c.website, c.address, ...(c.socials ?? []).map((x) => x.url)].filter(Boolean).map((v) => v.replace(/^https?:\/\/(www\.)?/, ""));
  test("every supplied detail is on the front or the back", () => {
    let full = 0, tight = 0;
    for (const s of [...everyCard(), ...newCards()]) {
      const { front, back, omitted } = print.planPrint(s), all = [said(front), said(back)], l = label(s, "both"), c = s.content;
      if (isLong(c)) full++;
      if (omitted.length) {
        // Ten very long details on the smallest shapes, in wide type: named to the person, and never what a card is for.
        assert.ok(isLong(c) && ["mini", "pill", "custom", ...(s.background.colors ? ["circle"] : [])].includes(s.format), `${l}: left out ${omitted}`);
        for (const v of [c.title, c.company, c.email, c.phone]) assert.ok(!omitted.includes(v), `${l}: left out "${v}"`);
        tight++;
      }
      for (const v of supplied(c)) assert.ok(omitted.includes(v) || all.some((x) => x.includes(flat(v))), `${l}: lost "${v}"`);
      if (c.logoUrl) assert.ok(omitted.includes("logo") || [...front.images, ...back.images].some((i) => i.kind === "logo"), `${l}: lost the logo`);
      if (s.back.style === "text") assert.ok(said(back).includes(flat(s.back.text)), `${l}: lost the back's own text`);
    }
    assert.ok(tight <= full * 0.05, `${tight} of ${full} long cards leave something out`);
  });
  test("ten details of everyday length always fit, whatever the card", () => {
    const usual = USUAL;
    for (const c of [...everyCard(), ...newCards()]) {
      if (!isLong(c.content)) continue;
      const s = { ...c, content: { ...usual, ...(c.content.logoMark ? { logoMark: c.content.logoMark } : {}), ...(c.content.lead ? { lead: c.content.lead } : {}) } }, { front, back, omitted } = print.planPrint(s), l = label(s, "both");
      assert.deepEqual(omitted, [], l);
      for (const v of supplied(usual)) assert.ok([said(front), said(back)].some((x) => x.includes(flat(v))), `${l}: lost "${v}"`);
      for (const v of [usual.name, usual.title, usual.company, usual.email, usual.phone]) assert.ok(said(front).includes(flat(v)), `${l}: "${v}" is not on the front`);
    }
  });
  test("name, title, company, email and phone are on the front of every format but the smallest", () => {
    for (const s of everyCard()) {
      if (s.format === "mini") continue;
      const front = said(print.toPrint(s)), c = s.content;
      for (const v of [c.name, c.title, c.company, c.email, c.phone]) assert.ok(front.includes(flat(v)), `${label(s, "front")}: "${v}" is not on the front`);
    }
  });
  test("a name takes more than two lines only where nothing decorative takes its room", () => each((m, l, s, side) => {
    if (side === "front" && m.texts.filter((t) => t.role === "name").length > 2) assert.ok(!m.texts.some((t) => t.role === "mark"), l);
  }));
  test("what cannot fit anywhere is named, never silently lost", () => {
    const socials = Array.from({ length: 12 }, (_, i) => ({ platform: "other", url: `https://social-network-${i}.example.com/a-really-long-profile-name-${i}` }));
    for (const format of ["mini", "circle", "credit"]) {
      const s = { ...everyCard().next().value, format, content: { ...LONG, title: "t".repeat(100), email: `${"e".repeat(240)}@example.com`, address: "Long Street 1, ".repeat(20).slice(0, 300), socials } };
      const { front, back, omitted } = print.planPrint(s), all = said(front) + "|" + said(back) + "|" + flat(omitted.join("|"));
      for (const v of supplied(s.content)) assert.ok(all.includes(flat(v)), `${format}: silent about "${v.slice(0, 40)}"`);
    }
  });
  test("the code is dark on white, big enough and has a margin", () => each((m, l, s) => {
    if (!m.qr) return;
    assert.ok(m.qr.code.w >= (["mini", "custom"].includes(s.format) ? 12 : 17), `${l}: ${m.qr.code.w.toFixed(1)} mm`);
    assert.ok(m.qr.code.x - m.qr.box.x >= m.qr.code.w * 0.08, l);
  }));
  test("dark cards become light paper with limited solid ink", () => each((m, l) => {
    assert.ok(color.luminance(m.paper) >= 0.6, l);
    assert.ok(print.inkCoverage(m) <= 0.62, `${l}: ${print.inkCoverage(m).toFixed(2)}`);
  }));
  test("a logo stands on a colour the card already showed it on", () => each((m, l, s, side) => {
    if (s.background.colors) return; // measured logos: see "new cards"
    const logo = m.images.find((i) => i.kind === "logo");
    if (!logo || s.format === "custom" || s.format === "circle") return;
    const under = m.shapes.filter((x) => x.fill && !x.clip).map((x) => [x.fill, x.d.match(/^M([-\d.]+) ([-\d.]+)h([\d.]+)v([\d.]+)/)]).filter(([, q]) => q && +q[1] <= logo.box.x && +q[2] <= logo.box.y && +q[1] + +q[3] >= logo.box.x + logo.box.w && +q[2] + +q[4] >= logo.box.y + logo.box.h).at(-1)?.[0] ?? m.paper;
    const blocky = ["split", "sidebar"].includes(s.layout) && !(side === "back" && ["text", "pattern"].includes(s.back.style));
    assert.equal(under, blocky ? s.palette.accent : s.palette.background, l);
  }));
  test("it is a pure function of the card", () => { for (const s of everyCard()) { const before = JSON.stringify(s); assert.deepEqual(print.toPrint(s), print.toPrint(s)); assert.equal(JSON.stringify(s), before); } });
});

describe("new cards keep their design on paper", () => {
  test("a word cut by the lower edge is large and runs on into the bleed", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server"), { createElement } = await import("react");
    const BLEED = 3;
    let n = 0;
    for (const spec of newCards()) {
      const m = print.toPrint(spec), word = m.texts.find((t) => t.role === "word");
      if (!word) continue;
      n++;
      assert.ok(word.size >= 13 && word.y > m.h, label(spec));
      // Where the ink really ends once it is drawn: the foot of the letters, moved and stretched as the bleed's copy is.
      const svg = renderToStaticMarkup(createElement(face.PrintFace, { spec, bleedMm: BLEED }));
      const copy = svg.match(/<g clip-path="url\(#[^"]*-foot\)"><g transform="translate\(0 (-?[\d.e-]+)\) scale\(1 ([\d.]+)\)"><text [^>]*?\by="([\d.]+)"/);
      assert.ok(copy, `${label(spec)}: no letters in the bleed`);
      const [move, stretch, foot] = copy.slice(1).map(Number), at = (y) => move + y * stretch;
      assert.ok(at(foot) >= m.h + BLEED, `${label(spec)}: ink ends ${(m.h + BLEED - at(foot)).toFixed(2)} mm before the end of the bleed`);
      // The copy continues the letters on the card: at the cut line both are in the same place.
      assert.ok(Math.abs(at(m.h) - m.h) < 0.01 && Math.abs(foot - word.y) < 0.01, `${label(spec)}: a step of ${(at(m.h) - m.h).toFixed(2)} mm at the cut`);
    }
    assert.ok(n >= 5, `${n} cards with a cut-off word`);
  });
  test("where the words can stay, they stand as on screen: same sizes, same lines, the drawing in its place", () => {
    let kept = 0, all = 0, drawn = 0;
    for (const s of newCards()) {
      const plan = fit.planFront(s), front = print.toPrint(s);
      if (!plan.fits || s.format === "custom") continue;
      all++;
      const name = front.texts.find((t) => t.role === "name");
      if (Math.abs(name.size - plan.name) > 0.01) continue;
      kept++;
      if (s.motif && s.motif !== "logo" && plan.free && (plan.layout !== "split" || plan.hero === "motif")) { drawn++; assert.equal(front.drawing?.id, s.motif, label(s, "front")); }
      if (s.motif === "logo" && plan.free && plan.layout !== "split") assert.ok(front.images.some((i) => i.box.w > 12 && i.whole), `${label(s, "front")}: no large symbol`);
      if (plan.lead) { const lead = front.texts.find((t) => t.text === plan.lead.text), rest = front.texts.filter((t) => t.role === "contact" && t !== lead); assert.ok(rest.every((t) => t.size <= lead.size), label(s, "front")); }
    }
    assert.ok(kept > all * 0.75, `${kept} of ${all} keep their arrangement`);
    assert.ok(drawn > 30);
  });
  test("a repainted logo shows on its ground, at the same place as on screen", () => {
    for (const s of newCards()) for (const side of ["front", "back"]) for (const im of print.toPrint(s, side).images) if (im.paint && im.box.w < 40 && !im.pixels) {
      const m = print.toPrint(s, side), grounds = [m.paper, ...m.shapes.filter((x) => x.fill).map((x) => x.fill)];
      assert.ok(grounds.some((g) => color.contrast(im.paint, g) >= 1.6), label(s, side));
    }
  });
  test("a drawing that ends before the card's edge on screen does so on paper", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server"), { createElement } = await import("react"), sharp = (await import("sharp")).default;
    const { Motif } = await import("@/components/card/motifs");
    const base = [...newCards()].find((s) => s.format === "eu-standard" && s.layout === "figure" && s.orientation === "landscape" && fit.planFront({ ...s, content: SHORT }).free);
    /** Room between the ink and the card's right, lower and upper edge in mm; negative when it runs off. */
    const room = async (id, box, card) => {
      const k = 6, m = 8, ink = { a: "#000", b: "#000", g: "#000", d: "#000" };
      const inner = renderToStaticMarkup(createElement(Motif, { id, w: box.w, h: box.h, l: false, t: true, ...ink })).replace(/^<svg[^>]*>|<\/svg>$/g, "");
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${-m} ${card.w + m} ${card.h + 2 * m}" width="${(card.w + m) * k}" height="${(card.h + 2 * m) * k}"><g transform="translate(${box.x} ${box.y})">${inner}</g></svg>`;
      const { info } = await sharp(await sharp(Buffer.from(svg)).ensureAlpha().extractChannel("alpha").toColourspace("b-w").png().toBuffer()).trim({ background: "#000", threshold: 60 }).toBuffer({ resolveWithObject: true });
      const left = -info.trimOffsetLeft, top = -info.trimOffsetTop;
      return [card.w - (left + info.width) / k, card.h + m - (top + info.height) / k, top / k - m];
    };
    for (const motif of schema.MOTIF_IDS) if (motif !== "logo") {
      const spec = { ...base, motif, motifSide: "right", content: SHORT, background: { effect: "solid", intensity: 0.3, colors: [] } };
      const m = print.toPrint(spec), screen = await room(motif, fit.planFront(spec).free, m), paper = await room(motif, m.drawing.box, m);
      screen.forEach((v, i) => { if (v > 1.5) assert.ok(paper[i] > 0.8, `${motif}: ${v.toFixed(1)} mm to the ${["right", "lower", "upper"][i]} edge on screen, ${paper[i].toFixed(1)} on paper`); });
    }
  });
  test("every drawing is flat and has no line under 0.2 mm", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server"), { createElement } = await import("react");
    const base = [...newCards()].find((s) => s.format === "eu-standard" && s.layout === "figure" && s.orientation === "landscape" && fit.planFront({ ...s, content: SHORT }).free);
    for (const motif of schema.MOTIF_IDS) if (motif !== "logo") {
      const spec = { ...base, motif, content: SHORT, background: { effect: "solid", intensity: 0.3, colors: [] } };
      assert.equal(print.toPrint(spec).drawing?.id, motif);
      const out = renderToStaticMarkup(createElement(face.PrintFace, { spec }));
      assert.doesNotMatch(out, /Gradient|<filter|NaN|undefined/, motif);
      for (const [, w] of out.matchAll(/stroke-width="([\d.]+)"/g)) assert.ok(+w >= 0.2, `${motif}: ${w} mm`);
    }
  });
});

describe("logos and drawings", () => {
  const card = (over) => ({ ...everyCard().next().value, layout: "split", palette: PALETTES[1], content: { ...SHORT, logoUrl: "/api/files/x" }, background: { effect: "solid", intensity: 0 }, ...over });
  const WHOLE = { box: { x: 0, y: 0, w: 1, h: 1 }, ratio: 1 };
  const logoOf = (s, ink) => print.toPrint(s, "front", ink).images.find((i) => i.kind === "logo");
  test("a one-colour logo that would vanish is repainted to 4.5:1, a visible one is not", () => {
    const s = card({});
    const pale = logoOf(s, { mono: "#f6f1e6", opaque: false, colors: [{ hex: "#f6f1e6", share: 1 }], ...WHOLE });
    assert.ok(color.contrast(pale.paint, s.palette.accent) >= 4.5);
    assert.equal(logoOf(s, { mono: "#111111", opaque: false, colors: [{ hex: "#111111", share: 1 }], ...WHOLE }).paint, undefined);
  });
  test("a logo with several colours keeps them and gets a ground it shows on", () => {
    const s = card({}), m = print.toPrint(s, "front", { opaque: false, colors: [{ hex: "#f6f1e6", share: 0.6 }, { hex: "#e8d8a0", share: 0.4 }], ...WHOLE });
    assert.equal(m.images.find((i) => i.kind === "logo").paint, undefined);
    assert.ok(color.contrast("#e8d8a0", m.shapes[0].fill) >= 3);
  });
  test("measuring: one colour, several, own box", () => {
    const img = (f) => { const d = new Uint8ClampedArray(20 * 20 * 4); for (let i = 0; i < 400; i++) d.set(f(i % 20, Math.floor(i / 20)), i * 4); return ink.logoInk(d, 20, 20); };
    const inner = (x, y) => x > 4 && x < 15 && y > 4 && y < 15;
    assert.equal(img((x, y) => (inner(x, y) ? [250, 245, 230, 255] : [0, 0, 0, 0])).mono, "#faf5e6");
    const two = img((x, y) => (inner(x, y) ? (x < 9 ? [200, 0, 0, 255] : [0, 0, 200, 255]) : [0, 0, 0, 0]));
    assert.equal(two.mono, undefined); assert.equal(two.colors.length, 2);
    assert.equal(img(() => [255, 255, 255, 255]).opaque, true);
    assert.equal(img(() => [0, 0, 0, 0]), null);
  });
  const words = [{ x: 30, y: 20, w: 30, h: 10 }], scale = { x: 0.1, y: 0.1 };
  test("a drawing keeps whole solid parts that are clear of the words", () => {
    const out = art.artForPaper(`<rect x="10" y="10" width="50" height="50" fill="#123456"/><g transform="translate(700 0)" opacity="0.9"><path d="M0 0L80 0L40 60Z" fill="#aa0000" opacity=".8"/></g><circle cx="450" cy="250" r="200" fill="none" stroke="#f00"/>`, scale, words);
    assert.match(out, /#123456/); assert.match(out, /<path/); assert.doesNotMatch(out, /<circle|opacity/);
  });
  test("fades, glows and loose remains are left out", () => {
    assert.equal(art.artForPaper(`<defs><linearGradient id="g"/></defs><rect x="0" y="0" width="70" height="26" fill="url(#g)"/><circle cx="450" cy="250" r="200" fill="none" stroke="#f00"/>`, scale, words), null);
    assert.equal(art.artForPaper(`<rect width="20" height="20" fill="#f00"/><rect x="300" y="200" width="50" height="50"/><rect x="400" y="200" width="50" height="50"/>`, scale, words), null);
    assert.equal(art.artForPaper(`<rect width="20" height="20" style="opacity:.1"/>`, scale, words), null);
    assert.equal(art.artForPaper("not a drawing <", scale, words), null);
  });
});

describe("old and odd cards", () => {
  test("a card with the bare minimum still prints", () => {
    const m = print.toPrint({ version: 1, format: "us-standard", orientation: "landscape", layout: "classic", typography: "swiss", palette: { background: "#fff", surface: "#fff", ink: "#000", muted: "#555", accent: "#f00" }, background: { effect: "solid", intensity: 0 }, animation: "none", finish: "matte", content: { name: "Al", socials: [] }, back: { enabled: false, style: "qr" } });
    assert.equal(m.texts.length, 1);
  });
  test("the safe area is really inside a round card", () => {
    const pts = Array.from({ length: 90 }, (_, i) => [32 + 32 * Math.cos((i / 90) * 6.2832), 32 + 32 * Math.sin((i / 90) * 6.2832)]);
    const b = print.safeBox(pts, 64, 64, 2);
    for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y + b.h]]) assert.ok(Math.hypot(x - 32, y - 32) <= 31);
  });
});

describe("faults found in review", () => {
  test("the back shows the same initials as the front and the screen, or none", () => {
    const back = (name) => print.toPrint({ ...everyCard().next().value, palette: PALETTES[1], background: { effect: "solid", intensity: 0, colors: [] }, content: { name, socials: [] }, back: { enabled: true, style: "qr" } }, "back").texts.filter((t) => t.role === "mark").map((t) => t.text);
    assert.deepEqual(back("Dr. Friederike von Hohenstein-Weissenfels"), ["FH"]);
    assert.deepEqual(back("Sofia Sandberg"), []);
  });
  test("a badge card with a photo prints its logo or says that it does not", async () => {
    const { DEFAULT_SPEC } = await load("lib/defaults");
    const badge = (over) => ({ ...DEFAULT_SPEC, layout: "badge", content: { ...DEFAULT_SPEC.content, avatarUrl: "/api/files/av1234", logoUrl: "/api/files/x" }, ...over });
    for (const f of catalog.FORMATS) for (const orientation of ["landscape", "portrait"]) for (const style of ["qr", "logo", "text", "pattern"]) for (const background of [{ effect: "solid", intensity: 0 }, { effect: "solid", intensity: 0, colors: [] }]) {
      if (f.id === "custom") continue;
      const p = print.planPrint(badge({ format: f.id, orientation, background, back: { enabled: true, style, text: "Hi" } }));
      assert.ok([p.front, p.back].some((m) => m.images.some((i) => i.kind === "logo")) || p.omitted.includes("logo"), `${f.id} ${orientation} ${style}`);
    }
  });
  test("the longest details on the most jagged card are planned while typing", () => {
    const content = { ...LONG, title: "Senior Director of International Regulatory Affairs and Compliance", website: "kite.com/a/very/long/path/that/never/ends?utm_source=card&x=12345678", socials: [] };
    const took = [0, 1, 2, 3, 4].map((i) => {
      const t = performance.now();
      print.planPrint({ ...everyCard().next().value, format: "ticket", cornerRadiusMm: 2 + i / 5, background: { effect: "solid", intensity: 0, colors: [] }, content, back: { enabled: true, style: "qr" } });
      return performance.now() - t;
    });
    // About 40 ms on a desktop machine; it was more than 500.
    assert.ok(Math.min(...took) < 200, took.map(Math.round).join(" "));
  });
});
