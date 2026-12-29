// Hosted storage: what one instance saves must be visible to the next request on another one.
// Run with `npm run test:hosted` (see tests/run-hosted.mjs).
import { test, describe } from "node:test";
import assert from "node:assert/strict";

// A and B have the AI off; AI is a third instance whose model never answers (tests/mock-model.mjs).
const [A, B, AI] = (process.env.INSTANCE_URLS ?? "http://localhost:3110,http://localhost:3111,http://localhost:3113").split(",");
const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:3112";
const MODEL = process.env.MODEL_URL ?? "http://127.0.0.1:3114";
const uniq = () => Math.random().toString(36).slice(2, 10);

/** State-table requests since the last call. */
const storeCalls = async () => (await fetch(`${MOCK}/__calls`)).json();
/** The model request whose prompt contains `text`, if it has arrived. */
const modelCall = async (text) => (await (await fetch(`${MODEL}/__calls`)).json()).find((c) => c.body.includes(text));

/** Asks `check` again until it gives a truthy answer, and returns that. */
async function until(what, check) {
  for (const end = Date.now() + 5000; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) {
    const found = await check();
    if (found) return found;
  }
  assert.fail(`gave up waiting: ${what}`);
}

/** One simulated browser; every call names the instance that serves it. */
function client() {
  let cookie = "";
  return async function call(base, method, path, body, init) {
    const headers = { accept: "application/json", "x-forwarded-for": `198.18.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}` };
    if (cookie) headers.cookie = cookie;
    const raw = body === undefined || body instanceof FormData || body instanceof ReadableStream;
    if (body !== undefined && !(body instanceof FormData)) headers["content-type"] = "application/json";
    const res = await fetch(base + path, { method, headers, body: raw ? body : JSON.stringify(body), ...init });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(";");
      const [name, value] = pair.split("=");
      if (name === "pc_session") cookie = value ? `pc_session=${value}` : "";
    }
    return { status: res.status, json: await res.json().catch(() => null) };
  };
}

async function signup(call, base, name) {
  const r = await call(base, "POST", "/api/auth/signup", { name, email: `t-${uniq()}@example.com`, password: `pw-${uniq()}-long` });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json.data;
}

