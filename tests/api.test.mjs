// API integration tests. Run with `npm test` (see tests/run.mjs), which starts a throwaway server.
// Contents (line):
//     85  auth
//    152  forgot / reset password
//    224  cards
//    298  sharing, holder and gallery
//    372  uploads
//    558  settings
//    569  pages
//    587  security
//    674  reading a website
//    786  account deletion, reports and app pages
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const SERVER_LOG = process.env.SERVER_LOG;
const created = (r) => assert.ok(r.status === 200 || r.status === 201, `${r.status} ${JSON.stringify(r.json)}`);
const uniq = () => Math.random().toString(36).slice(2, 10);

/** Tiny cookie-keeping client, one per simulated browser. */
function client() {
  let cookie = "";
  async function call(method, path, body, headers = {}) {
    const init = { method, headers: { accept: "application/json", ...headers }, redirect: "manual" };
    if (cookie) init.headers.cookie = cookie;
    if (body instanceof FormData) init.body = body;
    else if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const res = await fetch(BASE + path, init);
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [pair] = c.split(";");
      const [name, value] = pair.split("=");
      if (name === "pc_session") cookie = value ? `pc_session=${value}` : "";
    }
    const type = res.headers.get("content-type") ?? "";
    const json = type.includes("json") ? await res.json() : null;
    return { status: res.status, json, res };
  }
  return {
    get: (p, h) => call("GET", p, undefined, h),
    post: (p, b, h) => call("POST", p, b ?? {}, h),
    patch: (p, b) => call("PATCH", p, b),
    del: (p) => call("DELETE", p),
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
  };
}

async function newUser(name = "Test User") {
  const c = client();
  const email = `t-${uniq()}@example.com`;
  const password = `pw-${uniq()}-long`;
  // Each simulated person signs up from their own address (sign-up is limited per address).
  const ip = `198.18.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`;
  const r = await c.post("/api/auth/signup", { name, email, password }, { "x-forwarded-for": ip });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { c, email, password, user: r.json.data };
}

let specSample;
async function sampleSpec(c) {
  if (specSample) return specSample;
  const r = await c.post("/api/generate", { description: "minimal architecture studio", variants: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  specSample = r.json.data.variants[0].spec;
  return specSample;
}

let alice, bob;
before(async () => {
  alice = await newUser("Alice Example");
  bob = await newUser("Bob Example");
});

describe("auth", () => {
  test("me is null when signed out", async () => {
    const r = await client().get("/api/me");
    assert.equal(r.status, 200);
    assert.equal(r.json.data, null);
  });

  test("session cookie is httpOnly, SameSite=Lax and Secure in production", async () => {
    const c = client();
    const res = await fetch(BASE + "/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Cookie", email: `c-${uniq()}@example.com`, password: "longenough1" }),
    });
    const set = res.headers.getSetCookie().find((s) => s.startsWith("pc_session="));
    assert.ok(set, "cookie set");
    assert.match(set, /HttpOnly/i);
    assert.match(set, /SameSite=Lax/i);
    assert.match(set, /Secure/i);
    void c;
  });

  test("signup rejects short passwords and duplicate emails", async () => {
    const c = client();
    assert.equal((await c.post("/api/auth/signup", { name: "X", email: `s-${uniq()}@example.com`, password: "short" })).status, 400);
    assert.equal((await c.post("/api/auth/signup", { name: "X", email: alice.email, password: "longenough1" })).status, 409);
  });

  test("login: wrong password is 401 invalid_credentials, right one works", async () => {
    const c = client();
    const bad = await c.post("/api/auth/login", { email: alice.email, password: "nope-nope" });
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error, "invalid_credentials");
    const good = await c.post("/api/auth/login", { email: alice.email.toUpperCase(), password: alice.password });
    assert.equal(good.status, 200);
    assert.equal((await c.get("/api/me")).json.data.email, alice.email);
  });

  test("unknown email and wrong password look the same", async () => {
    const c = client();
    const a = await c.post("/api/auth/login", { email: `ghost-${uniq()}@example.com`, password: "whatever1" });
    const b = await c.post("/api/auth/login", { email: alice.email, password: "whatever1" });
    assert.deepEqual([a.status, a.json.error], [b.status, b.json.error]);
  });

  test("logout ends the session", async () => {
    const u = await newUser();
    assert.equal((await u.c.post("/api/auth/logout")).status, 200);
    assert.equal((await u.c.get("/api/me")).json.data, null);
  });

  test("malformed JSON and wrong types are 400, not 500", async () => {
    const res = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: "{not json" });
    assert.equal(res.status, 400);
    assert.equal((await client().post("/api/auth/login", { email: 5, password: [] })).status, 400);
  });

  test("login is rate limited per account", async () => {
    const u = await newUser();
    const c = client();
    let last;
    for (let i = 0; i < 11; i++) last = await c.post("/api/auth/login", { email: u.email, password: "wrong-pass" });
    assert.equal(last.status, 429);
    assert.equal(last.json.error, "rate_limited");
  });
});

