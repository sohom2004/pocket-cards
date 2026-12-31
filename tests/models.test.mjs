// Which AI model answers a generation: switching away from slow and failing models, what each one
// is sent, and the queue. Runs the generator from source against tests/mock-model.mjs, no server.
//
// Contents (line):
//     77  switching models
//    227  remembering bad models
//    316  the queue
//    467  what a model may put on a card
//    493  one model
//    516  NVIDIA
//    577  pictures
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { SRC } from "./ts-loader.mjs";
import { reply, startMockModel } from "./mock-model.mjs";

const SWITCH_AFTER = 300;
const dataDir = mkdtempSync(path.join(tmpdir(), "pocket-cards-models-"));
Object.assign(process.env, { LLM_SWITCH_AFTER_MS: String(SWITCH_AFTER), LLM_TIMEOUT_MS: "10000", POCKET_CARDS_DATA_DIR: dataDir });
for (const name of ["LLM_CONCURRENCY", "LLM_VISION", "LLM_FALLBACK_MODELS", "SUPABASE_URL", "SUPABASE_SECRET_KEY"]) delete process.env[name];

const NVIDIA = "https://integrate.api.nvidia.com/v1";
const realFetch = globalThis.fetch;
let mock, local, generateCards, llmConfig;
const lines = [];
const realInfo = console.info;

before(async () => {
  mock = await startMockModel(0);
  local = `http://127.0.0.1:${mock.address().port}/v1`;
  // NVIDIA's address leads to the stand-in too, so what is special about NVIDIA can be tested.
  globalThis.fetch = (url, init) => realFetch(String(url).replace(NVIDIA, local), init);
  console.info = (line) => lines.push(line);
  ({ generateCards } = await import(`${SRC}lib/generator/index.ts`));
  ({ llmConfig } = await import(`${SRC}lib/server/settings.ts`));
});
after(() => {
  globalThis.fetch = realFetch;
  console.info = realInfo;
  mock.closeAllConnections();
  mock.close();
  rmSync(dataDir, { recursive: true, force: true });
});
afterEach(() => {
  for (const name of ["LLM_CONCURRENCY", "LLM_VISION", "LLM_FALLBACK_MODELS"]) delete process.env[name];
  mock.hangUp(); // so requests a broken build leaves open don't fill the queue for the next test
  mock.calls.length = lines.length = 0;
});

let count = 0;
/** Sets up a provider whose models give these answers, in this order. Names are new each time: the app remembers bad models. */
function chain(...answers) {
  const names = answers.map(() => `m${++count}`);
  names.forEach((n, i) => { mock.answers[n] = answers[i]; });
  Object.assign(process.env, { LLM_BASE_URL: local, LLM_API_KEY: "secret-key", LLM_MODEL: names[0], LLM_FALLBACK_MODELS: names.slice(1).join(",") });
  return names;
}
/** Nothing here takes 3 s unless it is stuck, so that is a failure, long before the app's own limit. */
async function generate(request = {}, signal, patience = 3000) {
  const t = performance.now();
  const stuck = AbortSignal.timeout(patience);
  const out = await generateCards({ description: "neighbourhood bakery", content: { name: "Ada Baker" }, variants: 3, ...request }, { premium: true, llm: llmConfig(), signal: signal ? AbortSignal.any([signal, stuck]) : stuck });
  if (stuck.aborted) assert.fail(`stuck: no answer in ${patience} ms; ${lines.join("; ")}`);
  return { ...out, ms: performance.now() - t, by: out.source === "llm" ? out.variants[0].name.replace("by ", "") : null };
}
const asked = () => mock.calls.map((c) => JSON.parse(c.body));
const askedModels = () => asked().map((b) => b.model);
const stillOpen = () => mock.calls.filter((c) => c.open).length;
async function until(what, check) {
  for (const end = Date.now() + 3000; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) if (check()) return;
  assert.fail(`gave up waiting: ${what}`);
}

