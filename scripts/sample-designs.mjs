// Design lab: runs a fixed set of realistic briefs through /api/generate and saves the results
// for /dev/samples. Usage (against a dev server):
//   node scripts/sample-designs.mjs [baseUrl] [outFile]
// Defaults: http://localhost:3200 and data/dev-samples.json. Uses the server's configured AI.
import { writeFileSync } from "node:fs";

const BASE = process.argv[2] ?? "http://localhost:3200";
const OUT = process.argv[3] ?? "data/dev-samples.json";

export const BRIEFS = [
  { description: "I build AI operations software. Generate ripple like effects in the background and use my company colors as gradients for it.", website: "https://potionlabs.ai", content: { name: "Sohom Roy", title: "AI Operations Builder", email: "hello@example.com" } },
  { description: "YouTube creator making tech reviews. Modern, energetic.", content: { name: "Sohom Roy", title: "Creator", company: "YouTube", email: "hello@example.com", website: "youtube.com" } },
  { description: "Freelance wedding and portrait photographer in Mumbai. Warm, elegant, timeless.", content: { name: "Priya Sharma", title: "Photographer", company: "Priya Sharma Studio", email: "hello@priyasharma.studio", phone: "+91 98200 41520", website: "priyasharma.studio" } },
  { description: "Senior backend engineer at a fintech startup. Clean, technical, no fluff.", content: { name: "Marcus Chen", title: "Senior Backend Engineer", company: "Ledgerline", email: "marcus@ledgerline.io", website: "github.com/mchen" } },
  { description: "Pediatric dentist with her own practice. Friendly, calm and trustworthy for parents.", content: { name: "Dr. Elena Rossi", title: "Pediatric Dentist", company: "Little Smiles Dental", email: "elena@littlesmiles.com", phone: "+1 415 555 0182", address: "220 Hayes St, San Francisco" } },
  { description: "Real estate agent selling luxury apartments downtown.", content: { name: "Kofi Mensah", title: "Luxury Property Advisor", company: "Mensah & Co. Realty", email: "kofi@mensahrealty.com", phone: "+1 212 555 0199" } },
  { description: "Independent specialty coffee roaster. Earthy, crafty, small batch.", content: { name: "Lena Vogel", title: "Founder & Roaster", company: "Ember Hill Roasters", email: "lena@emberhill.coffee", website: "emberhill.coffee" } },
  { description: "Chartered accountant, tax and audit for small businesses. Conservative and reliable.", content: { name: "Ravi Patel", title: "Chartered Accountant", company: "Patel & Associates", email: "ravi@patelassociates.in", phone: "+91 22 4005 1100" } },
  { description: "Motion design and animation studio. Bold, playful, colourful.", content: { name: "Nova Okafor", title: "Creative Director", company: "Nova Motion", email: "nova@novamotion.tv", website: "novamotion.tv" } },
  { description: "Yoga and breathwork teacher running retreats. Calm, natural, soft.", content: { name: "Maya Lindqvist", title: "Yoga Teacher", email: "maya@stillwater.yoga", website: "stillwater.yoga" } },
];

function client() {
  let cookie = "";
  return async (path, body, method = "POST") => {
    const res = await fetch(BASE + path, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie?.() ?? []) if (c.startsWith("pc_session=")) cookie = c.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
}

const post = client();
const email = `lab-${Date.now()}@example.com`;
const signup = await post("/api/auth/signup", { name: "Design Lab", email, password: "design-lab-password" });
if (signup.status !== 201) throw new Error(`signup failed: ${signup.status} ${JSON.stringify(signup.json)}`);

// CUSTOM="shape idea" tests premium custom-shape mode with every brief.
const CUSTOM = process.env.CUSTOM;
if (CUSTOM) await post("/api/settings", { premium: true }, "PATCH");

const only = process.env.BRIEFS ? process.env.BRIEFS.split(",").map(Number) : null;
const briefs = BRIEFS.map((b, i) => ({ ...b, i })).filter((b) => !only || only.includes(b.i + 1));

// Three at a time: providers rate-limit bursts of parallel requests.
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

const results = await pool(briefs, 3, async (b) => {
    const t = Date.now();
    const r = await post("/api/generate", { description: b.description, content: b.content, website: b.website, variants: 3, ...(CUSTOM ? { mode: "custom", customPrompt: CUSTOM } : {}) });
    const ms = Date.now() - t;
    if (r.status !== 200) {
      console.error(`#${b.i + 1} failed ${r.status}`, r.json);
      return { brief: `${b.content.name}: ${b.description}`, source: `error ${r.status}`, variants: [] };
    }
    const d = r.json.data;
    console.log(`#${b.i + 1} ${d.source} in ${(ms / 1000).toFixed(1)}s${d.warnings?.length ? ` warnings: ${d.warnings.join(" | ")}` : ""}`);
    return { brief: `${b.content.name}: ${b.description}`, source: `${d.source}${d.warnings?.length ? ` (${d.warnings.join("; ")})` : ""} · ${(ms / 1000).toFixed(1)}s`, variants: d.variants };
});

writeFileSync(OUT, JSON.stringify(results, null, 2));
console.log(`wrote ${OUT}`);
