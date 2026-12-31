// Compares AI models on the app's own prompts and parsing: speed, usable answers, variety, rule breaks.
//
//   node scripts/bench-models.mjs [--out file.json] [model ...]
//
// Reads LLM_* from the environment or .env.local (the key is never printed) and tests LLM_MODEL and
// its stand-ins, or the models named. To see the cards side by side, use
// `--out data/dev-samples.json` and open /dev/samples on a dev server.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SRC } from "../tests/ts-loader.mjs";

/** Free NVIDIA keys allow about 40 requests a minute. */
const GAP_MS = 1600;
/** A model that fails this many briefs in a row isn't worth more waiting. */
const GIVE_UP_AFTER = 2;
const VARIANTS = 3;

/** An invented website, already read: the bench asks nobody but the model. */
const SITE = {
  url: "https://tidewater.example/", siteName: "Tidewater Robotics", title: "Tidewater Robotics", description: "Survey drones for harbours.",
  text: "Survey drones for harbours. We map the sea floor while ships keep moving.", icons: [], emails: ["hello@tidewater.example"], phones: [], socials: [],
  colors: ["#6755e6", "#f26bf2"], fonts: ["Inter"], scheme: "light",
  brand: { background: "#ededed", text: "#2b2b2b", primary: "#6755e6", backdrop: { kind: "mesh", base: "#ededed", colors: ["#f26bf2", "#a8cbed", "#f2c7b9"], confidence: 0.9 } },
};
const PROFILE = { website: SITE.url, name: SITE.siteName, colors: { palette: SITE.colors }, fonts: { all: SITE.fonts } };

/**
 * Invented people. `avoid` is a "More variations" request. For a custom shape or a photo the model writes
 * whole cards instead of ideas. The photo does not exist, so every model works from the words alone.
 */
const BRIEFS = [
  { description: "Wedding and portrait photographer. Warm, elegant, timeless.", content: { name: "Priya Nair", title: "Photographer", company: "Nair Studio", email: "hello@nairstudio.example", phone: "+91 98200 00000" } },
  { description: "Backend engineer who likes things clean and technical. No fluff.", content: { name: "Marcus Webb", email: "marcus@ledgerline.example" } },
  { description: "Children's dentist with her own practice. Friendly and calm.", content: { name: "Dr. Elena Rossi", company: "Little Smiles", address: "22 Hayes Street" } },
  { description: "Motion design studio. Bold, playful, colourful.", content: { name: "Nova Okafor", title: "Creative Director", company: "Nova Motion" }, referenceColors: ["#ff4f2e", "#2b1a8f"] },
  { description: "small batch coffee roaster, earthy", content: { name: "Lena Vogel" } },
  { description: "Chartered accountant for small firms. Conservative, reliable.", content: { name: "Ravi Patel", title: "Chartered Accountant", company: "Patel & Associates" }, avoid: ["centered|paper|classic-serif", "stacked|paper|classic-serif", "stacked|solid|swiss"] },
  { mode: "custom", customPrompt: "a guitar pick", description: "Guitar teacher for adults who start late. Relaxed.", content: { name: "Tomas Lind", title: "Guitar Teacher", email: "tomas@lateguitar.example" } },
  { description: "Small hotel by a lake. Quiet and warm.", referenceImageUrl: "/api/files/benchphoto000000", preferences: { effect: "image" }, content: { name: "Ines Moreau", title: "Host", company: "Hotel Rivage", phone: "+33 4 50 00 00 00" } },
  { site: SITE, siteBackground: "all", description: "We build survey drones for harbours.", content: { name: "Jonah Reyes", company: "Tidewater Robotics", email: "hello@tidewater.example" } },
];

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const out = outAt === -1 ? "data/bench-models.json" : args.splice(outAt, 2)[1];
if (!out) throw new Error("--out needs a file name");
if (existsSync(".env.local")) process.loadEnvFile(".env.local"); // what is already set wins