describe("switching models", () => {
  test("a model that hangs is overtaken by the next one, and its request is closed", async () => {
    const [slow, good] = chain(undefined, reply.good);
    const r = await generate();
    assert.equal(r.by, good);
    assert.ok(r.ms >= SWITCH_AFTER * 0.9 && r.ms < 2000, `${r.ms} ms`);
    assert.deepEqual(askedModels(), [slow, good]);
    assert.equal(r.warnings, undefined);
    await until("the slow request is closed", () => stillOpen() === 0);
  });

  test("a slow model that still answers first wins", async () => {
    const [first] = chain(reply.after(SWITCH_AFTER * 2, reply.good), undefined);
    assert.equal((await generate()).by, first);
    await until("the other request is closed", () => stillOpen() === 0);
  });

  for (const [what, bad, requests] of [
    ["is gone (404)", reply.status(404), 1],
    ["is retired (410)", reply.status(410), 1],
    ["refuses the key (401)", reply.status(401), 1],
    ["is rate limited (429)", reply.status(429, { "retry-after": "20" }), 1],
    ["is overloaded (503)", reply.status(503), 1],
    ["is overloaded (529)", reply.status(529), 1],
    ["spends its answer on thinking", reply.thinkingOnly, 1],
    ["answers nothing", reply.text(""), 1],
    ["writes no JSON, twice", reply.text("Sure! Here are three lovely cards."), 2],
    ["sends variants that chose nothing", reply.text('{"variants":[{},null,"x",{"recipe":7},{"idea":"surprise","graphic":"unicorn"}]}'), 2],
    ["sends JSON of the wrong shape", reply.text('[1,2,{"variants":"none"}]'), 2],
  ]) {
    test(`a model that ${what} is replaced at once`, async () => {
      const [broken, good] = chain(bad, reply.good);
      const r = await generate();
      assert.equal(r.by, good);
      assert.ok(r.ms < SWITCH_AFTER, `waited ${r.ms} ms`);
      assert.deepEqual(askedModels(), [...Array(requests).fill(broken), good]);
    });
  }

  for (const [what, request] of [
    ["a photo background", { referenceImageUrl: "https://example.com/bread.jpg", preferences: { effect: "image" } }],
    ["a custom shape", { mode: "custom", customPrompt: "a loaf" }],
  ]) {
    test(`${what} gives a model more time, as its answer is longer`, async () => {
      const [first, second] = chain(reply.after(SWITCH_AFTER * 1.5, reply.goodSpec), reply.goodSpec);
      assert.equal((await generate(request)).by, first);
      assert.deepEqual(askedModels(), [first]);
      mock.answers[first] = undefined;
      const r = await generate(request);
      assert.equal(r.by, second);
      assert.ok(r.ms >= SWITCH_AFTER * 3 && r.ms < SWITCH_AFTER * 5, `${r.ms} ms`);
    });
  }

  for (const [what, empty] of [
    ["an empty card", '{"variants":[{}]}'],
    ["cards that only have a name", '{"variants":[{"name":"Loaf","spec":{}},{"name":"Crust","spec":{"palette":{},"layout":" ","background":null}}]}'],
  ]) for (const [path, request] of [["a custom shape", { mode: "custom", customPrompt: "a loaf" }], ["a photo background", { referenceImageUrl: "/api/files/bread00000000000", preferences: { effect: "image" } }], ["ideas", {}]]) {
    test(`${path}: ${what} is not an answer, so the next model makes the cards`, async () => {
      const [lazy, good] = chain(reply.text(empty), path === "ideas" ? reply.good : reply.goodSpec);
      const r = await generate(request);
      assert.equal(r.by, good);
      assert.deepEqual(askedModels(), [lazy, lazy, good], "one repair round first");
      assert.ok(r.variants.every((v) => v.name !== "Untitled design"));
    });
  }

  test("an empty card between good ones is left out", async () => {
    chain((body) => { const a = reply.goodSpec(body), c = a.json.choices[0].message, v = JSON.parse(c.content).variants; c.content = JSON.stringify({ variants: [{}, v[0], { spec: {} }, v[1]] }); return a; });
    const r = await generate({ mode: "custom", customPrompt: "a loaf", variants: 2 });
    assert.equal(r.source, "llm");
    assert.deepEqual(r.variants.map((v) => v.spec.layout), ["stacked", "split"]);
  });

  test("one good card is kept; those without layout, type and colours make room for built-in ones", async () => {
    const half = [{ name: "Only a shape", spec: { customShape: { path: "M0 0H90V50H0Z", w: 90, h: 50 } } }, { name: "Only a ground", spec: { background: { effect: "aurora" } } }];
    chain((body) => { const a = reply.goodSpec(body), c = a.json.choices[0].message; c.content = JSON.stringify({ variants: [half[0], JSON.parse(c.content).variants[1], half[1]] }); return a; });
    const r = await generate({ mode: "custom", customPrompt: "a loaf" });
    assert.deepEqual([r.source, r.variants.length, r.variants[0].spec.layout], ["llm", 3, "split"]);
    assert.ok(r.variants.every((v) => !v.name.startsWith("Only")), r.variants.map((v) => v.name).join());
    assert.match(r.warnings.join(), /1 of 3/);
  });

  test("a model that repairs its answer is not replaced", async () => {
    const [model] = chain(reply.inTurn(reply.text("{oops"), reply.good), reply.good);
    assert.equal((await generate()).by, model);
    assert.deepEqual(askedModels(), [model, model]);
  });

  test("a model that loses in the same moment leaves nothing behind in the winner's answer", async (t) => {
    const custom = { mode: "custom", customPrompt: "a loaf" };
    const messy = reply.text(JSON.stringify({ variants: [{ name: "Loser", spec: { layout: "split", customShape: { path: "bad" }, background: { effect: "image" } } }] }));
    chain(messy);
    assert.ok((await generate(custom)).warnings?.length, "this answer leads to notes when it wins");
    chain(reply.goodSpec);
    const alone = await generate(custom);
    const [winner, loser] = chain(reply.goodSpec, messy);
    // Both answers are read in the same breath, so the loser's cards are made before anyone can stop it.
    let read;
    const together = new Promise((r) => { read = r; });
    t.mock.method(globalThis, "fetch", async (_url, { body }) => {
      const asked = JSON.parse(body);
      if (asked.model === loser) setTimeout(read, 20);
      return { ok: true, status: 200, headers: new Headers(), text: () => together.then(() => JSON.stringify(mock.answers[asked.model](asked).json)) };
    });
    const r = await generate(custom);
    await new Promise((done) => setTimeout(done, 20));
    assert.equal(r.by, winner);
    assert.deepEqual([r.warnings, r.variants.map((v) => v.spec)], [alone.warnings, alone.variants.map((v) => v.spec)]);
  });

  test("odd fields in an answer still make cards", async () => {
    chain(reply.text(JSON.stringify({ variants: [{ idea: "lettering", graphic: "constructor", others: 7, layout: 5, tone: null, brand: "url(x)", title: "x".repeat(50_000), tagline: ["a"], name: { a: 1 } }] })));
    const r = await generate();
    assert.deepEqual([r.source, r.variants.length], ["llm", 3]);
  });

  test("when every model fails there are built-in cards, a plain note, and the reasons in the log", async () => {
    const names = chain(reply.status(404), reply.text("no"), reply.status(401));
    const r = await generate();
    assert.deepEqual([r.source, r.variants.length, r.warnings.length], ["fallback", 3, 1]);
    assert.match(r.warnings[0], /built-in designs/);
    assert.doesNotMatch(r.warnings[0], /LLM|404|JSON|model/);
    assert.equal(lines.length, 3);
    names.forEach((n, i) => assert.match(lines[i], new RegExp(`model=${n} ms=\\d+ outcome=.*(${["404", "not valid JSON", "401"][i]})`)));
    assert.doesNotMatch(lines.join(), /secret-key|bakery|Ada/);
  });

  test("when every model hangs, the time limit ends them all", async () => {
    chain(undefined, undefined);
    const r = await generate({}, undefined, 11_000); // LLM_TIMEOUT_MS can't go below 10 s
    assert.equal(r.source, "fallback");
    assert.ok(r.ms < 11_000, `${r.ms} ms`);
    await until("both requests are closed", () => stillOpen() === 0);
    assert.equal(lines.filter((l) => l.includes("outcome=out of time")).length, 2);
  });

  test("when the caller leaves, every open request is closed and no other model starts", async () => {
    chain(undefined, undefined, reply.good);
    const leave = new AbortController();
    const done = generate({}, leave.signal);
    await until("two models are working", () => stillOpen() === 2);
    leave.abort();
    await done;
    await until("both requests are closed", () => stillOpen() === 0);
    await new Promise((r) => setTimeout(r, SWITCH_AFTER * 1.5));
    assert.equal(mock.calls.length, 2);
  });
});

