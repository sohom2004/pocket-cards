// place.ts works out without a browser where CardRenderer's boxes end up; print and moving backgrounds rely on it.
// Here a real browser draws the cards and both are compared, so a layout changed in one place only is noticed.
// Needs the app (its CSS and fonts) at BASE_URL and an installed Chrome (or CHROME_PATH). `npm test` runs it.
// Alone: BASE_URL=http://localhost:3000 node --import ./tests/ts-loader.mjs --test tests/place.test.mjs
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { dumpDom, findChrome } from "./chrome.mjs";

const { CardRenderer } = await import("@/components/card/CardRenderer");
const { placeFront } = await import("@/components/card/place");
const { FORMATS, LAYOUTS, TYPOGRAPHY } = await import("@/lib/catalog");
const { DEFAULT_SPEC } = await import("@/lib/defaults");
const { BUILTIN_SHAPES, buildBuiltinShape } = await import("@/lib/generator/custom");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PT = 0.3528;
/** Text may stand this many mm away from where place.ts says; contact lines side by side add up the slack of their widths. */
const NEAR = { x: 1.2, y: 0.45, row: 3 };

const LOGO = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='100'%3E%3Crect width='300' height='100'/%3E%3C/svg%3E";
const PEOPLE = [
  { name: "Mira Holt", title: "Studio Lead", company: "Elves", email: "mira@elves.studio", phone: "+44 20 7946 0958", website: "elves.studio", socials: [] },
  { name: "Priyanka Raghunathan", title: "Head of Partnerships", company: "Marigold Studio", tagline: "Design for small makers", email: "priyanka@marigoldstudio.com", phone: "+91 98200 41520", website: "marigoldstudio.com", address: "12 Hill Road, Bandra West, Mumbai 400050", socials: [] },
  { name: "Olivia Hart", title: "Solutions Architect", company: "Northwind", email: "olivia@example.com", phone: "+1 415 555 0134", website: "northwind.example", socials: [], logoUrl: LOGO, logoMark: { url: LOGO, box: [0, 0, 1, 1], ratio: 3 } },
  { name: "Sam Lee", socials: [] },
];

function cards() {
  const out = [];
  for (const { id: layout } of LAYOUTS) for (const { id: format } of FORMATS) for (const [i, person] of PEOPLE.entries()) {
    if (format === "custom") continue;
    const n = out.length, content = n % 4 === 1 && person.phone ? { ...person, lead: "phone" } : person;
    const spec = { ...DEFAULT_SPEC, layout, format, orientation: (n + i) % 3 ? "landscape" : "portrait", typography: TYPOGRAPHY[n % TYPOGRAPHY.length].id, animation: "none",
      background: { effect: n % 11 ? "solid" : "halo", intensity: 0.5, colors: [] }, content, back: { enabled: true, style: ["qr", "logo", "text", "pattern"][Math.floor(n / 4) % 4], text: "Come and see the workshop" }, ...(n % 5 === 2 ? { motif: "leaf", motifSide: n % 2 ? "left" : "right" } : {}) };
    out.push({ spec, placed: placeFront(spec), name: `${layout} ${format} ${spec.orientation} ${spec.typography} ${person.name}${spec.motif ? " drawing" : ""}` });
  }
  // On a custom shape the front is laid out in a part of the card.
  for (const { id: layout } of LAYOUTS) for (const [i, shape] of BUILTIN_SHAPES.entries()) {
    const spec = { ...DEFAULT_SPEC, layout, format: "custom", orientation: shape.orientation, customShape: buildBuiltinShape(shape, DEFAULT_SPEC.palette), typography: TYPOGRAPHY[out.length % TYPOGRAPHY.length].id, animation: "none", background: { effect: "solid", intensity: 0.5, colors: [] }, content: PEOPLE[i % PEOPLE.length] };
    out.push({ spec, placed: placeFront(spec), name: `${layout} ${shape.id} ${spec.typography} ${spec.content.name}` });
  }
  return out;
}

/** Runs in the page: every line of text and every logo of each card, in mm. */
function measure() {
  return [...document.querySelectorAll("[data-n]")].map((side) => {
    const trim = side.querySelector(".pc-trim").getBoundingClientRect(), k = Number(side.dataset.mm) / trim.width;
    const box = (r) => [(r.left - trim.left) * k, (r.top - trim.top) * k, r.width * k, r.height * k];
    const root = side.querySelector(".pc-content");
    const texts = [...root.querySelectorAll("*")].filter((e) => e.textContent.trim() && !e.closest("svg,style")).map((e) => {
      const g = document.createRange();
      g.selectNodeContents(e);
      const [x, , w] = box(g.getBoundingClientRect()), [, y, , h] = box(e.getBoundingClientRect());
      const own = [...e.childNodes].some((q) => q.nodeType === 3 && q.data.trim());
      return { t: e.textContent.replace(/\s/g, "").toLowerCase(), box: [x, y, w, h], ...(own ? { size: parseFloat(getComputedStyle(e).fontSize) * k } : {}) };
    });
    const word = root.querySelector("svg.pc-name text");
    return { texts, logos: [...root.querySelectorAll("[role=img],img")].filter((e) => !e.closest("[aria-hidden]")).map((e) => box((e.parentElement.style.overflow === "hidden" ? e.parentElement : e).getBoundingClientRect())), word: word && { box: box(word.getBoundingClientRect()), y: Number(word.getAttribute("y")) } };
  });
}

