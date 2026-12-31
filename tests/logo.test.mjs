// An uploaded logo is measured on the server, and no layout leaves its place empty.
// Run: node --import ./tests/ts-loader.mjs --test tests/logo.test.mjs
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";

const dir = mkdtempSync(path.join(tmpdir(), "logo-test-"));
process.env.POCKET_CARDS_DATA_DIR = dir;
const { logoMarkOf, withLogoMark } = await import("@/lib/server/logo-mark");
const { drawingFor } = await import("@/lib/generator/svg-pixels");
const { readUpload, saveImageBuffer, sanitizeUploadedSvg, saveUpload } = await import("@/lib/server/uploads");
const { measureLogo } = await import("@/lib/generator/logo");
const { readPixels } = await import("@/lib/generator/pixels");
const { withRaster } = await import("@/lib/generator/raster");
const { createCard, updateCard } = await import("@/lib/server/cards");
const { mutate, readDb } = await import("@/lib/server/db");
const { planFront } = await import("@/components/card/fit");
const { placeFront } = await import("@/components/card/place");
const { CardRenderer } = await import("@/components/card/CardRenderer");
const { FORMATS, LAYOUTS } = await import("@/lib/catalog");
const { DEFAULT_SPEC } = await import("@/lib/defaults");
after(() => rmSync(dir, { recursive: true, force: true }));

const URL_ = "/api/files/abcdef";
const MARKS = { "not measured": undefined, "of another picture": { url: "/api/files/old123", box: [0, 0, 1, 1], ratio: 1, mono: "#ffffff" }, "in several colours": { url: URL_, box: [0.1, 0.1, 0.8, 0.8], ratio: 1 }, "very wide": { url: URL_, box: [0, 0, 1, 1], ratio: 9 } };
const card = (over, content) => ({ ...DEFAULT_SPEC, background: { effect: "solid", intensity: 0.5, colors: [] }, ...over, content: { name: "Mira Holt", company: "Elves", email: "mira@elves.studio", socials: [], logoUrl: URL_, ...content } });

describe("a card with a logo", () => {
  test("shows the logo or the initials in every layout, whatever is known about it", () => {
    for (const [what, logoMark] of Object.entries(MARKS)) for (const { id: layout } of LAYOUTS) for (const f of FORMATS) for (const orientation of ["landscape", "portrait"]) {
      if (f.id === "custom" || layout === "marquee") continue;
      const p = planFront(card({ layout, format: f.id, orientation }, { logoMark }));
      const name = `${layout} ${f.id} ${orientation}, logo ${what}`;
      // On the smallest cards the company stands in the text instead.
      assert.ok(p.logo || (p.hero === "initials" && p.heroSize > 0) || p.wordmark || p.role.join(" ").includes("Elves"), name);
      if (p.hero === "logo") assert.ok(p.logo, name);
      if (p.logo) assert.ok(p.logo.w > 0 && p.logo.h > 0 && Number.isFinite(p.logo.w + p.logo.h), name);
    }
  });
  test("shows the company on the front, as a logo that is really drawn or in words, and neither lies on other text", () => {
    const box = [0.1, 0.1, 0.8, 0.8], known = (more) => ({ url: URL_, box, ...more });
    const shapes = { ...MARKS, "wide": known({ ratio: 6 }), "with lettering": known({ ratio: 2.5, emblem: [0.1, 0.1, 0.3, 0.8], lettering: 0.3 }), "one colour": known({ ratio: 1, mono: "#cc2233" }), "tall": known({ ratio: 0.3 }), "boxed": known({ ratio: 2, boxed: true }) };
    for (const [what, logoMark] of Object.entries(shapes)) for (const { id: layout } of LAYOUTS) for (const f of FORMATS) for (const orientation of ["landscape", "portrait"]) for (const motif of [undefined, "logo", "leaf"]) for (const effect of ["solid", "halo"]) {
      if (f.id === "custom") continue;
      const spec = card({ layout, format: f.id, orientation, motif, background: { effect, intensity: 0.5, colors: [] } }, { title: "Head of Design", logoMark });
      const name = `${layout} ${f.id} ${orientation} ${effect}, drawing ${motif}, logo ${what}`;
      const front = renderToStaticMarkup(createElement(CardRenderer, { spec, side: "front", still: true }));
      const words = front.replace(/<[^>]*>/g, " ");
      assert.ok(front.includes(URL_) || /Elves/i.test(words), `${name}: no company`);
      const { parts, plan } = placeFront(spec), logo = parts.find((p) => p.kind === "logo")?.box;
      if (logo && plan.fits) for (const { kind, box: b } of parts) assert.ok(kind === "logo" || b.x >= logo.x + logo.w || logo.x >= b.x + b.w || b.y >= logo.y + logo.h - 0.05 || logo.y >= b.y + b.h - 0.05, `${name}: on the ${kind}`);
    }
  });
  test("keeps its small logo unless the large symbol is really drawn", () => {
    for (const logoMark of [undefined, MARKS["of another picture"]]) {
      const p = planFront(card({ layout: "classic", motif: "logo" }, { logoMark }));
      assert.ok(p.logo);
      assert.equal(p.free, null);
    }
  });
  test("is not proposed in a layout its logo does not suit", () => {
    for (const layout of ["badge", "sidebar", "monogram"]) assert.equal(planFront(card({ layout }, {})).fits, false, layout);
  });
});