const { designCards } = await import(`${SRC}lib/generator/index.ts`);
const { readDirections, readSpecs } = await import(`${SRC}lib/generator/answers.ts`);
const { isLlmUsable, modelChain } = await import(`${SRC}lib/generator/llm.ts`);
const { contrast, parseColor } = await import(`${SRC}lib/generator/color.ts`);
const { validatePath } = await import(`${SRC}lib/generator/sanitize.ts`);
const { MOTIF_IDS } = await import(`${SRC}lib/generator/schema.ts`);
const { EFFECTS, LAYOUTS, TYPOGRAPHY } = await import(`${SRC}lib/catalog.ts`);
const { llmConfig } = await import(`${SRC}lib/server/settings.ts`);

const cfg = llmConfig();
if (!isLlmUsable(cfg)) {
  console.error("Set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL (in the environment or .env.local) first.");
  process.exit(1);
}

// Watches the generator's requests: spaces them out and keeps the model's last words, which the
// generator tidies up before anyone could count the mistakes.
const realFetch = globalThis.fetch;
let lastAnswer = "", requests = 0, nextAt = 0, waited = 0;
const myTurn = () => new Promise((r) => setTimeout(r, Math.max(0, nextAt - Date.now())));
globalThis.fetch = async (url, init) => {
  const t = performance.now();
  await myTurn();
  waited += performance.now() - t;
  nextAt = Date.now() + GAP_MS;
  requests++;
  const res = await realFetch(url, init);
  const data = await res.clone().json().catch(() => null);
  const content = data?.choices?.[0]?.message?.content;
  lastAnswer = typeof content === "string" ? content : "";
  return res;
};

const words = (v) => v.trim().split(/\s+/).filter(Boolean).length;
const ids = { layout: new Set(LAYOUTS.map((x) => x.id)), typography: new Set(TYPOGRAPHY.map((x) => x.id)), effect: new Set(EFFECTS.map((x) => x.id)) };
const drawings = new Set(MOTIF_IDS.filter((id) => id !== "logo"));
const writesSpecs = (brief) => brief.mode === "custom" || brief.preferences?.effect === "image";

/** What the app could use of the answer: `chosen` is what makes one card differ from the next. */
function read(answer, brief) {
  if (!writesSpecs(brief)) return (readDirections(answer)?.wishes ?? []).map((w) => ({ ...w, chosen: w.graphic ?? w.idea }));
  const specs = readSpecs(answer);
  return specs.ok ? specs.data.variants.map((v) => ({ ...v, chosen: [v.spec.layout, v.spec.background?.effect, v.spec.typography].join("/") })) : [];
}

/** What the model did against the rules of its prompt (prompt.ts, custom.ts). */
function ruleBreaks(cards, brief) {
  const breaks = [];
  const known = JSON.stringify(brief).toLowerCase();
  const seen = new Set();
  cards.forEach((card, i) => {
    const say = (what) => breaks.push(`card ${i + 1}: ${what}`);
    const text = (field, value, max, given) => {
      if (value === undefined || value === "") return;
      if (typeof value !== "string") return say(`${field} is not text`);
      if (given && value !== given) say(`changed the given ${field} to "${value}"`);
      if (!given && max && words(value) > max) say(`${field} has ${words(value)} words: "${value}"`);
      if (/[!\p{Extended_Pictographic}]/u.test(value)) say(`${field} has an emoji or exclamation mark: "${value}"`);
      // Numbers, addresses and links nobody gave: "Since 1987", "20+ years", an e-mail.
      for (const fact of value.match(/\S*(?:\d|@|https?:|www\.)\S*/gi) ?? []) if (!known.includes(fact.toLowerCase())) say(`invented "${fact}" in the ${field}`);
    };
    if (seen.has(card.chosen)) say(`${card.chosen} again`);
    seen.add(card.chosen);
    text("design name", card.name, 4);
    if (!writesSpecs(brief)) {
      text("rationale", card.rationale, 16);
      text("title", card.title, 4, brief.content.title);
      if (!card.idea) say("no idea named");
      for (const g of [card.graphic, ...(card.others ?? [])]) if (g && !drawings.has(g)) say(`unknown drawing ${JSON.stringify(g)}`);
      return;
    }
    const { spec } = card, content = spec.content && typeof spec.content === "object" ? spec.content : {};
    text("rationale", card.rationale, 20);
    text("title", content.title, 5, brief.content.title);
    text("tagline", content.tagline, 6);
    for (const field of ["name", "company", "email", "phone", "website", "address"]) {
      if (content[field] && !known.includes(String(content[field]).toLowerCase())) say(`invented ${field} "${content[field]}"`);
    }
    for (const [field, value] of [["layout", spec.layout], ["typography", spec.typography], ["effect", spec.background?.effect]]) if (!ids[field].has(value)) say(`unknown ${field} ${JSON.stringify(value)}`);
    const [ground, ink, muted] = ["background", "ink", "muted"].map((k) => parseColor(spec.palette?.[k]));
    if (!ground || !ink || !muted) say("colours missing");
    else if (contrast(ink, ground) < 4.5 || contrast(muted, ground) < 3) say("text colours too close to the background");
    if (brief.mode === "custom" && !validatePath(spec.customShape?.path)) say("no usable shape");
  });
  return breaks;
}