/** Draws both sides of all cards in Chrome with the app's own styles and returns what `measure` saw. */
async function draw(chrome, list) {
  const home = await (await fetch(`${BASE}/login`)).text();
  const styles = [...home.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map((m) => m[0]).join(""), css = home.match(/<html[^>]*class="([^"]*)"/)?.[1] ?? "";
  assert.ok(styles, `no style sheets at ${BASE}/login`);
  const sides = list.flatMap(({ spec, placed }, i) => ["front", "back"].map((side) => `<div data-n="${i}" data-mm="${placed.geo.wMm}" style="width:500px;margin:8px">${renderToStaticMarkup(createElement(CardRenderer, { spec, side, still: true }))}</div>`)).join("");
  const page = `<!doctype html><html class="${css}"><head>${styles}</head><body>${sides}<script>onload=async()=>{for(const f of document.fonts)f.load().catch(()=>{});await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));const p=document.createElement("pre");p.id="out";p.textContent=JSON.stringify((${measure})());document.body.replaceChildren(p)}</script></body></html>`;
  const html = await dumpDom(chrome, BASE, "/", { "/": () => page });
  const found = html.match(/<pre id="out">([\s\S]*?)<\/pre>/)?.[1];
  assert.ok(found, "the page was not measured");
  return JSON.parse(found.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
}

describe("cards drawn by a browser", () => {
  const chrome = findChrome(), skip = chrome ? false : "no Chrome found; set CHROME_PATH";
  let list, seen;
  before(async () => {
    if (!chrome) return;
    list = cards();
    const sides = await draw(chrome, list);
    seen = list.map((c, i) => ({ ...c, front: sides[2 * i], back: sides[2 * i + 1] }));
  });

  test("text, logos and the cut-off word stand where place.ts says", { skip }, () => {
    const wrong = [];
    let parts = 0, rewrapped = 0;
    for (const { name, spec, placed, front } of seen.filter((c) => c.placed.plan.fits)) {
      const { hMm } = placed.geo;
      const off = (what, by) => wrong.push(`${name}: ${what} ${by}`);
      // Widths are estimated a little generously, so now and then the browser needs a line less. Then all else moves.
      const find = (p) => front.texts.filter((q) => q.t === p.lines.join("").replace(/\s/g, "").toLowerCase());
      // In which row each contact stands, counted from the first.
      const rows = (ys) => ys.map((y) => ys.filter((o, i) => o < y - 0.6 && ys.findIndex((q) => Math.abs(q - o) < 0.6) === i).length).join();
      const contacts = placed.parts.filter((p) => p.kind === "contact" && find(p).length);
      if (placed.parts.some((p) => p.kind !== "logo" && find(p).length && find(p).every((q) => q.box[3] < p.box.h - 0.6 * p.size)) || rows(contacts.map((p) => find(p)[0].box[1])) !== rows(contacts.map((p) => p.box.y))) { rewrapped++; continue; }
      for (const p of placed.parts) {
        parts++;
        const { x, y, w, h } = p.box, edge = (bx, bw) => (p.align === "left" ? bx : p.align === "right" ? bx + bw : bx + bw / 2);
        const boxes = p.kind === "logo" ? front.logos : find(p).map((q) => q.box);
        if (!boxes.length) { off(p.kind, "is not on the card"); continue; }
        const gaps = boxes.map((b) => [Math.abs(edge(b[0], b[2]) - edge(x, w)), Math.abs(b[1] + b[3] / 2 - y - h / 2)]).sort((a, b) => a[0] + a[1] - b[0] - b[1])[0];
        if (gaps[0] > (p.kind === "contact" && ["centered", "frame", "band"].includes(spec.layout) ? NEAR.row : NEAR.x) || gaps[1] > NEAR.y) off(`${p.kind} "${p.lines.join("|").slice(0, 24)}"`, `is ${gaps.map((g) => g.toFixed(2)).join(" / ")} mm away`);
      }
      assert.equal(!!front.word, !!placed.word, name);
      if (placed.word && (Math.abs(front.word.box[0] + front.word.box[2] / 2 - placed.word.x) > 1.2 || Math.abs(front.word.y - placed.word.y) > 0.05 || front.word.box[1] + front.word.box[3] < hMm)) off("word", JSON.stringify(front.word));
    }
    assert.ok(parts > 1000 && new Set(seen.map((c) => c.placed.plan.layout)).size === LAYOUTS.length, `${parts} parts, not every layout`);
    assert.ok(rewrapped < seen.length * 0.06, `${rewrapped} of ${seen.length} cards wrap differently`);
    assert.equal(wrong.length, 0, `${wrong.length} of ${parts} parts:\n${wrong.slice(0, 200).join("\n")}`);
  });

  test("no text is smaller than 6.5 pt on either side", { skip }, () => {
    const small = [];
    for (const c of seen) for (const side of ["front", "back"]) for (const { t, size } of c[side].texts) if (size > 0 && size < 6.5 * PT - 0.01) small.push(`${c.name} ${side}: ${(size / PT).toFixed(2)} pt ${t}`);
    assert.equal(small.length, 0, `${small.length}:\n${small.slice(0, 40).join("\n")}`);
  });
});
