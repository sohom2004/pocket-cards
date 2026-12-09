// API integration tests. Run with `npm test` (see tests/run.mjs), which starts a throwaway server.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

  test("generate works offline and custom mode needs premium", async () => {
    const spec = await sampleSpec(alice.c);
    assert.ok(spec.palette && spec.content);
    const r = await alice.c.post("/api/generate", { mode: "custom", customPrompt: "a guitar pick" });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, "premium_required");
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

  test("website analyser needs sign-in", async () => {
    assert.equal((await client().post("/api/brand", { website: "https://example.com" })).status, 401);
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