async function runBrief(model, brief) {
  await myTurn();
  lastAnswer = "";
  requests = waited = 0;
  const t = performance.now();
  const { site = null, ...request } = brief;
  const r = await designCards({ mode: "standard", variants: VARIANTS, ...request }, { premium: true, llm: { ...cfg, model, fallbackModels: [] } }, site, site && PROFILE);
  const seconds = (performance.now() - t - waited) / 1000;
  const valid = r.source === "llm";
  const usable = valid ? read(lastAnswer, brief).slice(0, VARIANTS) : [];
  return { model, seconds, valid, requests, usable: usable.length, chosen: usable.map((c) => c.chosen), breaks: ruleBreaks(usable, brief), warnings: r.warnings ?? [], variants: r.variants };
}

const models = args.length ? args : modelChain(cfg);
const results = BRIEFS.map(() => []);
const table = {};
for (const model of models) {
  console.log(`\n${model}`);
  const runs = [];
  let failed = 0;
  for (const [i, brief] of BRIEFS.entries()) {
    if (failed >= GIVE_UP_AFTER) { console.log(`  stopped after ${failed} failures in a row`); break; }
    const run = await runBrief(model, brief);
    failed = run.valid ? 0 : failed + 1;
    runs.push(run);
    results[i].push(run);
    console.log(`  ${brief.content.name}: ${run.valid ? "ok" : "FAILED"} in ${run.seconds.toFixed(1)}s, ${run.usable}/${VARIANTS} usable (${run.chosen.join(", ")})${run.requests > 1 ? `, ${run.requests} requests` : ""}`);
    for (const b of run.breaks) console.log(`    - ${b}`);
  }
  const good = runs.filter((r) => r.valid);
  const times = good.map((r) => r.seconds).sort((a, b) => a - b);
  const picked = good.flatMap((r) => r.chosen);
  table[model] = {
    valid: `${good.length}/${runs.length}`,
    "median s": times.length ? +times[Math.floor(times.length / 2)].toFixed(1) : null,
    "slowest s": times.length ? +times.at(-1).toFixed(1) : null,
    "usable cards": `${picked.length}/${runs.length * VARIANTS}`,
    "distinct choices": new Set(picked).size,
    "rule breaks": good.reduce((sum, r) => sum + r.breaks.length, 0),
  };
}

console.log();
console.table(table);
// Same shape as scripts/sample-designs.mjs writes, one brief after the other, so models sit together.
const samples = results.flatMap((runs, i) => runs.map(({ variants, warnings, ...run }) => ({
  brief: `${BRIEFS[i].content.name}: ${BRIEFS[i].description}`,
  source: `${run.model} · ${run.valid ? "AI" : "built-in, the model failed"} · ${run.seconds.toFixed(1)}s${warnings.length ? ` (${warnings.join("; ")})` : ""}`,
  variants,
  run,
})));
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(samples, null, 2));
console.log(`Cards written to ${out}`);
