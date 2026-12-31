// Drawings of different cards on one page never find each other's parts.
// Run: node --import ./tests/ts-loader.mjs --test tests/scope-ids.test.mjs
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const { CardRenderer } = await import("@/components/card/CardRenderer");
const { PrintFace } = await import("@/components/print/PrintFace");
const { scopeIds } = await import("@/lib/scope-ids");
const { sanitizeSvg } = await import("@/lib/generator/sanitize");
const { DEFAULT_SPEC } = await import("@/lib/defaults");
const { EFFECTS, FINISHES } = await import("@/lib/catalog");

const card = (artwork, over) => ({ ...DEFAULT_SPEC, format: "custom", ...over, customShape: { path: "M 0 0 H 889 V 508 H 0 Z", viewBox: { w: 889, h: 508 }, artwork } });
const page = (...faces) => renderToStaticMarkup(h("main", null, ...faces));
const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const refs = (html) => [...html.matchAll(/(?:href="|url\((?:&quot;|&#x27;)?)#([^"&)]+)/g)].map((m) => m[1]);
const paint = (color) => sanitizeSvg(`<defs><linearGradient id="g"><stop offset="0" stop-color="${color}"/></linearGradient></defs><rect x="9" y="9" width="90" height="90" fill="url(#g)"/>`);

describe("drawings on one page", () => {
  test("two cards with the same names each keep their own gradient", () => {
    const html = page(h(CardRenderer, { spec: card(paint("#ff0000")) }), h(CardRenderer, { spec: card(paint("#0000ff")) }));
    const own = [...html.matchAll(/<linearGradient id="([^"]+-g)"><stop offset="0" stop-color="(#\w+)"\/><\/linearGradient><\/defs><rect [^>]*fill="url\(#([^)]+)\)"/g)].map((m) => m.slice(1));
    assert.deepEqual(own.map(([, color]) => color), ["#ff0000", "#0000ff"]);
    for (const [id, , used] of own) assert.equal(used, id);
    assert.notEqual(own[0][0], own[1][0]);
  });
  test("no id is there twice, and every reference has one target: sides, copies, paper, effects, finishes, drawings", () => {
    const art = paint("#ff0000") + '<circle id="dot" cx="20" cy="20" r="9" fill="#00ff00"/><use href="#dot" x="40"/>';
    const same = card(art);
    const faces = [same, same].flatMap((spec) => ["front", "back"].flatMap((side) => [h(CardRenderer, { spec, side }), h(PrintFace, { spec, side })]));
    for (const { id: effect } of EFFECTS) for (const old of [true, false]) faces.push(...["front", "back"].map((side) => h(CardRenderer, { side, spec: { ...DEFAULT_SPEC, motif: "gem", layout: "figure", finish: FINISHES[faces.length % FINISHES.length].id, background: { effect, intensity: 0.5, ...(old ? {} : { colors: [] }) } } })));
    const html = page(...faces.map((f, key) => h("div", { key }, f))), all = ids(html);
    assert.ok(all.length > 60);
    assert.deepEqual(all.filter((id, i) => all.indexOf(id) !== i), []);
    assert.deepEqual(refs(html).filter((r) => !all.includes(r)), []);
  });
  test("a reference to another card's part, or to the app's own, finds nothing", () => {
    const names = ids(page(h(CardRenderer, { spec: card(paint("#ff0000")) }), h(CardRenderer, { spec: card("") })));
    // The first card's real names, as an attacker could read them from the page; the server would drop these, so past it.
    const spy = names.map((n) => `<use href="#${n}"/><rect width="9" height="9" fill="url(#${n})"/>`).join("");
    const html = page(h(CardRenderer, { spec: card(paint("#ff0000")) }), h(CardRenderer, { spec: card(spy) }));
    const drawn = html.slice(html.lastIndexOf("pc-art")).split("</svg>")[0];
    assert.equal(refs(drawn).length, names.length * 2);
    assert.deepEqual(refs(drawn).filter((r) => ids(html).includes(r)), []);
  });
});

describe("scopeIds", () => {
  test("reaches every notation and leaves colours, words and outside text alone", () => {
    assert.equal(
      scopeIds(`<g id="a" style="fill:url(#b);mask:url( &quot;#c&quot; )" aria-labelledby="a  b"><use xlink:href='#a'/><path clip-path="URL('#b')" fill="#abc" d="M0 0"/><text>id="a" url(#a)</text></g>`, "p-"),
      `<g id="p-a" style="fill:url(#p-b);mask:url( &quot;#p-c&quot; )" aria-labelledby="p-a p-b"><use xlink:href='#p-a'/><path clip-path="URL('#p-b')" fill="#abc" d="M0 0"/><text>id="a" url(#a)</text></g>`,
    );
  });
  test("odd input comes back without a crash or a long wait", () => {
    for (const odd of ["", "plain", "<", '<g id="a', '<g id=""/>', "<a".repeat(30000), '<a "'.repeat(20000)]) {
      const t = performance.now();
      assert.equal(typeof scopeIds(odd, "p-"), "string");
      assert.ok(performance.now() - t < 1000, odd.slice(0, 9));
    }
  });
});