describe("measuring on the server", () => {
  const png = async (width, height) => (await saveImageBuffer("someone", await sharp({ create: { width, height, channels: 4, background: "#aa2244" } }).png().toBuffer())).url;
  test("a new logo is measured, and measured again when it is replaced", async () => {
    const wide = await png(300, 100), tall = await png(100, 200);
    const first = await withLogoMark(card({}, { logoUrl: wide }));
    assert.equal(first.content.logoMark.url, wide);
    assert.ok(Math.abs(first.content.logoMark.ratio - 3) < 0.1);
    const next = await withLogoMark({ ...first, content: { ...first.content, logoUrl: tall } });
    assert.equal(next.content.logoMark.url, tall);
    assert.ok(Math.abs(next.content.logoMark.ratio - 0.5) < 0.1);
    assert.equal(await withLogoMark(next), next);
  });
  test("measurements sent by a client are not believed; the generator's two choices are kept", async () => {
    const url = await png(300, 100);
    const own = (await withLogoMark(card({}, { logoUrl: url }))).content.logoMark;
    const sent = async (logoMark) => (await withLogoMark(card({}, { logoUrl: url, logoMark }))).content.logoMark;
    assert.deepEqual(await sent({ url, box: [0, 0, 1e-9, 1e-9], ratio: 1, mono: "#ff0000" }), own);
    assert.deepEqual(await sent({ ...own, flat: "#112233" }), { ...own, flat: "#112233" });
    assert.equal(await sent({ url: "/api/files/nothing1", box: [0, 0, 1, 1], ratio: 1 }).then((m) => m.url), url);
    // A dark mark in a white box of its own: a generated card leaves the white out.
    const boxed = (await saveImageBuffer("someone", await sharp({ create: { width: 400, height: 200, channels: 3, background: "#fff" } }).composite([{ input: { create: { width: 200, height: 60, channels: 3, background: "#123456" } }, left: 100, top: 70 }]).png().toBuffer())).url;
    const { trimmed } = await measureLogo(boxed);
    const spec = card({}, { logoUrl: boxed, logoMark: trimmed });
    assert.equal(await withLogoMark(spec), spec);
    await mutate((db) => { delete db.uploads.find((u) => boxed.endsWith(u.id)).logoTrimmed; });
    assert.equal(await withLogoMark(spec), spec, "also for a picture measured before that was kept");
  });
  test("a removed logo takes its measurements along, an unreadable one is kept without", async () => {
    const none = { name: "Mira Holt", socials: [], logoMark: MARKS["very wide"] };
    assert.equal("logoMark" in (await withLogoMark({ ...DEFAULT_SPEC, content: none })).content, false);
    const lost = await withLogoMark(card({}, { logoMark: MARKS["of another picture"] }));
    assert.equal(lost.content.logoUrl, URL_);
    assert.equal("logoMark" in lost.content, false);
  });
});

