// Hosted storage: what one instance saves must be visible to the next request on another one.
// Run with `npm run test:hosted` (see tests/run-hosted.mjs).
import { test, describe } from "node:test";
import assert from "node:assert/strict";

const [A, B] = (process.env.INSTANCE_URLS ?? "http://localhost:3110,http://localhost:3111").split(",");
const uniq = () => Math.random().toString(36).slice(2, 10);

/** One simulated browser; every call names the instance that serves it. */
function client() {
  let cookie = "";
  return async function call(base, method, path, body) {
    const headers = { accept: "application/json", "x-forwarded-for": `198.18.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}` };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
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