describe("forgot / reset password", () => {
  const tokenFromLog = async (email) => {
    // The test server has no email provider, so the link is written to its log (after the response).
    for (let i = 0; i < 20; i++) {
      const log = readFileSync(SERVER_LOG, "utf8");
      const block = log.split("[mail]").reverse().find((b) => b.includes(email));
      const m = block?.match(/\/reset\?token=([A-Za-z0-9_%-]+)/);
      if (m) return decodeURIComponent(m[1]);
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error("reset link not found in server log");
  };

  test("same response for known and unknown emails", async () => {
    const a = await client().post("/api/auth/forgot", { email: `ghost-${uniq()}@example.com` });
    const u = await newUser();
    const b = await client().post("/api/auth/forgot", { email: u.email });
    assert.equal(a.status, 200);
    assert.deepEqual(a.json, b.json);
  });

  test("full reset: new password works, old one and old sessions don't, link is single-use", async () => {
    const u = await newUser();
    const other = client();
    other.cookie = u.c.cookie; // a second device signed in with the old password
    await client().post("/api/auth/forgot", { email: u.email });
    const token = await tokenFromLog(u.email);

    assert.equal((await client().post("/api/auth/reset", { token, password: "short" })).status, 400);
    const fresh = client();
    const r = await fresh.post("/api/auth/reset", { token, password: "brand-new-password" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((await fresh.get("/api/me")).json.data.email, u.email);

    assert.equal((await other.get("/api/me")).json.data, null, "old session signed out");
    assert.equal((await client().post("/api/auth/login", { email: u.email, password: u.password })).status, 401);
    assert.equal((await client().post("/api/auth/login", { email: u.email, password: "brand-new-password" })).status, 200);

    const again = await client().post("/api/auth/reset", { token, password: "another-password" });
    assert.equal(again.status, 400);
    assert.equal(again.json.error, "invalid_reset_token");
  });

  test("only the newest link works", async () => {
    const u = await newUser();
    await client().post("/api/auth/forgot", { email: u.email });
    const first = await tokenFromLog(u.email);
    await new Promise((r) => setTimeout(r, 50));
    await client().post("/api/auth/forgot", { email: u.email });
    let second = await tokenFromLog(u.email);
    for (let i = 0; i < 10 && second === first; i++) {
      await new Promise((r) => setTimeout(r, 150));
      second = await tokenFromLog(u.email);
    }
    assert.notEqual(first, second);
    assert.equal((await client().post("/api/auth/reset", { token: first, password: "password-one" })).status, 400);
    assert.equal((await client().post("/api/auth/reset", { token: second, password: "password-two" })).status, 200);
  });

  test("made-up tokens are rejected", async () => {
    const r = await client().post("/api/auth/reset", { token: "x".repeat(43), password: "whatever-long" });
    assert.equal(r.status, 400);
  });

  test("forgot is rate limited per email", async () => {
    const email = `rl-${uniq()}@example.com`;
    let last;
    for (let i = 0; i < 4; i++) last = await client().post("/api/auth/forgot", { email });
    assert.equal(last.status, 429);
  });
});

describe("cards", () => {
  test("generate needs sign-in", async () => {
    assert.equal((await client().post("/api/generate", { description: "x" })).status, 401);
  });

  test("a quick generate answers with built-in designs and no warnings", async () => {
    const r = await alice.c.post("/api/generate", { description: "minimal architecture studio", quick: true });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.source, "fallback");
    assert.equal(r.json.data.variants.length, 3);
    assert.equal(r.json.data.warnings, undefined);
  });

  test("quick generates have their own hourly limit and leave the normal ones alone", async () => {
    const { c } = await newUser("Quick User");
    const from = { "x-forwarded-for": `198.19.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}` };
    const generate = (quick) => c.post("/api/generate", { description: "bakery", variants: 1, quick }, from);
    for (let i = 0; i < 40; i++) assert.equal((await generate(true)).status, 200, `quick generate ${i + 1}`);
    const r = await generate(true);
    assert.equal(r.status, 429);
    assert.equal(r.json.error, "rate_limited");
    assert.equal((await generate(false)).status, 200);
  });

  test("generate works offline and custom mode needs premium", async () => {
    const spec = await sampleSpec(alice.c);
    assert.ok(spec.palette && spec.content);
    const r = await alice.c.post("/api/generate", { mode: "custom", customPrompt: "a guitar pick" });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, "premium_required");
  });

  test("generate takes the three uses of a website's background and refuses anything else", async () => {
    const generate = (siteBackground) => alice.c.post("/api/generate", { description: "bakery", variants: 1, quick: true, siteBackground });
    for (const use of ["all", "first", "none"]) assert.equal((await generate(use)).status, 200, use);
    for (const use of ["photo", "", 1, null, ["all"]]) assert.equal((await generate(use)).status, 400, JSON.stringify(use));
  });

  test("create, read, rename, star/unstar, delete", async () => {
    const spec = await sampleSpec(alice.c);
    const created = await alice.c.post("/api/cards", { name: "Main", spec });
    assert.ok([200, 201].includes(created.status), JSON.stringify(created.json));
    const id = created.json.data.id;
    assert.equal((await alice.c.get(`/api/cards/${id}`)).json.data.name, "Main");
    assert.equal((await alice.c.patch(`/api/cards/${id}`, { name: "Renamed" })).json.data.name, "Renamed");

    const starred = await alice.c.patch(`/api/cards/${id}`, { primary: true });
    assert.equal(starred.json.data.primary, true);
    const unstarred = await alice.c.patch(`/api/cards/${id}`, { primary: false });
    assert.equal(unstarred.status, 200, "un-starring must not be 'invalid body'");
    assert.equal(unstarred.json.data.primary, false);

    assert.equal((await alice.c.patch(`/api/cards/${id}`, {})).status, 400);
    assert.equal((await alice.c.del(`/api/cards/${id}`)).status, 200);
    assert.equal((await alice.c.get(`/api/cards/${id}`)).status, 404);
  });

  test("other users can't read, edit or delete my card", async () => {
    const spec = await sampleSpec(alice.c);
    const id = (await alice.c.post("/api/cards", { name: "Private", spec })).json.data.id;
    assert.equal((await bob.c.get(`/api/cards/${id}`)).status, 403);
    assert.equal((await bob.c.patch(`/api/cards/${id}`, { name: "pwned" })).status, 403);
    assert.equal((await bob.c.del(`/api/cards/${id}`)).status, 403);
    assert.equal((await client().get(`/api/cards/${id}`)).status, 401);
    assert.equal((await alice.c.get(`/api/cards/${id}`)).json.data.name, "Private");
  });

  test("over-long content is rejected cleanly", async () => {
    const spec = await sampleSpec(alice.c);
    const bad = { ...spec, content: { ...spec.content, phone: "1".repeat(41) } };
    assert.equal((await alice.c.post("/api/cards", { name: "Long", spec: bad })).status, 400);
  });
});

describe("sharing, holder and gallery", () => {
  let card;
  before(async () => {
    const spec = await sampleSpec(alice.c);
    card = (await alice.c.post("/api/cards", { name: "Shared", spec })).json.data;
  });

  test("public share page data, QR and vCard", async () => {
    const r = await client().get(`/api/share/${card.slug}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.card.id, card.id);
    assert.ok(!JSON.stringify(r.json).includes("passwordHash"));
    assert.ok(!JSON.stringify(r.json).includes(alice.email) || card.spec.content.email === alice.email);

    const qr = await fetch(`${BASE}/api/share/${card.slug}/qr?format=svg`);
    assert.equal(qr.status, 200);
    assert.match(qr.headers.get("content-type"), /svg/);
    const vcf = await fetch(`${BASE}/api/share/${card.slug}/vcard`);
    assert.equal(vcf.status, 200);
    assert.match(await vcf.text(), /BEGIN:VCARD/);
    assert.equal((await client().get(`/api/share/does-not-exist`)).status, 404);
  });

  test("holder: add, note limits, remove", async () => {
    const add = await bob.c.post("/api/holder", { slug: card.slug });
    created(add);
    assert.equal((await bob.c.patch(`/api/holder/${card.id}`, { note: "met at the conference" })).status, 200);
    assert.equal((await bob.c.patch(`/api/holder/${card.id}`, { note: "x".repeat(501) })).status, 400);
    const list = await bob.c.get("/api/holder");
    assert.ok(list.json.data.entries.some((e) => e.card.id === card.id));
    assert.equal((await bob.c.del(`/api/holder/${card.id}`)).status, 200);
    assert.equal((await client().get("/api/holder")).status, 401);
  });

  test("the remembered website background is the owner's alone", async () => {
    const { palette, background } = card.spec, siteLook = { palette, background: { ...background, effect: "mesh", colors: ["#aabbcc"] } };
    const mine = (await alice.c.post("/api/cards", { name: "With a way back", spec: { ...card.spec, siteLook } })).json.data;
    assert.deepEqual((await alice.c.get(`/api/cards/${mine.id}`)).json.data.spec.siteLook, siteLook);
    assert.equal((await alice.c.patch(`/api/cards/${mine.id}`, { spec: { ...mine.spec, siteLook: { palette: { background: "red" }, background: {} } } })).status, 400);

    const shared = (await client().get(`/api/share/${mine.slug}`)).json.data.card;
    assert.equal("siteLook" in shared.spec, false);
    assert.deepEqual(shared.spec.background, mine.spec.background);
    assert.ok(!(await (await fetch(`${BASE}/c/${mine.slug}`)).text()).includes("siteLook"));
    for (const kept of [await bob.c.post("/api/holder", { slug: mine.slug }), await bob.c.post("/api/holder", { cardId: mine.id }), await bob.c.patch(`/api/holder/${mine.id}`, { note: "met at the fair" })]) {
      assert.equal(kept.json.data.card.id, mine.id);
      assert.equal("siteLook" in kept.json.data.card.spec, false);
    }
    assert.ok(!JSON.stringify((await client().get("/api/gallery")).json).includes("siteLook"));
    assert.ok(!JSON.stringify((await bob.c.get("/api/holder")).json).includes("siteLook"));
    const pub = await alice.c.post("/api/gallery", { cardId: mine.id, name: "No way back" });
    created(pub);
    assert.equal("siteLook" in pub.json.data.spec, false);
    // Looking at it changed nothing for the owner.
    assert.deepEqual((await alice.c.get(`/api/cards/${mine.id}`)).json.data.spec.siteLook, siteLook);
    for (const [who, path] of [[bob, `/api/holder/${mine.id}`], [alice, `/api/gallery/${pub.json.data.id}`], [alice, `/api/cards/${mine.id}`]]) assert.equal((await who.c.del(path)).status, 200);
  });

  test("gallery: publish strips personal details, only the author can delete", async () => {
    const pub = await alice.c.post("/api/gallery", { cardId: card.id, name: "Clean", tags: ["minimal"] });
    created(pub);
    const design = pub.json.data;
    assert.notEqual(design.spec.content.email, card.spec.content.email || "__none__");
    assert.equal((await bob.c.post("/api/gallery", { cardId: card.id, name: "Stolen" })).status, 403);

    const used = await bob.c.post(`/api/gallery/${design.id}/use`);
    created(used);
    assert.equal(used.json.data.ownerId, bob.user.id);

    assert.equal((await bob.c.del(`/api/gallery/${design.id}`)).status, 403);
    assert.equal((await alice.c.del(`/api/gallery/${design.id}`)).status, 200);
  });
});

describe("uploads", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/eL9GtQAAAABJRU5ErkJggg==", "base64");
  const form = (bytes, name, type) => {
    const f = new FormData();
    f.append("file", new Blob([bytes], { type }), name);
    return f;
  };

  test("needs sign-in", async () => {
    assert.equal((await client().post("/api/uploads", form(PNG, "a.png", "image/png"))).status, 401);
  });

  test("PNG upload is stored and served with safe headers", async () => {
    const r = await alice.c.post("/api/uploads", form(PNG, "a.png", "image/png"));
    created(r);
    const file = await fetch(BASE + r.json.data.url);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "image/png");
    assert.equal(file.headers.get("x-content-type-options"), "nosniff");
  });

  test("an uploaded logo is measured when the card is saved, for every client", async () => {
    const svg = (w, h) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#123456"/></svg>`);
    const upload = async (w, h) => (await alice.c.post("/api/uploads", form(svg(w, h), "logo.svg", "image/svg+xml"))).json.data.url;
    const spec = structuredClone(await sampleSpec(alice.c)), save = async (logoUrl, id) => {
      const next = { ...spec, content: { ...spec.content, logoUrl } };
      const r = id ? await alice.c.patch(`/api/cards/${id}`, { spec: next }) : await alice.c.post("/api/cards", { name: "Logo", spec: next });
      created(r);
      spec.content.logoMark = r.json.data.spec.content.logoMark;
      return r.json.data;
    };
    const wide = await upload(400, 100), card = await save(wide);
    assert.equal(spec.content.logoMark.url, wide);
    assert.ok(Math.abs(spec.content.logoMark.ratio - 4) < 0.2);
    const tall = await upload(100, 200);
    await save(tall, card.id);
    assert.equal(spec.content.logoMark.url, tall);
    // A picture that is not there must not stop the card from being saved.
    await save("/api/files/doesnotexist", card.id);
    assert.equal(spec.content.logoMark, undefined);
    created(await alice.c.del(`/api/cards/${card.id}`));
  });

  test("non-images are rejected even with an image name", async () => {
    const r = await alice.c.post("/api/uploads", form(Buffer.from("<html><script>alert(1)</script></html>"), "x.png", "image/png"));
    assert.equal(r.status, 400);
  });

  test("SVG with script or event handlers is rejected or cleaned", async () => {
    const evil = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="10" height="10" onload="alert(2)"/></svg>`;
    const r = await alice.c.post("/api/uploads", form(Buffer.from(evil), "x.svg", "image/svg+xml"));
    if (r.status === 200 || r.status === 201) {
      const body = await (await fetch(BASE + r.json.data.url)).text();
      assert.ok(!/script|onload/i.test(body), body);
    } else {
      assert.equal(r.status, 400);
    }
  });

  const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 99 99" width="99">${body}</svg>`);
  /** Each group shows the one before it ten times. `ref` turns a name into the attribute that points at it. */
  const nested = (levels, tag, el, ref) => `<defs><${tag} id="a0"><rect width="9" height="9"/></${tag}>${Array.from({ length: levels }, (_, i) => `<${tag} id="a${i + 1}">${`<${el} width="9" height="9" ${ref(`#a${i}`)}/>`.repeat(10)}</${tag}>`).join("")}</defs><${el} width="9" height="9" ${ref(`#a${levels}`)}/>`;

  test("a drawing that repeats itself without end is refused, one that repeats a part is kept as it is", async () => {
    const put = (body) => alice.c.post("/api/uploads", form(svg(body), "a.svg", "image/svg+xml"));
    for (const [tag, el, ref] of [
      ["g", "use", (n) => `href="${n}"`], ["g", "use", (n) => `XLink:href='${n}'`], ["g", "use", (n) => `href="&#35;${n.slice(1)}"`],
      ["mask", "rect", (n) => `mask="url(${n})"`], ["mask", "rect", (n) => `mask="url(${" ".repeat(12)}${n})"`], ["mask", "rect", (n) => `style="mask:url( '${n}' )"`],
      ["clipPath", "rect", (n) => `clip-path="url(${n})"`], ["pattern", "rect", (n) => `fill="url(${n})"`],
    ]) assert.equal((await put(nested(7, tag, el, ref))).status, 400, `${tag} ${ref("#a")}`);
    const parts = `<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#a33"/></linearGradient><mask id="m"><rect width="9" height="9" fill="#fff"/></mask></defs>`;
    for (const body of [nested(1, "g", "use", (n) => `href="${n}"`), `${parts}<g mask="url( #m )">${'<path d="M0 0h9" fill="url(#g)"/>'.repeat(6000)}</g>`]) {
      const r = await put(body);
      created(r);
      assert.equal(await (await fetch(BASE + r.json.data.url)).text(), svg(body.replace("url( #m )", "url(#m)")).toString()); // references get one spelling
    }
  });

  test("a drawing is weighed by what it really draws, not by its number of elements", async () => {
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
    const finest = 0.0099, circle = `<g stroke-dasharray="${finest}"><circle r="40"/></g>`;
    const rewritten = [
      ...['stroke-dasharray=""', 'stroke-dasharray="4 -1"', 'stroke-dasharray="1e9foo"', 'stroke-dasharray="900 9e"', 'stroke-dasharray="none!important"', 'stroke-dasharray="none" style="stroke-dasharray:unset"', 'vector-effect="non-scaling-stroke"'].map((odd) => [around(odd), circle]),
      [around('stroke-dasharray="9" style="stroke-dasharray:none"'), `<g stroke-dasharray="${finest}"><circle r="40" stroke-dasharray="none"/></g>`],
      ['<path d="M0 0h9" stroke-dasharray="calc(12.56) 25.12px"/>', '<path d="M0 0h9" stroke-dasharray="12.56 25.12"/>'],
      ['<path d="M0 0h9" stroke-dasharray="calc(1px / 1e7)"/>', '<path d="M0 0h9"/>'],
      ['<text font-size="50" stroke-dasharray=".001">abc</text>', '<text font-size="50" stroke-dasharray="none">abc</text>'],
      // Not a size, and a space that is none for a browser.
      ['<symbol id="s" viewBox="0 0 Infinity Infinity"><path d="M0 0h9"/></symbol>', '<symbol id="s"><path d="M0 0h9"/></symbol>'], ['<symbol id="s" viewBox="0 0 1e400 1e400"><path d="M0 0h9"/></symbol>', '<symbol id="s"><path d="M0 0h9"/></symbol>'],
      ...["scale(0.001,,0.001)", "scale(,0.001)", "scale(0.001,)", "scale(0.001),,scale(1)", "scale(0.001),"].map((odd) => [`<g transform="${odd}"><path d="M0 0h9"/></g>`, '<g><path d="M0 0h9"/></g>']),
      ['<g transform="translate(1-2) , scale( 2 , 3 )rotate(4 5,6)"><path d="M0 0h9"/></g>', '<g transform="translate(1-2) , scale( 2 , 3 )rotate(4 5,6)"><path d="M0 0h9"/></g>'],
      ['<g transform="scale(0.001\u00a0)"><path d="M0 0h9"/></g>', '<g><path d="M0 0h9"/></g>'],
      ['<rect width="100%" height="50%" x="1e9foo"/>', '<rect width="99" height="49.5"/>'], ['<g transform="scale(9foo)"><path d="M0 0h9l5"/></g>', '<g><path d="M0 0h9"/></g>'],
    ];
    const { c } = await newUser("Draws A Lot");
    const put = (body) => c.post("/api/uploads", form(svg(body), "a.svg", "image/svg+xml"));
    for (const [what, art] of Object.entries(heavy)) assert.equal((await c.post("/api/uploads", form(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${art}</svg>`), "a.svg", "image/svg+xml"))).status, 400, what);
    const huge = await c.post("/api/uploads", form(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1e9 1e9"><rect width="100%" height="100%" stroke-dasharray="1"/></svg>'), "a.svg", "image/svg+xml"));
    created(huge);
    assert.match(await (await fetch(BASE + huge.json.data.url)).text(), /<rect width="1000000000" height="1000000000" stroke-dasharray="100000"\/>/);
    const odd = await c.post("/api/uploads", form(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1.5.001" width="99"><circle r="9"/></svg>'), "a.svg", "image/svg+xml"));
    created(odd);
    assert.doesNotMatch(await (await fetch(BASE + odd.json.data.url)).text(), /viewBox/);
    for (const [art, kept] of [...fine.map((art) => [art, art.replace(/\s+\/>/g, "/>")]), ...rewritten]) {
      const r = await put(art);
      created(r);
      assert.equal(await (await fetch(BASE + r.json.data.url)).text(), svg(kept).toString());
    }
  });

  test("cards on one page do not reach each other's parts", async () => {
    const { c } = await newUser("Two Cards");
    created(await c.patch("/api/settings", { premium: true }));
    const spec = (await c.post("/api/generate", { description: "bakery", variants: 1, quick: true })).json.data.variants[0].spec;
    const save = (artwork) => c.post("/api/cards", { name: "Custom", spec: { ...spec, format: "custom", customShape: { path: "M0 0H889V508H0Z", viewBox: { w: 889, h: 508 }, artwork } } });
    const r = await save('<g id="mine"><circle r="9"/></g><use href="#mine"/><use href="#theirs"/><rect width="9" height="9" fill="url( #theirs )" mask="url(#mine)"/>');
    created(r);
    const kept = r.json.data.spec.customShape.artwork;
    assert.equal(kept, '<g id="mine"><circle r="9"/></g><use href="#mine"/><use/><rect width="9" height="9" fill="none" mask="url(#mine)"/>');
    const html = await (await fetch(`${BASE}/c/${r.json.data.slug}`)).text();
    const [, id] = html.match(/<g id="([\w-]+-mine)">/) ?? [];
    assert.ok(id, "a name of its own on the page");
    assert.ok(html.includes(`<use href="#${id}"`) && html.includes(`mask="url(#${id})"`));
    for (const viewBox of [{ w: 0.01, h: 0.01 }, { w: 1e9, h: 1e9 }]) assert.equal((await c.post("/api/cards", { name: "Custom", spec: { ...spec, format: "custom", customShape: { path: "M0 0H889V508H0Z", viewBox, artwork: "" } } })).status, 400);
  });

  test("a file of openings that never close is answered at once", async () => {
    for (const body of ["<svg ".repeat(40_000), `<svg>${"<g a=".repeat(38_000)}</svg>`, `<svg>${"<!doctype".repeat(20_000)}`]) {
      const t = performance.now();
      assert.equal((await alice.c.post("/api/uploads", form(Buffer.from(body), "a.svg", "image/svg+xml"))).status, 400);
      const ms = performance.now() - t;
      assert.ok(ms < 1500, `${body.slice(0, 12)} ${ms | 0} ms`);
    }
  });

  test("an address that is never closed does not reach the stored drawing", async () => {
    const r = await alice.c.post("/api/uploads", form(svg(`<rect width="9" height="9" mask="url(https://x.example/a.svg#m"/><path d="M0 0h9" style="mask:image-set('https://x.example/a.png' 1x)"/>`), "a.svg", "image/svg+xml"));
    created(r);
    assert.doesNotMatch(await (await fetch(BASE + r.json.data.url)).text(), /x\.example/);
  });

  test("uploads and saves have a limit that a normal editing session never reaches", async () => {
    const u = await newUser("Busy Bee");
    const statuses = [];
    for (let i = 0; i < 61; i++) statuses.push((await u.c.post("/api/uploads", form(PNG, "a.png", "image/png"))).status);
    assert.deepEqual([statuses.indexOf(429), statuses.filter((s) => s === 201).length], [60, 60]);
    const card = (await u.c.post("/api/cards", { name: "Busy", spec: await sampleSpec(alice.c) })).json.data;
    // Five minutes of dragging a slider without a pause.
    let last;
    for (let i = 0; i < 460; i++) last = await u.c.patch(`/api/cards/${card.id}`, { name: `Busy ${i}` });
    assert.equal(last.status, 200);
  });

  test("files over 4 MB are rejected", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024 + 10)]);
    const r = await alice.c.post("/api/uploads", form(big, "big.png", "image/png"));
    assert.ok([400, 413].includes(r.status), String(r.status));
  });
});

describe("settings", () => {
  test("only premium can be changed; AI settings are not accepted from users", async () => {
    const r = await alice.c.patch("/api/settings", { premium: true });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.premium, true);
    assert.equal(typeof r.json.data.llm.ready, "boolean");
    assert.ok(!JSON.stringify(r.json).match(/apiKey|baseUrl|nvapi/i));
    await alice.c.patch("/api/settings", { premium: false });
  });
});

describe("pages", () => {
  for (const p of ["/", "/login", "/signup", "/forgot", "/reset?token=abc"]) {
    test(`${p} renders`, async () => {
      const res = await fetch(BASE + p, { redirect: "manual" });
      assert.ok(res.status === 200 || (res.status >= 300 && res.status < 400), `${p} → ${res.status}`);
    });
  }

  test("reset page never leaks its token through Referer", async () => {
    const html = await (await fetch(BASE + "/reset?token=abc")).text();
    assert.match(html, /<meta name="referrer" content="no-referrer"/);
  });

  test("unknown page is a 404", async () => {
    assert.equal((await fetch(BASE + "/definitely-not-a-page")).status, 404);
  });
});

describe("security", () => {
  const raw = (path, init) => fetch(BASE + path, { redirect: "manual", ...init });

  test("security headers on pages and API", async () => {
    for (const p of ["/", "/api/me"]) {
      const h = (await raw(p)).headers;
      assert.match(h.get("content-security-policy") ?? "", /frame-ancestors 'none'/, p);
      assert.equal(h.get("x-frame-options"), "DENY", p);
      assert.equal(h.get("x-content-type-options"), "nosniff", p);
      assert.ok(h.get("strict-transport-security"), p);
      assert.equal(h.get("x-powered-by"), null, p);
    }
    assert.equal((await raw("/reset?token=x")).headers.get("referrer-policy"), "no-referrer");
  });

  test("cross-site requests can't change anything (CSRF)", async () => {
    const r = await alice.c.post("/api/auth/logout", {}, { "sec-fetch-site": "cross-site" });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, "cross_site_request");
    const o = await alice.c.post("/api/auth/logout", {}, { origin: "https://evil.example" });
    assert.equal(o.status, 403);
    assert.ok((await alice.c.get("/api/me")).json.data, "still signed in");
    // A plain HTML form can only send text/plain: refused even without browser headers.
    const form = await raw("/api/auth/login", { method: "POST", headers: { "content-type": "text/plain" }, body: JSON.stringify({ email: alice.email, password: alice.password }) });
    assert.equal(form.status, 415);
    // Same-site requests still work.
    assert.equal((await alice.c.get("/api/me", { "sec-fetch-site": "same-origin" })).status, 200);
  });

  test("oversized JSON bodies are refused", async () => {
    const r = await raw("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "a@b.c", password: "x".repeat(600 * 1024) }) });
    assert.equal(r.status, 413);
  });

  test("failed logins from one address don't lock the account for everyone", async () => {
    const u = await newUser();
    const attacker = { "x-forwarded-for": "203.0.113.7" };
    let last;
    for (let i = 0; i < 11; i++) last = await client().post("/api/auth/login", { email: u.email, password: "wrong-pass" }, attacker);
    assert.equal(last.status, 429);
    // A client-supplied left-hand X-Forwarded-For entry doesn't help the attacker.
    const spoof = await client().post("/api/auth/login", { email: u.email, password: "wrong-pass" }, { "x-forwarded-for": "198.51.100.1, 203.0.113.7" });
    assert.equal(spoof.status, 429);
    // The real owner, elsewhere, can still sign in.
    const owner = await client().post("/api/auth/login", { email: u.email, password: u.password }, { "x-forwarded-for": "192.0.2.44" });
    assert.equal(owner.status, 200);
  });

  test("website analyser refuses internal addresses (SSRF)", async () => {
    const hostile = [
      "http://127.0.0.1:3100",
      "http://localhost:3100",
      "http://[::1]:3100",
      "http://[::ffff:127.0.0.1]:3100",
      "http://[::ffff:7f00:1]:3100",
      "http://[0:0:0:0:0:ffff:a00:1]/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://127.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://10.0.0.1/",
      "http://192.168.1.1/",
      "file:///etc/passwd",
    ];
    for (const website of hostile) {
      const r = await alice.c.post("/api/brand", { website });
      assert.equal(r.status, 400, `${website} → ${r.status} ${JSON.stringify(r.json)}`);
    }
  });

  test("a website that can't be read is explained in plain words, on both ways to it", async () => {
    const website = "http://127.0.0.1/";
    const { json } = await alice.c.post("/api/brand", { website });
    assert.equal(json.error, "website_unreadable");
    const made = await alice.c.post("/api/generate", { mode: "standard", website, description: "small bakery", content: { name: "Ada Baker" }, quick: true });
    for (const said of [json.message, made.json.data.warnings[0]]) {
      assert.match(said, /^We couldn\u2019t read that website this time\./);
      assert.doesNotMatch(said, /private|Refusing|fetch/);
    }
    assert.match(readFileSync(process.env.SERVER_LOG, "utf8"), /Website 127\.0\.0\.1 could not be read: Refusing to fetch a private address/);
  });

  test("website analyser needs sign-in", async () => {
    assert.equal((await client().post("/api/brand", { website: "https://example.com" })).status, 401);
  });
});

describe("reading a website", () => {
  // Read straight from the source: the server refuses to fetch the local pages a test could offer.
  const SRC = new URL("../src/", import.meta.url).href;
  const NEXT_STUB = `data:text/javascript,${["cookies", "headers", "connection", "unstable_rethrow"].map((n) => `export const ${n}=()=>{throw new Error("next/* is not available here")}`).join(";")}`;
  registerHooks({
    resolve: (name, context, next) => {
      if (!context.parentURL?.startsWith(SRC)) return next(name, context);
      // Request helpers have no meaning outside a server; reading a page never calls them.
      if (name.startsWith("next/")) return { url: NEXT_STUB, format: "module", shortCircuit: true };
      return next(name.startsWith(".") && existsSync(new URL(`${name}.ts`, context.parentURL)) ? `${name}.ts` : name, context);
    },
    load: (url, context, next) => url.startsWith(SRC) && url.endsWith(".ts")
      ? { format: "module", shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText }
      : next(url, context),
  });

  test("light or dark is told from the backgrounds, at once on any stylesheet", async () => {
    const { extractScheme } = await import(`${SRC}lib/generator/context.ts`);
    assert.equal(extractScheme("", "body{background:#101010} a{--page-bg: rgba(0, 0, 0, .9);color:#fff}"), "dark");
    assert.equal(extractScheme("<style>:root{--background-soft:white}</style><p style='background-color:#fafafa'>"), "light");
    assert.equal(extractScheme("", "a{color:#000;--ink:#000}"), undefined);
    for (const css of [` --${"bg".repeat(100_000)}`, " background:rgb(".repeat(40_000)]) {
      const t = performance.now();
      extractScheme("", css);
      const ms = performance.now() - t;
      assert.ok(ms < 1000, `${css.slice(0, 12)} ${ms | 0} ms`);
    }
  });

  test("colours written with a variable inside are read", async () => {
    const { extractColors, extractScheme } = await import(`${SRC}lib/generator/context.ts`);
    const css = "body{background-color:rgb(10 10 10/var(--tw-bg-opacity))} a{color:rgb(0 169 224/var(--tw-text-opacity))}";
    assert.equal(extractScheme("", css), "dark");
    assert.deepEqual(extractColors("", 6, css), ["#00a9e0"]);
  });

  test("a page or stylesheet full of beginnings without an end is read at once", async () => {
    const { extractContext } = await import(`${SRC}lib/generator/context.ts`);
    const { readPage, pickColors, extractLogoCandidates } = await import(`${SRC}lib/generator/brand.ts`);
    const url = new URL("https://a.test/");
    const read = (html, css) => {
      const site = extractContext(html, url, css);
      const page = readPage(html, [{ css }], site);
      return [pickColors(page), extractLogoCandidates(html, page, site)];
    };
    read("<p>warm", "a{color:red}");
    const page = ["a", "a.", "1", "<", "<!--", "<title>", "<style>", "<script>", "<script type=", "<svg>", "<noscript>", "<header>", "<nav>", "<a ", "<meta ", "<link ", "<img ", "<br "];
    const sheet = ["@font-face{", "hsl(", "background:rgb(", "button{background:rgba("];
    const bomb = `:root{${Array.from({ length: 7 }, (_, i) => `--v${i}:${`var(--v${i + 1}) `.repeat(20)};`).join("")}--v7:#abcdef;background:var(--v0)}`;
    for (const [what, html, css] of [...page.map((u) => [u, u.repeat(250_000 / u.length), ""]), ...sheet.map((u) => [u, "", u.repeat(500_000 / u.length)]), ["variables in variables", "", bomb], ["a long gap in a variable", "", `body{background:var(--a,${" ".repeat(400_000)}x}`]]) {
      const t = performance.now();
      read(html, css);
      const ms = performance.now() - t;
      assert.ok(ms < 1000, `${what} ${ms | 0} ms`);
    }
  });

  test("what a normal page says is still found", async () => {
    const { extractContext } = await import(`${SRC}lib/generator/context.ts`);
    const { readPage, pickColors, extractLogoCandidates } = await import(`${SRC}lib/generator/brand.ts`);
    const mark = `<svg class="logo" viewBox="0 0 9 9"><title>Acme</title><path d="M0 0${"h9v9".repeat(60)}"/></svg>`;
    const html = `<head><title>Acme &amp; Sons | Bakery</title><meta name="theme-color" content="constructor"><style>:root{--brand:#0a7d4f}body{background:#fffdf5;font-family:"Lora",serif}</style>
      <script type="application/ld+json">{"logo":{"@type":"ImageObject","url":"/mark.png"}}</script></head>
      <body><!-- <p>old@acme.test</p> --><header><a href="/">${mark}</a><nav><a href="https://www.instagram.com/acme/">Us</a></nav></header><h1>Fresh bread</h1><p>Write to hello@acme.co or call +44 20 7946 0958.</p></body>`;
    const url = new URL("https://acme.co/");
    const site = extractContext(html, url, "");
    assert.deepEqual([site.title, site.emails, site.phones, site.fonts, site.scheme], ["Acme & Sons | Bakery", ["hello@acme.co"], ["+44 20 7946 0958"], ["Lora"], "light"]);
    assert.equal(site.text, "Us . Fresh bread. Write to hello@acme.co or call +44 20 7946 0958.");
    assert.deepEqual(site.socials, [{ platform: "instagram", url: "https://www.instagram.com/acme" }]);
    // The page's own <style> comes with its stylesheets, as fetchSitePage() hands them over.
    const page = readPage(html, [{ css: html.match(/<style>([^<]*)</)[1] }], site);
    const { background, bodyFont } = page.tokens;
    assert.deepEqual({ primary: pickColors(page, [], background).primary, background, bodyFont }, { primary: "#0a7d4f", background: "#fffdf5", bodyFont: "Lora" });
    const [drawn, schema, ...more] = extractLogoCandidates(html, page, site);
    assert.deepEqual([drawn.source, drawn.lost], ["header", []]);
    assert.match(drawn.svg, /^<svg [^<>]*viewBox="0 0 9 9".*<path d="M0 0(h9v9){60}"/i);
    assert.deepEqual([schema, more], [{ source: "schema", url: "https://acme.co/mark.png" }, []]);
  });

  test("a website's logo belongs to no account, since one read serves everybody, and is kept whole", async (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), "pocket-cards-logo-"));
    const shape = `d="M0 0${"h9v9".repeat(40)}"/></svg>`;
    const pages = {
      "/": '<link rel="icon" href="/logo.svg">', "/logo.svg": `<svg xmlns="http://www.w3.org/2000/svg"><path fill="#a33" ${shape}`,
      "/plain": '<link rel="icon" href="/plain.svg">', "/plain.svg": `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><path ${shape}`,
    };
    const web = http.createServer((q, s) => s.writeHead(pages[q.url] ? 200 : 404, { "content-type": q.url.endsWith(".svg") ? "image/svg+xml" : "text/html" }).end(pages[q.url]));
    await new Promise((r) => web.listen(0, "127.0.0.1", r));
    // Every request goes to the server above; the guards refuse a local address given by name.
    const real = http.request, before = process.env.POCKET_CARDS_DATA_DIR;
    http.request = (u, o, cb) => real({ host: "127.0.0.1", port: web.address().port, path: u.pathname, signal: o.signal, agent: false }, cb);
    syncBuiltinESMExports();
    process.env.POCKET_CARDS_DATA_DIR = dir;
    t.after(() => {
      http.request = real;
      syncBuiltinESMExports();
      if (before === undefined) delete process.env.POCKET_CARDS_DATA_DIR; else process.env.POCKET_CARDS_DATA_DIR = before;
      web.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const { analyzeBrand } = await import(`${SRC}lib/generator/brand.ts`);
    const { profile } = await analyzeBrand("http://logo.test/", "first-reader");
    const { uploads } = JSON.parse(readFileSync(path.join(dir, "db.json"), "utf8"));
    assert.deepEqual(uploads.map((u) => [`/api/files/${u.id}`, u.ownerId]), [[profile.logoUrl, "system"]]);
    // Without a colour of its own a logo is the browser's black, also behind an <?xml?> line. It is known
    // to be dark, so a card can repaint it where black would not show.
    const { profile: plain } = await analyzeBrand("http://logo.test/plain");
    assert.equal(plain.logoTone, "dark");
    assert.match(readFileSync(path.join(dir, "uploads", `${plain.logoUrl.split("/").pop()}.svg`), "utf8"), /^<svg [^<>]*>(<g>)?<path d="M0 0(h9v9){40}"\/>(<\/g>)?<\/svg>$/);
  });
});

describe("account deletion, reports and app pages", () => {
  test("deleting an account needs the password and removes everything it owned", async () => {
    const owner = await newUser("Leaving Owner");
    const friend = await newUser("Staying Friend");
    const spec = await sampleSpec(owner.c);
    const card = (await owner.c.post("/api/cards", { name: "Going away", spec })).json.data;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "logo.png");
    const upload = (await owner.c.post("/api/uploads", form)).json.data;
    const design = (await owner.c.post("/api/gallery", { cardId: card.id, name: `Leaving ${uniq()}` })).json.data;
    created(await friend.c.post("/api/holder", { slug: card.slug }));

    assert.equal((await owner.c.post("/api/account/delete", { password: "not-the-password" })).status, 401);
    assert.ok((await owner.c.get("/api/me")).json.data, "a wrong password deletes nothing");
    assert.equal((await owner.c.post("/api/account/delete", {})).status, 400);

    assert.equal((await owner.c.post("/api/account/delete", { password: owner.password })).status, 200);
    assert.equal((await owner.c.get("/api/me")).json.data, null);
    assert.equal((await client().post("/api/auth/login", { email: owner.email, password: owner.password })).status, 401);
    assert.equal((await client().get(`/api/share/${card.slug}`)).status, 404);
    assert.equal((await fetch(`${BASE}${upload.url}`)).status, 404);
    assert.equal((await friend.c.get("/api/holder")).json.data.used, 0);
    assert.ok(!(await friend.c.get("/api/gallery")).json.data.some((d) => d.id === design.id));
    // The address is free again.
    assert.equal((await client().post("/api/auth/signup", { name: "Back Again", email: owner.email, password: "another-long-pass" }, { "x-forwarded-for": "198.18.77.1" })).status, 201);
  });

  test("an account can be deleted without signing in, with its email and password", async () => {
    const u = await newUser("Web Deleter");
    const anon = client();
    assert.equal((await anon.post("/api/account/delete", { password: u.password })).status, 400);
    assert.equal((await anon.post("/api/account/delete", { email: u.email, password: "wrong-password-1" })).status, 401);
    assert.equal((await anon.post("/api/account/delete", { email: "nobody@example.com", password: u.password })).status, 401);
    assert.equal((await anon.post("/api/account/delete", { email: u.email.toUpperCase(), password: u.password })).status, 200);
    assert.equal((await u.c.get("/api/me")).json.data, null, "its old session no longer works");
  });

  test("reports: anyone can flag a card or a design; bad input is refused", async () => {
    const spec = await sampleSpec(alice.c);
    const card = (await alice.c.post("/api/cards", { name: "Reportable", spec })).json.data;
    const design = (await alice.c.post("/api/gallery", { cardId: card.id, name: `Reportable ${uniq()}` })).json.data;
    const ip = { "x-forwarded-for": `198.18.60.${Math.floor(Math.random() * 250)}` };
    assert.equal((await client().post("/api/reports", { kind: "card", target: card.slug, reason: "spam", details: "Looks like a scam" }, ip)).status, 201);
    assert.equal((await bob.c.post("/api/reports", { kind: "design", target: design.id, reason: "impersonation" }, ip)).status, 201);
    assert.equal((await client().post("/api/reports", { kind: "card", target: "no-such-card", reason: "spam" }, ip)).status, 404);
    assert.equal((await client().post("/api/reports", { kind: "card", target: card.slug, reason: "because" }, ip)).status, 400);
    assert.equal((await client().post("/api/reports", { kind: "card", target: card.slug, reason: "other", details: "x".repeat(1001) }, ip)).status, 400);
    if (SERVER_LOG) assert.match(readFileSync(SERVER_LOG, "utf8"), /\[report\] Card "/);
    let last;
    for (let i = 0; i < 12; i++) last = await client().post("/api/reports", { kind: "card", target: card.slug, reason: "spam" }, { "x-forwarded-for": "198.18.61.1" });
    assert.equal(last.status, 429, "reports are rate limited per address");
  });

  test("privacy, terms and delete-account pages render without signing in", async () => {
    for (const [path, text] of [["/privacy", "Privacy Policy"], ["/terms", "Terms of Use"], ["/account/delete", "Delete your Pocket Cards account"]]) {
      const r = await fetch(`${BASE}${path}`);
      assert.equal(r.status, 200, path);
      assert.ok((await r.text()).includes(text), `${path} shows its title`);
    }
  });

  test("Android link verification file is valid JSON for the app's package", async () => {
    const r = await fetch(`${BASE}/.well-known/assetlinks.json`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /application\/json/);
    const body = await r.json();
    assert.ok(Array.isArray(body) && body.length === 1);
    assert.equal(body[0].target.package_name, "com.pocketcards.app");
    assert.deepEqual(body[0].relation, ["delegate_permission/common.handle_all_urls"]);
    for (const f of body[0].target.sha256_cert_fingerprints) assert.match(f, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });
});
