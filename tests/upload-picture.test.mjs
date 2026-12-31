// Pictures made smaller in the browser before they are sent, in a real Chrome, and what the person reads when one is refused.
// Needs the app at BASE_URL and an installed Chrome (or CHROME_PATH). `npm test` runs it.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import ts from "typescript";
import { SRC } from "./ts-loader.mjs";
import { dumpLoadedDom, findChrome } from "./chrome.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const MB = 1024 * 1024;
const { api, errorMessage } = await import("@/lib/client/api");

/** The browser's own modules, as one script. */
const script = ["lib/picture-limits.ts", "lib/client/color.ts", "lib/client/shrink-picture.ts"].map((f) => ts.transpileModule(readFileSync(new URL(f, SRC), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText.replace(/^import .*$/gm, "").replace(/^export /gm, "")).join("\n");

async function shrunk(chrome, files) {
  const page = () => `<!doctype html><body><img src="/hold"><script type="module">${script}
    const out = [];
    for (const { name, type, data, use } of ${JSON.stringify(files.map((f) => ({ ...f, data: f.data.toString("base64") })))}) {
      const file = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }), sent = await shrinkForUpload(file, use);
      const bytes = new Uint8Array(await sent.arrayBuffer()); let text = ""; for (let i = 0; i < bytes.length; i += 9000) text += String.fromCharCode(...bytes.subarray(i, i + 9000));
      out.push({ same: sent === file, name: sent.name, type: sent.type, data: btoa(text) });
    }
    const pre = document.createElement("pre"); pre.id = "out"; pre.textContent = JSON.stringify(out); document.body.append(pre); fetch("/finished");
  </script>`;
  let finish;
  const finished = new Promise((r) => { finish = r; });
  setTimeout(finish, 60_000).unref(); // a page that broke still has to be read
  const found = (await dumpLoadedDom(chrome, BASE, "/", { "/": page, "/hold": () => finished, "/finished": () => { finish(); return ""; } })).match(/<pre id="out">([\s\S]*?)<\/pre>/)?.[1];
  assert.ok(found, "the page did not finish");
  return JSON.parse(found).map((r) => ({ ...r, data: Buffer.from(r.data, "base64") }));
}

/** Rough paper in one colour with a red top left corner: hard to compress, and it shows which way is up. */
const paper = (w, h, extra = "") => sharp({ create: { width: w, height: h, channels: 3, noise: { type: "gaussian", mean: 150, sigma: 40 } } }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w / 3}" height="${h / 3}" fill="#e00000"/>${extra}</svg>`) }]);
const pixel = async (data, x, y) => { const { data: px, info } = await sharp(data).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); const at = (Math.floor(y * (info.height - 1)) * info.width + Math.floor(x * (info.width - 1))) * 4; return [...px.subarray(at, at + 4)]; };
const isRed = ([r, g, b]) => r > 180 && g < 90 && b < 90;

describe("pictures made smaller before they are sent", { skip: findChrome() ? false : "no Chrome found; set CHROME_PATH" }, () => {
  let sent;
  const given = {};
  before(async () => {
    given.photo = { name: "IMG 2041.final.JPG", type: "image/jpeg", data: await paper(4000, 3000).jpeg({ quality: 92 }).withMetadata({ orientation: 6 }).toBuffer() };
    const hole = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1200"><circle cx="1800" cy="600" r="400"/></svg>`);
    given.logo = { name: "logo.png", type: "image/png", use: "logo", data: await sharp(await paper(2400, 1200).png().toBuffer()).ensureAlpha().composite([{ input: hole, blend: "dest-out" }]).png().toBuffer() };
    // Taller than wide once it stands upright, whichever of the eight ways the camera was held.
    for (const o of [2, 3, 4, 5, 6, 7, 8]) given[`held${o}`] = { name: `held${o}.webp`, type: "image/webp", data: await paper(1500, 1100).webp({ quality: 97 }).withMetadata({ orientation: o }).toBuffer() };
    given.heldPng = { name: "held.png", type: "image/png", data: await paper(1500, 1100).png().withMetadata({ orientation: 6 }).toBuffer() };
    given.oddNote = { name: "odd.webp", type: "image/webp", data: Buffer.from(given.held6.data) };
    const note = given.oddNote.data.lastIndexOf("EXIF");
    given.oddNote.data.fill(0xff, note + 12, note + 20);
    given.broken = { name: "broken.jpg", type: "image/jpeg", data: Buffer.concat([given.photo.data.subarray(0, 600), Buffer.alloc(5 * MB, 7)]) };
    given.cut = { name: "cut.jpg", type: "image/jpeg", data: given.photo.data.subarray(0, given.photo.data.length / 2) };
    given.small = { name: "small.jpg", type: "image/jpeg", data: await paper(700, 400).jpeg().toBuffer() };
    given.svg = { name: "mark.svg", type: "image/svg+xml", data: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><!--${"x".repeat(2 * MB)}--><path d="M0 0h9v9z"/></svg>`) };
    const frames = await sharp({ create: { width: 900, height: 2700, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 60 } } }).raw().toBuffer();
    given.moving = { name: "moving.webp", type: "image/webp", data: await sharp(frames, { raw: { width: 900, height: 2700, channels: 3, pageHeight: 900 } }).webp({ quality: 100 }).toBuffer() };
    // The same part a moving PNG carries before its picture.
    const png = await paper(1400, 900).png().toBuffer(), acTL = Buffer.alloc(20);
    acTL.writeUInt32BE(8, 0); acTL.write("acTL", 4, "latin1");
    given.movingPng = { name: "moving.png", type: "image/png", data: Buffer.concat([png.subarray(0, 33), acTL, png.subarray(33)]) };
    given.empty = { name: "empty.png", type: "image/png", data: Buffer.alloc(0) };
    const names = Object.keys(given), out = await shrunk(findChrome(), Object.values(given));
    sent = Object.fromEntries(names.map((n, i) => [n, out[i]]));
  });

  test("a phone's photo fits, stands upright and is no larger than a card needs", async () => {
    assert.ok(given.photo.data.length > 4 * MB, `${given.photo.data.length}`);
    const { data, name, type } = sent.photo, { width, height, orientation = 1 } = await sharp(data).metadata();
    assert.deepEqual([width, height, orientation, name, type], [1200, 1600, 1, "IMG 2041.final.webp", "image/webp"]);
    assert.ok(data.length < 2 * MB, `${data.length}`);
    // Turned a quarter to the right, the top left corner is at the top right.
    assert.ok(isRed(await pixel(data, 0.9, 0.05)) && !isRed(await pixel(data, 0.05, 0.05)));
  });
  test("a WebP or PNG stands upright too, whatever the browser makes of its note", async () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8].map((o) => `held${o}`).concat("heldPng")) {
      assert.ok(given[n].data.length > MB, `${n}: ${given[n].data.length}`);
      const { data: right, info } = await sharp(given[n].data).autoOrient().toBuffer({ resolveWithObject: true });
      const { data: got, info: size } = await sharp(sent[n].data).autoOrient().toBuffer({ resolveWithObject: true });
      assert.deepEqual([size.width, size.height], [info.width, info.height], n);
      for (const [x, y] of [[0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) assert.equal(isRed(await pixel(got, x, y)), isRed(await pixel(right, x, y)), `${n} at ${x}, ${y}`);
    }
    for (const n of ["held6", "held3"]) assert.equal(sent[n].same, false, `${n} is made smaller, not left as it is`);
    assert.equal(sent.oddNote.same, true, "a note that makes no sense");
  });
  test("a logo keeps what is see-through", async () => {
    assert.ok(given.logo.data.length > 4 * MB, `${given.logo.data.length}`);
    const { data } = sent.logo, { width, height } = await sharp(data).metadata();
    assert.deepEqual([width, height], [1024, 512]);
    assert.ok(data.length <= 4 * MB);
    assert.equal((await pixel(data, 0.75, 0.5))[3], 0);
    assert.ok(isRed(await pixel(data, 0.05, 0.05)));
  });
  test("small files, drawings, moving pictures and what the browser can't read are sent as they are", () => {
    assert.ok(given.moving.data.length > MB && given.movingPng.data.length > MB);
    for (const n of ["small", "svg", "moving", "movingPng", "broken", "empty"]) assert.equal(sent[n].same, true, n);
  });
  test("half a photo is not passed off as a whole one", () => {
    assert.ok(given.cut.data.length > MB);
    assert.equal(sent.cut.same, true, "what becomes of it is the server's decision");
  });
});

describe("what the person reads when a picture is refused", () => {
  const answer = async (file, status, body) => {
    const real = globalThis.fetch;
    let asked = 0;
    globalThis.fetch = async () => { asked++; return new Response(typeof body === "string" ? body : JSON.stringify(body), { status }); };
    try { await api.uploads.create(file); } catch (e) { return { text: errorMessage(e), asked }; } finally { globalThis.fetch = real; }
  };
  const small = () => new File([Buffer.from("not a picture")], "a.jpg", { type: "image/jpeg" });

  test("plain sentences, with the size of the picture where the server gives it", async () => {
    const sentence = "This picture is too large (20000 × 20000). Please make it smaller, for example 2000 pixels wide.";
    assert.equal((await answer(small(), 400, { ok: false, error: "picture_too_large", message: sentence })).text, sentence);
    for (const [status, body, says] of [[400, { ok: false, error: "picture_unreadable", message: "This picture could not be read (Input buffer: x)." }, /damaged/], [400, { ok: false, error: "unsupported_type" }, /PNG, JPG, WebP or SVG/], [413, { ok: false, error: "file_too_large" }, /4 MB/], [413, "Request Entity Too Large", /4 MB/]]) {
      const { text } = await answer(small(), status, body);
      assert.match(text, says);
      assert.doesNotMatch(text, /_|buffer|failed/i);
    }
  });
  test("the server's own sentence, unless it quotes the picture library", async () => {
    for (const [status, error, message] of [[503, "pictures_busy", "The server is working on many pictures at the moment. Please try again in a minute."], [400, "picture_unreadable", "This file is not a PNG, JPG or WebP picture."]]) assert.equal((await answer(small(), status, { ok: false, error, message })).text, message);
    assert.match((await answer(small(), 503, { ok: false, error: "pictures_busy" })).text, /busy.*try again/);
    assert.doesNotMatch((await answer(small(), 400, { ok: false, error: "picture_unreadable", message: "This picture could not be read (VipsJpeg: premature end of JPEG image)." })).text, /Vips/);
    assert.equal((await answer(small(), 500, { ok: false, error: "internal_error", message: "stack" })).text, "Internal error.");
  });
  test("a file that stays too large is not sent at all", async () => {
    const { text, asked } = await answer(new File([Buffer.alloc(5 * MB)], "a.bin"), 200, {});
    assert.match(text, /4 MB/);
    assert.equal(asked, 0);
  });
});