describe("remembering bad models", () => {
  test("a model that had only just started when it lost is not a bad one", async () => {
    const [late, justStarted, third] = chain(reply.after(SWITCH_AFTER * 1.5, reply.good), undefined, reply.good);
    assert.equal((await generate()).by, late);
    assert.deepEqual(askedModels(), [late, justStarted]);
    mock.answers[late] = reply.status(404);
    mock.answers[justStarted] = reply.good;
    mock.calls.length = 0;
    assert.equal((await generate()).by, justStarted);
    assert.ok(!askedModels().includes(third));
  });

  test("a good answer clears the mark", async () => {
    const bad = reply.status(503);
    const [first, second, third] = chain(bad, reply.inTurn(bad, reply.good), reply.inTurn(reply.good, bad));
    assert.equal((await generate()).by, third);
    assert.equal((await generate()).by, second);
    mock.calls.length = 0;
    assert.equal((await generate()).by, second);
    assert.deepEqual(askedModels(), [second], `${first} is still marked`);
  });

  for (const status of [400, 422, 429]) {
    test(`one person's refused request (${status}) doesn't put the model back for others`, async () => {
      const refuse = (body) => (JSON.stringify(body.messages).includes("odd one") ? reply.status(status)() : reply.good(body));
      const [best, second] = chain(refuse, reply.good);
      assert.equal((await generate({ description: "the odd one" })).by, second);
      assert.equal((await generate()).by, best);
    });
  }

  test("people who arrive once a model is known to be slow don't wait for it", async () => {
    const [slow, good] = chain(undefined, reply.after(SWITCH_AFTER / 2, reply.good));
    const first = generate();
    await until("the second model is asked", () => askedModels().includes(good));
    mock.calls.length = 0;
    assert.equal((await generate()).by, good);
    assert.ok(!askedModels().includes(slow));
    await first;
  });

  test("the next request starts with a healthy model, and a bad one is still tried last", async () => {
    const [slow, gone, good] = chain(undefined, reply.status(404), reply.good);
    assert.equal((await generate()).by, good);
    mock.calls.length = 0;
    const second = await generate();
    assert.deepEqual([second.by, askedModels()], [good, [good]]);
    assert.ok(second.ms < SWITCH_AFTER);

    mock.answers[good] = reply.status(500);
    mock.answers[slow] = reply.good;
    mock.calls.length = 0;
    assert.equal((await generate()).by, slow);
    assert.deepEqual(askedModels(), [good, slow]);
    assert.ok(!askedModels().includes(gone));
  });

  test("slow or useless for one kind of work is not bad for the other, gone is gone for both", async () => {
    const custom = { mode: "custom", customPrompt: "a loaf" };
    const either = (body) => (body.max_tokens >= 8000 ? reply.goodSpec(body) : reply.good(body));
    const cardsOnly = (ideas) => (body) => (body.max_tokens >= 8000 ? reply.goodSpec(body) : ideas?.(body));
    for (const ideas of [undefined, reply.text("no cards")]) {
      const [first, second] = chain(cardsOnly(ideas), either);
      assert.equal((await generate()).by, second);
      mock.calls.length = 0;
      assert.equal((await generate(custom)).by, first);
      assert.equal((await generate()).by, second, "still at the back for ideas");
      assert.deepEqual(askedModels(), [first, second]);
    }
    for (const status of [401, 404, 410, 500, 529]) {
      const [, second] = chain(cardsOnly(reply.status(status)), either);
      assert.equal((await generate()).by, second);
      mock.calls.length = 0;
      await generate(custom);
      assert.deepEqual(askedModels(), [second], `${status}`);
    }
  });

  test("a bad mark is forgotten after some minutes", async (t) => {
    const [first] = chain(reply.inTurn(reply.status(503), reply.good), reply.good);
    await generate();
    mock.calls.length = 0;
    const now = Date.now();
    t.mock.method(Date, "now", () => now + 6 * 60_000);
    assert.equal((await generate()).by, first);
    assert.deepEqual(askedModels(), [first]);
  });
});