describe("two instances share one store", () => {
  test("a sign-in on one instance is honoured by the other straight away", async () => {
    const call = client();
    // Both instances have a copy in memory before the sign-up happens.
    await call(A, "GET", "/api/gallery");
    await call(B, "GET", "/api/gallery");
    const user = await signup(call, A, "Hosted User");
    const me = await call(B, "GET", "/api/me");
    assert.equal(me.json.data?.id, user.id);
    assert.equal((await call(B, "GET", "/api/holder")).status, 200);
  });

  test("a card added to a holder on one instance shows in the holder on the other", async () => {
    const alice = client();
    const bob = client();
    await signup(alice, A, "Alice Owner");
    await signup(bob, B, "Bob Collector");
    const gen = await alice(B, "POST", "/api/generate", { description: "minimal architecture studio", variants: 1 });
    assert.equal(gen.status, 200, JSON.stringify(gen.json));
    const made = await alice(A, "POST", "/api/cards", { name: "Alice card", spec: gen.json.data.variants[0].spec });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const card = made.json.data;
    assert.equal((await alice(B, "GET", "/api/cards")).json.data.length, 1);

    // Bob opens the shared card on B, adds it on A, and looks at his holder on B.
    assert.equal((await bob(B, "GET", `/api/share/${card.slug}`)).json.data.inHolder, false);
    assert.equal((await bob(A, "POST", "/api/holder", { slug: card.slug })).status, 201);
    const holder = await bob(B, "GET", "/api/holder");
    assert.deepEqual(holder.json.data.entries.map((e) => e.cardId), [card.id]);
    assert.equal((await bob(B, "GET", `/api/share/${card.slug}`)).json.data.inHolder, true);

    // Note written on B, read on A; removed on A, gone on B.
    assert.equal((await bob(B, "PATCH", `/api/holder/${card.id}`, { note: "met at the conference" })).status, 200);
    assert.equal((await bob(A, "GET", "/api/holder")).json.data.entries[0].note, "met at the conference");
    assert.equal((await bob(A, "DELETE", `/api/holder/${card.id}`)).status, 200);
    assert.equal((await bob(B, "GET", "/api/holder")).json.data.used, 0);
  });

  test("a request reads the store once, and a save adds one write", async () => {
    const call = client();
    await signup(call, A, "Counting User");
    const gen = await call(A, "POST", "/api/generate", { description: "bakery", variants: 1, quick: true });
    await storeCalls();
    assert.equal((await call(A, "GET", "/api/cards")).status, 200);
    assert.deepEqual((await storeCalls()).map((c) => c.split(" ")[0]), ["GET"]);
    assert.equal((await call(A, "POST", "/api/cards", { name: "One", spec: gen.json.data.variants[0].spec })).status, 201);
    assert.deepEqual((await storeCalls()).map((c) => c.split(" ")[0]), ["GET", "PATCH"]);
    assert.equal((await call(B, "GET", "/api/cards")).json.data.length, 1);
  });

  test("artwork that would be refused today stays on a card that has it, and is refused clearly on any other", async () => {
    const call = client();
    await signup(call, A, "Custom Owner");
    assert.equal((await call(A, "PATCH", "/api/settings", { premium: true })).status, 200);
    const gen = await call(A, "POST", "/api/generate", { description: "bakery", variants: 1, quick: true });
    const shape = (artwork) => ({ ...gen.json.data.variants[0].spec, format: "custom", customShape: { path: "M0 0H889V508H0Z", viewBox: { w: 889, h: 508 }, artwork } });
    const plain = '<circle r="9" fill="#a33"/>';
    const heavy = `<defs><g id="t">${'<path d="M0 0L9 9"/>'.repeat(300)}</g></defs>${'<use href="#t"/>'.repeat(290)}`;
    const made = await call(A, "POST", "/api/cards", { name: "Custom", spec: shape(plain) });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const { id } = made.json.data;
    // As if saved before the rules changed.
    const state = `${MOCK}/rest/v1/pocket_cards_state`;
    const [{ doc, version }] = await (await fetch(state)).json();
    doc.cards.find((c) => c.id === id).spec.customShape.artwork = heavy;
    await fetch(`${state}?version=eq.${version}`, { method: "PATCH", body: JSON.stringify({ doc, version: version + 1 }) });

    const saved = await call(B, "PATCH", `/api/cards/${id}`, { name: "Renamed", spec: shape(heavy) });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    assert.equal(saved.json.data.spec.customShape.artwork, heavy);
    for (const [method, path] of [["POST", "/api/cards"], ["PATCH", `/api/cards/${id}`]]) {
      const r = await call(A, method, path, { name: "New", spec: shape(heavy + plain) });
      assert.deepEqual([r.status, r.json.error], [400, "artwork_not_accepted"]);
      assert.match(r.json.message, /too complex/);
    }
    const resized = { ...shape(heavy), customShape: { ...shape(heavy).customShape, viewBox: { w: 60, h: 60 } } };
    assert.equal((await call(A, "PATCH", `/api/cards/${id}`, { spec: resized })).json.error, "artwork_not_accepted", "the same drawing in another box is a new one");
    const [card] = (await call(A, "GET", "/api/cards")).json.data;
    assert.deepEqual([card.name, card.spec.customShape.artwork], ["Renamed", heavy], "a refused save changes nothing");
    assert.equal((await call(A, "PATCH", `/api/cards/${id}`, { spec: shape(plain) })).json.data.spec.customShape.artwork, plain);
  });

  test("writes racing on both instances are all kept", async () => {
    const alice = client();
    await signup(alice, A, "Racing Owner");
    const gen = await alice(A, "POST", "/api/generate", { description: "bakery", variants: 1 });
    const spec = gen.json.data.variants[0].spec;
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => alice(i % 2 ? A : B, "POST", "/api/cards", { name: `Card ${i}`, spec })));
    for (const r of results) assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal((await alice(A, "GET", "/api/cards")).json.data.length, 8);
    assert.equal((await alice(B, "GET", "/api/cards")).json.data.length, 8);
  });
});

describe("requests that reach the AI", () => {
  test("a picture saved after the request read the store still reaches the model", async (t) => {
    const call = client();
    await signup(call, A, "Late Picture");
    const leave = new AbortController();
    t.after(() => leave.abort());

    // The session check reads the store as soon as the request starts. Holding back the rest of
    // the body keeps the request on that copy while the picture is saved, which is what happens
    // to a request that joins a website read another request started.
    await storeCalls();
    const description = `studio ${uniq()}`;
    let body;
    const stream = new ReadableStream({ start: (c) => { body = c; } });
    body.enqueue(new TextEncoder().encode("{"));
    call(AI, "POST", "/api/generate", stream, { duplex: "half", signal: leave.signal }).catch(() => {});
    await until("the request reads the store", async () => (await storeCalls()).length > 0);

    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "logo.png");
    const saved = await call(A, "POST", "/api/uploads", form);
    assert.equal(saved.status, 201, JSON.stringify(saved.json));

    const rest = { description, variants: 1, referenceImageUrl: saved.json.data.url, preferences: { effect: "image" } };
    body.enqueue(new TextEncoder().encode(JSON.stringify(rest).slice(1)));
    body.close();
    const asked = await until("the model is asked", () => modelCall(description));
    assert.ok(asked.body.includes(`data:image/png;base64,${png.toString("base64")}`), "the model was asked without the picture");
  });

  test("the model call ends when the person leaves", async (t) => {
    const call = client();
    await signup(call, A, "Leaving User");
    const leave = new AbortController();
    t.after(() => leave.abort());
    const description = `bakery ${uniq()}`;
    call(AI, "POST", "/api/generate", { description }, { signal: leave.signal }).catch(() => {});
    const asked = await until("the model is asked", () => modelCall(description));
    assert.equal(asked.open, true);
    leave.abort();
    await until("the model call ends", async () => !(await modelCall(description)).open);
  });
});