describe("pictures are made smaller before they are stored", () => {
  /** Fine grain over soft colours, as a camera makes it. */
  const photo = (width, height) => sharp({ create: { width: 600, height: 400, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 40 } } }).blur(1.2).resize(width, height, { fit: "fill" });
  const kept = async (data, use, owner = "someone") => { const file = await readUpload((await saveImageBuffer(owner, data, "x", use)).url.split("/").pop()); return { ...file, meta: await sharp(file.data).metadata() }; };
  const size = ({ meta }) => [meta.width, meta.height];

  test("a photo to 1600, a logo to 1024, and without a word a see-through picture counts as a logo", async () => {
    const big = await photo(4000, 3000).jpeg({ quality: 90 }).toBuffer();
    const small = await kept(big);
    assert.deepEqual([size(small), small.mime], [[1600, 1200], "image/webp"]);
    assert.ok(small.data.length < big.length / 3);
    assert.deepEqual(size(await kept(big, "logo")), [1024, 768]);
    const mark = await sharp({ create: { width: 3000, height: 1500, channels: 4, background: "#0000" } }).composite([{ input: { create: { width: 1500, height: 700, channels: 4, background: "#c02040" } }, left: 300, top: 300 }]).png().toBuffer();
    const see = await kept(mark);
    assert.deepEqual([size(see), see.meta.hasAlpha], [[1024, 512], true]);
    const { data } = await sharp(see.data).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    assert.equal(data[3], 0);
    const drawn = await sharp(see.data).extract({ left: 300, top: 200, width: 1, height: 1 }).raw().toBuffer();
    assert.deepEqual([...drawn], [0xc0, 0x20, 0x40, 255], "its colours stay exact");
  });
  test("a photo taken with the camera turned stands upright, and its notes are gone", async () => {
    const turned = await kept(await photo(2400, 1600).withExif({ IFD0: { Artist: "Somebody" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer());
    assert.deepEqual([size(turned), turned.meta.orientation, turned.meta.exif], [[1067, 1600], undefined, undefined]);
    const little = await kept(await photo(300, 200).withExif({ IFD0: { Artist: "Somebody" } }).jpeg().toBuffer());
    assert.deepEqual([size(little), little.meta.exif], [[300, 200], undefined], "also from a small one");
  });
  test("a file that is small already is kept to the byte, and so is a moving one", async () => {
    const icon = await sharp({ create: { width: 200, height: 100, channels: 4, background: "#aa2244" } }).png().toBuffer();
    assert.ok((await kept(icon)).data.equals(icon));
    const web = await photo(1200, 800).webp().toBuffer();
    assert.ok((await kept(web)).data.equals(web));
    const frames = await sharp(Buffer.concat([1, 2, 3].map((n) => Buffer.alloc(40 * 40 * 3, n * 60))), { raw: { width: 40, height: 120, channels: 3, pageHeight: 40 } }).webp({ loop: 0, delay: [100, 100, 100] }).toBuffer();
    assert.equal((await sharp(frames).metadata()).pages, 3);
    assert.ok((await kept(frames)).data.equals(frames));
    // A moving PNG says so in a block after its head.
    const moving = Buffer.concat([icon.subarray(0, 33), Buffer.from([0, 0, 0, 8]), Buffer.from("acTL"), Buffer.alloc(12), icon.subarray(33)]);
    assert.ok((await kept(moving)).data.equals(moving));
  });
  test("a damaged and an oversized file are refused with words that say why", async () => {
    const send = (data) => saveUpload("someone", new File([data], "a.png"));
    const cut = (await photo(800, 600).png().toBuffer()).subarray(0, 60);
    await assert.rejects(send(cut), { status: 400, code: "picture_unreadable", detail: /could not be read/ });
    const huge = await sharp({ create: { width: 7000, height: 7000, channels: 3, background: "#336699" } }).png().toBuffer();
    await assert.rejects(send(huge), { status: 400, code: "picture_too_large", detail: /too large \(7000 × 7000\)/ });
  });
  test("a file that was cut off on its way is refused: half a picture is no picture", async () => {
    for (const whole of [await photo(800, 600).jpeg().toBuffer(), await photo(800, 600).png().toBuffer()]) {
      await assert.rejects(saveUpload("someone", new File([whole.subarray(0, whole.length >> 1)], "a")), { status: 400, code: "picture_unreadable" });
      assert.ok(await saveUpload("someone", new File([whole], "a")));
    }
  });
  test("a JPEG that lacks only its end is taken, one that lacks a part of the picture is not", async () => {
    const send = (data) => saveUpload("someone", new File([data], "a.jpg"));
    const plain = await photo(1600, 1200).jpeg().toBuffer(), soft = await photo(1600, 1200).jpeg({ progressive: true }).toBuffer();
    for (const file of [plain.subarray(0, -2), plain.subarray(0, -22), soft.subarray(0, -2)]) {
      const { url } = await send(file);
      assert.deepEqual(size({ meta: await sharp((await readUpload(url.split("/").pop())).data).metadata() }), [1600, 1200]);
    }
    for (const file of [plain, soft]) for (const part of [0.9, 0.5]) await assert.rejects(send(file.subarray(0, file.length * part)), { code: "picture_unreadable" });
  });
  test("a few accounts that hold every place cannot shut out somebody new", async (t) => {
    t.mock.method(console, "warn", () => {});
    let open;
    const opened = new Promise((r) => { open = r; });
    const file = await photo(60, 40).png().toBuffer();
    const as = (who, job) => drawingFor({ who }, () => withRaster(file, job));
    const first = as("first", () => opened);
    const crowd = Promise.allSettled(Array.from({ length: 5 }, (_, i) => Array.from({ length: 12 }, () => as(`busy${i}`, async () => i))).flat());
    const late = as("newcomer", async () => "seen");
    open();
    assert.equal(await late, "seen");
    await first;
    const turnedAway = (await crowd).filter((r) => r.status === "rejected");
    assert.equal(turnedAway.length, 1, "one place was given up for the newcomer");
    assert.equal(turnedAway[0].reason.name, "Error");
    // Sixty different people with one picture each: nobody has more than a newcomer would.
    let go;
    const held = as("first", () => new Promise((r) => { go = r; }));
    const fair = Array.from({ length: 60 }, (_, i) => as(`one${i}`, async () => i));
    await assert.rejects(as("another", async () => 0), /try again/);
    while (!go) await new Promise((r) => setTimeout(r, 5));
    go();
    await held;
    assert.equal((await Promise.all(fair)).length, 60);
  });
  test("somebody with twenty slow pictures holds up another for one of them, and is told to wait", async (t) => {
    t.mock.method(console, "warn", () => {});
    const heavy = await photo(4500, 4500).webp({ quality: 20, effort: 0 }).toBuffer();
    const light = await photo(300, 200).jpeg().toBuffer();
    let done = 0;
    const many = Promise.allSettled(Array.from({ length: 20 }, () => saveUpload("greedy", new File([heavy], "a")).finally(() => done++)));
    await new Promise((r) => setTimeout(r, 50));
    const refused = done;
    await saveUpload("patient", new File([light], "b"));
    assert.ok(done - refused <= 2, `${done - refused} of the others went first`);
    const failed = (await many).flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    assert.ok(failed.length > 0 && failed.length < 20);
    for (const e of failed) assert.deepEqual([e.status, e.code], [503, "pictures_busy"]);
    await saveUpload("greedy", new File([light], "c"));
  });
  test("a website's picture whose file is lost is written again, under the address the cards know", async () => {
    const file = await photo(420, 300).png().toBuffer();
    const { id } = await saveImageBuffer("system", file, "x", "photo");
    const stored = fs.readdirSync(path.join(dir, "uploads")).find((f) => f.startsWith(id));
    rmSync(path.join(dir, "uploads", stored));
    const again = await saveImageBuffer("system", file, "x", "photo");
    assert.ok(await readUpload(again.id));
    assert.ok(await readUpload(id));
    assert.equal((await readDb()).uploads.filter((u) => u.id === id).length, 1);
  });
  test("a website's picture is stored once, a person's own each time", async () => {
    const file = await photo(500, 300).png().toBuffer();
    const save = async (owner) => (await saveImageBuffer(owner, file, "x", "photo")).url;
    assert.equal(await save("system"), await save("system"));
    assert.notEqual(await save("someone"), await save("system"));
    assert.notEqual(await save("someone"), await save("someone"));
  });
});

describe("pictures that are slow to draw", () => {
  const user = { id: "someone", premium: false };
  const wrap = (body, size = 'viewBox="0 0 99 99" width="99" height="99"') => `<svg xmlns="http://www.w3.org/2000/svg" ${size}>${body}</svg>`;
  const levels = Array.from({ length: 8 }, (_, i) => `<mask id="m${i + 1}">${`<rect width="90" height="90" fill="#fff" mask="url(#m${i})"/>`.repeat(10)}</mask>`).join("");
  const bomb = (size) => wrap(`<defs><mask id="m0"><rect width="99" height="99" fill="#fff"/></mask>${levels}</defs><rect width="99" height="99" fill="#a33" mask="url(#m8)"/>`, size);
  const plain = wrap('<rect x="5" y="5" width="60" height="30" fill="#c02040"/>');
  /** As if stored before the sanitiser knew about such drawings. */
  const store = async (svg) => {
    const { url } = await saveImageBuffer(user.id, Buffer.from(plain));
    const { writeFileSync } = await import("node:fs");
    writeFileSync(path.join(dir, "uploads", `${url.split("/").pop()}.svg`), svg);
    return url;
  };
  const idle = async () => { while (globalThis.__pcSvg.busy || globalThis.__pcSvg.waiting.length) await new Promise((r) => setTimeout(r, 50)); };
  const warnings = (t) => t.mock.method(console, "warn", () => {}).mock;

  test("are really stopped, do not hold up other work, and the next one is drawn", async (t) => {
    const log = warnings(t);
    for (const size of [undefined, ""]) {
      const started = Date.now();
      const slow = readPixels(Buffer.from(bomb(size)), 96);
      const next = readPixels(Buffer.from(plain), 96);
      await new Promise((r) => setTimeout(r, 300));
      const read = Date.now();
      await readDb();
      await sharp({ create: { width: 9, height: 9, channels: 3, background: "#fff" } }).png().toBuffer();
      assert.ok(Date.now() - read < 1000);
      assert.equal(await slow, null);
      assert.ok(Date.now() - started < 15_000);
      assert.equal((await next)?.w, 96);
    }
    assert.match(log.calls.map((c) => c.arguments[0]).join(), /was stopped/);
  });
  test("are measured once, and the failure is remembered", async (t) => {
    const log = warnings(t);
    const logoUrl = await store(bomb());
    const spec = card({}, { logoUrl });
    const cards = await Promise.all([1, 2, 3].map(() => createCard(user, { name: "x", spec })));
    assert.ok(cards.every((c) => !("logoMark" in c.spec.content)));
    await updateCard(user, cards[0].id, { spec });
    assert.equal(log.calls.filter((c) => /was stopped/.test(c.arguments[0])).length, 1);
  });
  test("are measured later when nobody could draw them now", async (t) => {
    const log = warnings(t);
    const { url } = await saveImageBuffer(user.id, Buffer.from(plain));
    const saved = async () => (await createCard(user, { name: "x", spec: card({}, { logoUrl: url }) })).spec.content.logoMark;
    const node = process.execPath;
    globalThis.__pcSvg?.helper?.child.kill("SIGKILL");
    await new Promise((r) => setTimeout(r, 100));
    try {
      process.execPath = "/no/such/program";
      assert.equal(await saved(), undefined);
    } finally { process.execPath = node; }
    assert.match(log.calls.map((c) => c.arguments[0]).join(), /did not start/);
    assert.equal((await saved()).url, url);
    // Too many at once.
    const other = (await saveImageBuffer(user.id, Buffer.from(plain))).url;
    const crowd = Array.from({ length: 45 }, (_, i) => drawingFor({ who: `user ${i}` }, () => readPixels(Buffer.from(plain), 32)));
    assert.equal((await createCard(user, { name: "x", spec: card({}, { logoUrl: other }) })).spec.content.logoMark, undefined);
    await Promise.all(crowd);
    assert.equal((await createCard(user, { name: "x", spec: card({}, { logoUrl: other }) })).spec.content.logoMark.url, other);
  });
  test("of one user do not hold up another one, nor an answer for long", async (t) => {
    warnings(t);
    const bad = await Promise.all(Array.from({ length: 10 }, () => store(bomb())));
    const started = Date.now();
    const slow = bad.map((url) => logoMarkOf(url, "bad").then(() => Date.now() - started));
    await new Promise((r) => setTimeout(r, 50));
    const { url } = await saveImageBuffer("other", Buffer.from(plain));
    assert.equal((await logoMarkOf(url, "other"))?.url, url);
    assert.ok(Date.now() - started < 4500, `the other user waited ${Date.now() - started} ms`);
    for (const ms of await Promise.all(slow)) assert.ok(ms < 6000, `answered after ${ms} ms`);
    // Those that were not looked at are not marked as impossible.
    const { uploads } = await readDb();
    assert.ok(bad.filter((b) => { const u = uploads.find((x) => b.endsWith(x.id)); return !u.logoStopped && u.logoMark === undefined; }).length >= 7);
    await idle();
  });
  test("get a second chance when the helper was slow or died, and only one", async (t) => {
    warnings(t);
    const record = async (url) => (await readDb()).uploads.find((x) => url.endsWith(x.id));
    const later = (url) => mutate((db) => { db.uploads.find((x) => url.endsWith(x.id)).logoStopped -= 3600_000; });
    for (const signal of ["SIGSTOP", "SIGKILL"]) {
      const { url } = await saveImageBuffer(user.id, Buffer.from(plain));
      await readPixels(Buffer.from(plain), 64);
      const helper = globalThis.__pcSvg.helper.child;
      const send = helper.send.bind(helper);
      helper.send = (...args) => { helper.kill(signal); return send(...args); };
      assert.equal(await logoMarkOf(url), null, signal);
      assert.equal((await record(url)).logoMark, undefined, "not given up for good");
      await later(url);
      assert.equal((await logoMarkOf(url))?.url, url);
    }
    const url = await store(bomb());
    await logoMarkOf(url);
    await later(url);
    await logoMarkOf(url);
    assert.equal((await record(url)).logoMark, null);
    // The helper itself says that this is no picture.
    const broken = await store("<svg");
    await logoMarkOf(broken);
    assert.equal((await record(broken)).logoMark, null);
  });
  test("a file that could not be read says nothing about the picture, and it is read once", async (t) => {
    warnings(t);
    const { url } = await saveImageBuffer(user.id, Buffer.from(plain));
    const real = fs.promises.readFile;
    let reads = 0;
    let failing = 1;
    const read = t.mock.method(fs.promises, "readFile", async (file, ...rest) => {
      if (String(file).includes("uploads")) {
        reads++;
        if (failing-- > 0) throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
      }
      return real(file, ...rest);
    });
    assert.equal(await logoMarkOf(url), null);
    assert.equal((await readDb()).uploads.find((u) => url.endsWith(u.id)).logoMark, undefined);
    reads = 0;
    assert.equal((await logoMarkOf(url))?.url, url);
    assert.equal(reads, 1);
    read.mock.restore();
  });
  test("a file of blanks is told from a drawing at once", async () => {
    const t = performance.now();
    assert.equal(await readPixels(Buffer.from(`${"\ufeff".repeat(28)}x`), 32), null);
    assert.ok(performance.now() - t < 500);
    assert.equal((await readPixels(Buffer.from(`\ufeff \n${plain}`), 32))?.w, 32);
  });
  test("the helper starts from any folder", async () => {
    const here = process.cwd();
    globalThis.__pcSvg?.helper?.child.kill("SIGKILL");
    await new Promise((r) => setTimeout(r, 100));
    try {
      process.chdir(tmpdir());
      assert.equal((await readPixels(Buffer.from(plain), 64))?.w, 64);
    } finally { process.chdir(here); }
  });
  test("somebody else's card is refused before its logo is looked at", async (t) => {
    const log = warnings(t);
    const made = await createCard(user, { name: "x", spec: card({}, { logoUrl: undefined }) });
    const spec = card({}, { logoUrl: await store(bomb()) });
    await assert.rejects(updateCard({ id: "other", premium: false }, made.id, { spec }), { status: 403 });
    await assert.rejects(updateCard(user, "no-such-card", { spec }), { status: 404 });
    assert.equal(log.callCount(), 0);
  });
  test("an older upload is measured on the first save and looked up from then on", async () => {
    const { url } = await saveImageBuffer(user.id, Buffer.from(plain));
    const made = await createCard(user, { name: "x", spec: card({}, { logoUrl: url }) });
    assert.equal(made.spec.content.logoMark.url, url);
    await mutate((db) => { const u = db.uploads.find((x) => url.endsWith(x.id)); u.logoMark = { ...u.logoMark, ratio: 7 }; });
    assert.equal((await updateCard(user, made.id, { spec: card({}, { logoUrl: url }) })).spec.content.logoMark.ratio, 7);
  });
  test("the start of an upload is found without reading it over and over", () => {
    const t = process.cpuUsage();
    assert.throws(() => sanitizeUploadedSvg("<svg ".repeat(800_000)));
    const used = process.cpuUsage(t);
    assert.ok((used.user + used.system) / 1000 < 2000);
    assert.match(sanitizeUploadedSvg(`<?xml version="1.0"?>\n<SVG viewBox='0 0 9 9'\n width="9"><path d="M0 0h9"/></SVG>`), /^<svg [^>]*viewBox="0 0 9 9" width="9"><path d="M0 0h9"\/><\/svg>$/);
  });
});