describe("the queue", () => {
  for (const [limit, people, standIns] of [[undefined, 4, 1], [undefined, 8, 3], ["2", 1, 1], ["2", 4, 3], ["1", 1, 1], ["1", 3, 3]]) {
    test(`${people} at once get AI cards when the first model hangs (LLM_CONCURRENCY ${limit ?? "unset"}, ${standIns} more)`, async () => {
      if (limit) process.env.LLM_CONCURRENCY = limit;
      chain(undefined, ...Array(standIns).fill(reply.good));
      const all = await Promise.all(Array.from({ length: people }, () => generate()));
      assert.deepEqual(all.map((r) => r.source), Array(people).fill("llm"));
      const slowest = Math.max(...all.map((r) => r.ms));
      // One wait for the hung model, not one for each round of people.
      assert.ok(slowest < SWITCH_AFTER * 2, `${slowest} ms`);
      await until("every request is closed", () => stillOpen() === 0);
    });
  }

  for (const [limit, people] of [[undefined, 3], [undefined, 6], ["2", 1], ["1", 1], ["1", 2]]) for (const [what, next] of [["is gone", reply.status(404)], ["answers nonsense", reply.text("no cards")], ["hangs", undefined]]) {
    test(`a slow model that gave its slot away is asked again when the next one ${what} (LLM_CONCURRENCY ${limit ?? "unset"}, ${people} at once)`, async () => {
      if (limit) process.env.LLM_CONCURRENCY = limit;
      chain(reply.after(SWITCH_AFTER * 1.5, reply.good), next);
      const all = await Promise.all(Array.from({ length: people }, () => generate({}, undefined, 9000)));
      assert.deepEqual(all.map((r) => r.source), Array(people).fill("llm"), lines.join("; "));
      await until("every request is closed", () => stillOpen() === 0);
    });
  }

  test("the last model gets more time than the first before it gives its slot back", async () => {
    process.env.LLM_CONCURRENCY = "1";
    const [, last] = chain(undefined, reply.after(SWITCH_AFTER * 2.5, reply.good));
    assert.equal((await generate({}, undefined, 9000)).by, last);
    assert.equal(asked().length, 2);
  });

  test("a last model known to be slow gets no extra time while others wait for the one that answers", async () => {
    process.env.LLM_CONCURRENCY = "1";
    chain(undefined, reply.after(SWITCH_AFTER * 1.2, reply.good));
    const all = await Promise.all(Array.from({ length: 8 }, () => generate({}, undefined, 9900)));
    assert.deepEqual(all.map((r) => r.source), Array(8).fill("llm"), lines.join("; "));
  });

  test("the last model's extra time leaves the first one time for its second go", async () => {
    // One slot, and the times of whole cards: 20 s before the next model starts, 120 s in all, 26 s for the answer.
    const { raceModels } = await import(`${SRC}lib/generator/race.ts`);
    const tick = 15, answers = { slow: 26 * tick };
    let free = true;
    const run = async (model, seat) => {
      while (!free) { seat.onBlocked(); await new Promise((r) => setTimeout(r, 1)); }
      free = false;
      seat.onSend();
      try {
        await new Promise((ok, no) => {
          if (answers[model]) setTimeout(ok, answers[model]);
          seat.signal.addEventListener("abort", () => no(seat.signal.reason), { once: true });
        });
        return model;
      } finally { seat.onDone(); free = true; }
    };
    assert.equal(await raceModels(["slow", "hung", "hung too"], run, { signal: AbortSignal.timeout(120 * tick), limitMs: 120 * tick, switchAfterMs: 20 * tick, job: "cards" }), "slow");
  });

  for (const [limit, most] of [[undefined, 6], ["4", 4]]) {
    test(`at most ${most} requests are open at once (LLM_CONCURRENCY ${limit ?? "unset"})`, async () => {
      if (limit) process.env.LLM_CONCURRENCY = limit;
      let peak = 0;
      chain((body) => { peak = Math.max(peak, stillOpen()); return reply.after(40, reply.good)(body); }, reply.good);
      await Promise.all(Array.from({ length: 12 }, () => generate()));
      assert.equal(peak, most);
    });
  }

  test("with two slots, one person's hung models leave one for the others", async () => {
    process.env.LLM_CONCURRENCY = "2";
    chain(undefined, undefined, undefined, undefined);
    const leave = new AbortController();
    const hog = generate({}, leave.signal);
    await new Promise((r) => setTimeout(r, SWITCH_AFTER * 1.5));
    assert.equal(stillOpen(), 1);
    chain(reply.good);
    const r = await generate();
    assert.equal(r.source, "llm");
    assert.ok(r.ms < SWITCH_AFTER, `waited ${r.ms} ms`);
    leave.abort();
    await hog;
  });

  test("a model waiting as an extra takes the last slot once the one beside it fails", async () => {
    process.env.LLM_CONCURRENCY = "3";
    const busy = [new AbortController(), new AbortController()];
    const hold = (b) => { chain(undefined); return generate({}, b.signal); };
    const others = [hold(busy[0])];
    await until("one slot is taken", () => stillOpen() === 1);
    const names = chain(reply.after(SWITCH_AFTER + 100, reply.status(503)), reply.after(250, reply.status(503)), reply.good);
    const mine = generate();
    await until("the first has failed and the second works", () => lines.some((l) => l.includes(`model=${names[0]} `)));
    others.push(hold(busy[1])); // now all slots are taken, and the third model waits
    assert.equal((await mine).by, names[2]);
    busy.forEach((b) => b.abort());
    await Promise.all(others);
  });

  test("waiting in the queue for a repair round is not the model being slow", async () => {
    process.env.LLM_CONCURRENCY = "2";
    const [model, next] = chain(reply.inTurn(reply.after(50, reply.text("{oops")), reply.after(150, reply.good)), reply.good);
    const repaired = generate();
    await until("the model is asked", () => stillOpen() === 1);
    chain(reply.after(SWITCH_AFTER * 2, reply.good));
    delete process.env.LLM_FALLBACK_MODELS;
    const others = [generate(), generate()];
    assert.equal((await repaired).by, model);
    assert.ok(!askedModels().includes(next));
    await Promise.all(others);
  });

  test("one person's extra models never take the last slot", async () => {
    process.env.LLM_CONCURRENCY = "3";
    chain(undefined, undefined, undefined, undefined);
    const leave = new AbortController();
    const hog = generate({}, leave.signal);
    await until("two models are working", () => stillOpen() === 2);
    await new Promise((r) => setTimeout(r, SWITCH_AFTER * 2));
    assert.equal(stillOpen(), 2, "a third model took the slot kept for others");

    const [other] = chain(reply.good);
    const r = await generate();
    assert.equal(r.by, other);
    assert.ok(r.ms < SWITCH_AFTER, `waited ${r.ms} ms`);
    leave.abort();
    await hog;
  });

  test("with one slot, generations still finish one after the other", async () => {
    process.env.LLM_CONCURRENCY = "1";
    chain(reply.status(404), reply.after(50, reply.good));
    const all = await Promise.all([generate(), generate(), generate()]);
    assert.deepEqual(all.map((r) => r.source), ["llm", "llm", "llm"]);
  });

  test("a person who leaves while waiting gives up the place in the queue", async () => {
    process.env.LLM_CONCURRENCY = "1";
    chain(undefined);
    const [a, b] = [new AbortController(), new AbortController()];
    const first = generate({}, a.signal);
    await until("the slot is taken", () => stillOpen() === 1);
    const second = generate({}, b.signal);
    b.abort();
    await second;
    a.abort();
    await first;
    const [good] = chain(reply.good);
    assert.equal((await generate()).by, good);
  });
});

describe("what a model may put on a card", () => {
  const custom = { mode: "custom", customPrompt: "a loaf" };
  const card = (background) => reply.text(JSON.stringify({ variants: [{ name: "One", spec: { layout: "stacked", palette: { background: "#ffffff", ink: "#111111", muted: "#555555", accent: "#2244aa" }, background } }] }));

  test("stock keeps the palette's ground, whatever colour the model gives it: the words were measured on that", async () => {
    for (const effect of ["paper", "grain"]) {
      chain(card({ effect, colors: ["#000000", "#101010"] }));
      const { palette, background } = (await generate({ ...custom, variants: 1 })).variants[0].spec;
      assert.deepEqual([background.effect, background.colors], [effect, [palette.background]]);
    }
  });

  test("no picture of its own", async () => {
    const theirs = "https://pictures.example/x.jpg", mine = "/api/files/myownphoto00000";
    for (const effect of ["image", "mesh"]) {
      chain(card({ effect, imageUrl: theirs, imageOpacity: 1 }));
      const bare = await generate({ ...custom, variants: 1 });
      assert.equal(bare.source, "llm");
      assert.ok(!JSON.stringify(bare.variants).includes(theirs), effect);
      assert.equal(bare.variants[0].spec.background.imageUrl, undefined);
      const { background } = (await generate({ ...custom, variants: 1, referenceImageUrl: mine, preferences: { effect: "image" } })).variants[0].spec;
      assert.deepEqual([background.effect, background.imageUrl], ["image", mine]);
    }
  });
});

describe("one model", () => {
  test("is retried on 429, as nothing else can answer", async () => {
    const [only] = chain(reply.inTurn(reply.status(429, { "retry-after": "1" }), reply.good));
    const r = await generate();
    assert.equal(r.by, only);
    assert.ok(r.ms >= 1000);
    assert.deepEqual(askedModels(), [only, only]);
  });

  test("is retried on 529 too", async () => {
    const [only] = chain(reply.inTurn(reply.status(529, { "retry-after": "1" }), reply.good));
    assert.equal((await generate()).by, only);
    assert.deepEqual(askedModels(), [only, only]);
  });

  test("elsewhere than NVIDIA stays alone, gets no special fields, and may refuse JSON mode", async () => {
    const [only] = chain((body) => (body.response_format ? reply.status(400)() : reply.good(body)));
    assert.deepEqual(llmConfig().fallbackModels, []);
    assert.equal((await generate()).by, only);
    assert.deepEqual(asked().map((b) => Object.keys(b).sort()), [["max_tokens", "messages", "model", "response_format", "temperature"], ["max_tokens", "messages", "model", "temperature"]]);
  });
});

describe("NVIDIA", () => {
  const [ultra, superVl, lightning, qwen] = ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "qwen/qwen4-35b-a3b"];
  const builtIn = [ultra, superVl, lightning, qwen];

  test("gets stand-ins without any setting, which settings can replace or switch off", () => {
    chain(reply.good);
    process.env.LLM_BASE_URL = NVIDIA;
    assert.deepEqual(llmConfig().fallbackModels, builtIn);
    process.env.LLM_FALLBACK_MODELS = " a/b, ,c/d ,";
    assert.deepEqual(llmConfig().fallbackModels, ["a/b", "c/d"]);
    process.env.LLM_FALLBACK_MODELS = "none";
    assert.deepEqual(llmConfig().fallbackModels, []);
    process.env.LLM_BASE_URL = "not a url";
    process.env.LLM_FALLBACK_MODELS = "";
    assert.deepEqual(llmConfig().fallbackModels, []);
  });

  test("models are told not to think, unless they refuse to be told", async () => {
    chain(reply.good);
    Object.assign(process.env, { LLM_BASE_URL: NVIDIA, LLM_MODEL: builtIn[0] });
    mock.answers[builtIn[0]] = (body) => (body.response_format || body.chat_template_kwargs ? reply.status(422)() : reply.good(body));
    assert.equal((await generate()).by, builtIn[0]);
    assert.deepEqual(asked().map((b) => [b.chat_template_kwargs?.enable_thinking, !!b.response_format]), [[false, true], [false, false], [undefined, false]]);
  });

  test("the configured model is not tried twice when it is also a stand-in", async () => {
    chain(reply.good);
    Object.assign(process.env, { LLM_BASE_URL: NVIDIA, LLM_MODEL: builtIn[1] });
    for (const m of builtIn) mock.answers[m] = reply.status(404);
    await generate();
    assert.deepEqual(askedModels(), [superVl, ultra, lightning, qwen]);
  });

  test("whole cards go to the models that finish them; the owner's own model stays first unless it is a weak one", async () => {
    for (const request of [{ mode: "custom", customPrompt: "a loaf" }, { referenceImageUrl: "https://example.com/bread.jpg", preferences: { effect: "image" } }]) {
      const [own] = chain(reply.status(400));
      process.env.LLM_BASE_URL = NVIDIA;
      delete process.env.LLM_FALLBACK_MODELS;
      for (const m of builtIn) mock.answers[m] = reply.status(400); // a refusal leaves no bad mark behind
      const first = async (model, wanted) => {
        process.env.LLM_MODEL = model;
        mock.calls.length = 0;
        await generate(request);
        assert.deepEqual([...new Set(askedModels())], wanted);
      };
      await first(own, [own, superVl, lightning, ultra, qwen]);
      await first(ultra, [superVl, lightning, ultra, qwen]);
    }
  });

  test("a model known not to see gets no picture, even as LLM_MODEL", async () => {
    chain(reply.good);
    Object.assign(process.env, { LLM_BASE_URL: NVIDIA, LLM_MODEL: ultra, LLM_VISION: "true" });
    delete process.env.LLM_FALLBACK_MODELS;
    for (const m of builtIn) mock.answers[m] = reply.status(400);
    await generate({ referenceImageUrl: "https://example.com/bread.jpg", preferences: { effect: "image" } });
    const seeing = new Set(asked().filter((b) => JSON.stringify(b.messages).includes('"image_url"')).map((b) => b.model));
    assert.deepEqual([...seeing], [superVl, qwen]);
  });
});

describe("pictures", () => {
  const photo = { referenceImageUrl: "https://example.com/bread.jpg", preferences: { effect: "image" } };
  const sees = (b) => JSON.stringify(b.messages).includes('"image_url"');
  const mentions = (b) => JSON.stringify(b.messages).includes("reference image is available");

  test("only models that can see get the picture; the others aren't told of one, and the card still has it", async () => {
    process.env.LLM_VISION = "true";
    const [seeing, blind] = chain(reply.status(404), reply.goodSpec);
    const r = await generate(photo);
    assert.equal(r.by, blind);
    assert.deepEqual(asked().map((b) => [b.model, sees(b), mentions(b)]), [[seeing, true, true], [blind, false, false]]);
    for (const v of r.variants) assert.deepEqual([v.spec.background.effect, v.spec.background.imageUrl], ["image", photo.referenceImageUrl]);
  });

  test("an NVIDIA stand-in known to see gets it, but nobody does while LLM_VISION is off", async () => {
    const [first] = chain(reply.status(404));
    const known = "qwen/qwen4-35b-a3b";
    mock.answers[known] = reply.goodSpec;
    for (const vision of ["true", "false"]) {
      Object.assign(process.env, { LLM_BASE_URL: NVIDIA, LLM_FALLBACK_MODELS: known, LLM_VISION: vision, LLM_MODEL: `${first}-${vision}` });
      mock.answers[`${first}-${vision}`] = reply.status(404);
      mock.calls.length = 0;
      const r = await generate(photo);
      assert.equal(r.source, "llm");
      assert.deepEqual(asked().filter((b) => b.model === known).map(sees), [vision === "true"]);
    }
  });
});
