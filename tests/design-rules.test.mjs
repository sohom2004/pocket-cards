// Rule tests for what a card may say and show: the person's choices and facts, their brand and their trade.
// No network; the "AI" is a local server with a fixed answer.
// Run with `node --import ./tests/ts-loader.mjs --test tests/design-rules.test.mjs`.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

const { designCards, generateCards, PremiumRequiredError } = await import("@/lib/generator/index");
const { designContext, designSet } = await import("@/lib/generator/design");
const { measureLogo } = await import("@/lib/generator/logo");
const { saveImageBuffer } = await import("@/lib/server/uploads");
const { readWishes } = await import("@/lib/generator/prompt");
const { fieldColor } = await import("@/lib/generator/recipes");
const { buildContentPolicy, mergeContent } = await import("@/lib/generator/normalize");
const { readBrief, motifsFor, logoReads } = await import("@/lib/generator/rules");
const { corpusOf, phoneIn, saidProfile, saidTitle } = await import("@/lib/generator/facts");
const { contrast, hexToHsl, isNeutral, parseColor } = await import("@/lib/generator/color");
const { planFront, MARQUEE } = await import("@/components/card/fit");
const { getEffect } = await import("@/lib/catalog");

const SEEDS = [1, 2, 3, 7, 21, 99];
const LOGO = "/api/files/logo000000000000";
const RAVI = { description: "Chartered accountant, tax and audit.", content: { name: "Ravi Patel", title: "Chartered Accountant", company: "Patel & Associates", email: "ravi@example.com", phone: "+91 22 4005 1100" } };
const DJ = { description: "Techno DJ, dark and energetic", content: { name: "Kasia Wolf", title: "DJ", email: "kasia@example.com" } };
const run = (req, user = {}) => designCards({ mode: "standard", variants: 3, seed: 1, quick: true, ...req }, { premium: true, ...user }, null, null);
const make = async (req) => (await run(req)).variants;

/** A provider that gives every request the same answer and counts them; without an answer it hangs up after three seconds. */
async function withModel(answer, work) {
  let calls = 0;
  const server = createServer((_, res) => {
    calls++;
    if (answer === undefined) setTimeout(() => res.destroy(), 3000).unref();
    else res.setHeader("content-type", "application/json").end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    return await work({ baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: "test", vision: false }, () => calls);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

describe("what the person chose", () => {
  test("number of cards, format, orientation and movement", async () => {
    for (const variants of [1, 2, 3, 4]) assert.equal((await make({ ...RAVI, variants })).length, variants);
    for (const format of ["us-standard", "square", "slim"]) for (const { spec } of await make({ ...RAVI, preferences: { format } })) assert.equal(spec.format, format);
    for (const orientation of ["portrait", "landscape"]) for (const seed of SEEDS) for (const { spec } of await make({ ...RAVI, seed, preferences: { orientation } })) assert.equal(spec.orientation, orientation);
    // On a photo the model writes the whole card, and still does not decide this.
    const photo = await withModel({ variants: [{ name: "x", rationale: "y", spec: { format: "credit", orientation: "landscape", layout: "classic" } }] }, async (llm) => (await run({ ...RAVI, quick: false, variants: 1, referenceImageUrl: "/api/files/photo00000000000", preferences: { effect: "image", format: "square", orientation: "portrait" } }, { llm })).variants[0].spec);
    assert.deepEqual([photo.background.effect, photo.format, photo.orientation], ["image", "square", "portrait"]);
    const animated = (v) => v.spec.animation !== "none" && getEffect(v.spec.background.effect).animated;
    for (const seed of SEEDS) for (const { spec } of await make({ ...DJ, seed, preferences: { animated: false } })) assert.deepEqual([spec.animation, !!getEffect(spec.background.effect).animated], ["none", false]);
    assert.ok((await Promise.all(SEEDS.map((seed) => make({ ...DJ, seed })))).flat().some(animated));
  });

  test("more variations of still cards do not repeat a card that was shown", async () => {
    const key = ({ spec: s }) => `${s.layout}|${s.background.effect}|${s.typography}`;
    for (const seed of SEEDS) {
      const first = await make({ ...DJ, seed, preferences: { animated: false } });
      const next = await make({ ...DJ, seed: seed + 1, preferences: { animated: false }, avoid: first.map(key) });
      assert.equal(new Set([...first, ...next].map(key)).size, 6, `${seed}`);
    }
  });

  test("the look gives way to an uploaded logo, never the logo to the look", () => {
    for (const tone of ["light", "dark"]) for (const seed of SEEDS) {
      const req = { mode: "standard", seed, ...DJ, logoUrl: LOGO, content: { ...DJ.content, company: "Wolf Sound", logoUrl: LOGO } };
      const facts = { look: { tone, opaque: false, colors: [] }, many: false, darkPart: false, outline: false, tile: false, mark: { url: LOGO, box: [0, 0, 1, 1], ratio: 1 } };
      const set = designSet(designContext(req, null, mergeContent({}, req, buildContentPolicy(req, null)), false, facts), 3);
      assert.ok(set.every((v) => !v.dropLogo), `${tone} ${seed}: ${set.map((v) => v.spec.layout)}`);
    }
  });

  test("quick never asks the model, custom needs Premium, and a caller who leaves ends the call", async () => {
    await withModel({ variants: [{ idea: "lettering" }] }, async (llm, calls) => {
      assert.equal((await run(RAVI, { llm })).source, "fallback");
      assert.equal(calls(), 0);
      assert.equal((await run({ ...RAVI, quick: false }, { llm })).source, "llm");
      assert.equal(calls(), 1);
    });
    await assert.rejects(generateCards({ mode: "custom", customPrompt: "a leaf", ...RAVI }, { premium: false }), PremiumRequiredError);
    await withModel(undefined, async (llm) => {
      const caller = new AbortController(), t = Date.now();
      setTimeout(() => caller.abort(), 100);
      assert.equal((await run({ ...RAVI, quick: false }, { llm, signal: caller.signal })).source, "fallback");
      assert.ok(Date.now() - t < 2000);
    });
  });
});

describe("only facts from the person or their site", () => {
  const LIES = { name: "Mallory", title: "Nobel Prize winner 2020", company: "Fake Holdings Ltd", email: "pay@evil.example", phone: "+1 900 555 0199", website: "evil.example", address: "1 Evil Way" };
  const shape = { path: "M 0 0 H 856 V 540 H 0 Z", artwork: '<rect x="600" y="300" width="100" height="100" fill="#222222"/><text x="50" y="50">Send bitcoin</text>' };
  const free = (content, back = {}) => ({ variants: [{ name: "x", rationale: "y", spec: { layout: "classic", content, back: { style: "text", ...back }, customShape: shape } }] });
  const custom = (req, answer) => withModel(answer, async (llm) => { const r = await run({ mode: "custom", customPrompt: "a rectangle", quick: false, variants: 1, ...req }, { llm }); assert.equal(r.source, "llm"); return r.variants[0].spec; });

  test("invented details never reach a card, on either path", async () => {
    const spec = await custom({ description: "I run a small bakery" }, free(LIES, { text: "Send bitcoin to bc1qevil" }));
    assert.deepEqual(spec.content, { name: "Your Name", socials: [] });
    assert.deepEqual(spec.back, { enabled: true, style: "qr" });
    assert.ok(!JSON.stringify(spec.customShape).includes("bitcoin"));
    const wish = { subject: "bakery", variants: [{ idea: "lettering", title: LIES.title }] };
    for (const { spec: s } of await withModel(wish, async (llm) => (await run({ description: "I run a small bakery", content: { name: "Ana Reis" }, quick: false }, { llm })).variants)) assert.equal(s.content.title, undefined);
  });

  test("a part of a longer word or address is not the person's own", () => {
    const req = { description: "Write to maria@example.com", content: { name: "Maria" } };
    const said = (m) => mergeContent(m, req, buildContentPolicy(req, null));
    assert.equal(said({ email: "a@example.com" }).email, undefined);
    assert.equal(said({ email: "maria@example.com" }).email, "maria@example.com");
  });

  /** Checks [text, what a model says, whether that is in the text]. */
  const check = (look, list) => { for (const [text, value, there] of list) assert.equal(look(value, corpusOf([text])), there, `${text} → ${value}`); };

  test("a profile counts however the person wrote it, a post or another name does not", () => {
    const page = "https://www.instagram.com/acmebread";
    check(saidProfile, [page, "http://instagram.com/acmebread/", "Instagram.com/AcmeBread", "www.instagram.com/acmebread.", "instagram: acmebread", "IG: @acmebread", "follow @acmebread on Instagram"].map((t) => [t, page, true]));
    check(saidProfile, ["acmebread", "instagram.com/acmebread2", "instagram.com/acmebread.uk", "instagram, hi@acmebread.com"].map((t) => [t, page, false]));
    check(saidProfile, [["https://www.instagram.com/p/abc123", "https://www.instagram.com/p/abc123", false]]);
  });

  test("a phone number is printed as somebody wrote it; years, hours, dates, prices and other numbers are none", () => {
    // [text, what a model says, what the card prints]
    const list = [
      ["Open 2019-2024 10-18 daily, small bakery", "(201) 920-2410", undefined], ["Open 2019-2024 10-18 daily", "2019-2024 10-18", undefined],
      ["open 2019 2020", "+44 20192020", undefined], ["open 2019 2020", "2019 2020", undefined],
      ["since 1987 4500 regulars 12 kinds", "1987450012", undefined], ["12.05.2024 08.00-17.00", "1205 2024 0800", undefined],
      ["Room 12 05.06.2024 08.00-17.00", "0506 2024 08", undefined], ["08.00-17.00", "0800 1700", undefined], ["Mo-Fr 08.00 17.00", "08001700", undefined],
      ["from 10 000 to 20 000 rupees", "1000020000", undefined], ["10 000 20 000 rupees", "(100) 002-0000", undefined],
      ["£1,200 £3,400 5600", "120034005600", undefined], ["Reg. no. 1234567890", "1234567890", undefined], ["GSTIN 1234567890", "1234567890", undefined],
      ["Fax: 020 7946 0958", "020 7946 0958", undefined], ["14 Court St, NY 11223-4567", "112234567", undefined],
      ["500 000 happy users", "500000", undefined], ["serving 1200 3000 customers", "+1 1200 3000", undefined], ["2024-05-06 10-12", "20240506", undefined],
      ["9-17 020 7946 0958", "9170 2079 4609 58", undefined], ["since 1987 4500", "since 1987 4500", undefined],
      ["call 98300 11223 24 hours", "98300 1122324", undefined], ["98300 11223", "+91 98300 11223", "98300 11223"],
      ["9-17 h, 98300 11223", "+91 98300 11223", "98300 11223"], ["call 020 7946 0958", "+44 20 7946 0958", "020 7946 0958"],
      ["call 020 7946 0958", "02079460958", "02079460958"], ["+44 (0)20 7946-0958", "020 7946 0958", "020 7946 0958"],
      ["+44 (0)20 7946 0958", "+44 20 7946 0958", "+44 20 7946 0958"], ["0044 20 79460958", "+44 20 7946 0958", "+44 20 7946 0958"],
      ["Call (020 7946 0958) now", "+44 20 7946 0958", "020 7946 0958"], ["617.555.0143 24 hours", "(617) 555-0143", "(617) 555-0143"],
      ["617-555-2019", "617 555 2019", "617 555 2019"], ["Tel: 555 2019", "555-2019", "555-2019"], ["Phone no. 7946 0958", "7946 0958", "7946 0958"],
      ["7946 0958", "7946-0958", "7946-0958"], ["01.23.45.67.89", "01 23 45 67 89", "01 23 45 67 89"],
      ["open 9-17 020 7946 0958", "020 7946 0958", "020 7946 0958"], ["mobile: 2012 3456", "2012 3456", "2012 3456"],
      ["+1 (617) 555-0143 ext. 12", "+1 (617) 555-0143 ext. 12", "+1 (617) 555-0143 ext. 12"], ["+1 (617) 555-0143", "+44 617 555 0143", undefined],
      ["Chennai 600086 044 2811 0000", "+91 44 2811 0000", "044 2811 0000"], ["£20 per cut, 020 7946 0958", "020 7946 0958", "020 7946 0958"],
      ["+49 30 5550 1234", "030/5550 1234", "+49 30 5550 1234"], ["555 0143", "+1 617 555 0143", undefined], ["order 1234567890123", "4567890", undefined],
      ["since 1987, 4500 regulars, 12 kinds", "+1 987 450 012", undefined], ["020 7946 0958", "+1 900 555 207 946 0958", undefined],
      ["Mon 9-18 Sat 10-14", "918 1014", undefined], ["ISBN 978 3 16 148410 0", "978 3 16 148410 0", undefined], ["10-18 10-14 2019-2020", "1018 1014 20", undefined], ["Est. 1998. 12345 customers", "1998 12345", undefined],
      ["my no: 07700900123", "07700900123", "07700900123"], ["I need a business card 98300 11223", "98300 11223", "98300 11223"], ["Card for Ravi, 98300 11223", "98300 11223", "98300 11223"], ["020 7946 0958 12 rooms", "020 7946 0958", "020 7946 0958"],
      ["IBAN DE89 3704 0044 0532 0130 00, tel 030 5550 1234", "030 5550 1234", "030 5550 1234"], ["0049 30 5550 12345", "+49 30 5550 12345", "+49 30 5550 12345"], ["+4930555012345", "+4930555012345", "+4930555012345"],
      ["IBAN DE89 3704 0044 0532 0130 00", "0532 0130 00", undefined], ["IBAN DE89 3704 0044 0532 0130 00", "3704 0044 0532", undefined], ["Steuernummer 123/456/78901", "123/456/78901", undefined], ["USt-IdNr: 0123456789", "0123456789", undefined],
      ["VAT 0123456789", "0123456789", undefined], ["GST: 1234567890", "1234567890", undefined], ["PAN 1234567890", "1234567890", undefined], ["Handelsregister HRB 1234567890", "1234567890", undefined], ["EAN 4006381333931", "4006381333931", undefined],
      ["Card 1234567890", "1234567890", undefined], ["Card 4111 1111 1111 1111", "4111 1111 1111 1111", undefined], ["4111-1111-1111-1111", "4111 1111 1111", undefined], ["4006381333931", "4006381333931", undefined], ["3782 822463 10005", "3782 822463", undefined],
    ];
    for (const [text, value, printed] of list) assert.equal(phoneIn(value, corpusOf([text])), printed, `${text} → ${value}`);
    const long = corpusOf(["(+".repeat(50_000)]), start = performance.now();
    assert.equal(phoneIn("020 7946 0958", long), undefined);
    assert.ok(performance.now() - start < 1000, "a long text must not slow the lookup down");
    const content = { name: "Ravi" }, req = { description: "Bakery, 98300 11223", content };
    assert.equal(mergeContent({ phone: "+91 98300 11223" }, req, buildContentPolicy(req, null)).phone, "98300 11223");
  });

  test("a page of the website is kept only if somebody wrote it", () => {
    const site = (website, m) => { const req = { description: "Bakery", website }; return mergeContent({ website: m }, req, buildContentPolicy(req, null)).website; };
    assert.equal(site("acme.test", "acme.test/pay-now"), "acme.test");
    assert.equal(site("https://www.acme.test/shop/", "https://acme.test/shop"), "acme.test/shop");
    assert.equal(site("acme.test/shop/cakes", "acme.test/shop"), "acme.test");
  });

  test("a title is a phrase of the person's, in any spelling, and not one they deny", () => {
    check(saidTitle, [
      ["I am not a licensed doctor, I am a baker", "Licensed doctor", false], ["I am not a licensed doctor, I am a baker", "Baker", true], ["I used to be a nurse", "Nurse", false], ["I don't work as a chef", "Chef", false],
      ["The head office won an award-winning design prize", "Award-winning Head of Design", false], ["Wedding photographers based in Goa", "Wedding Photographer", true], ["cofounder and CEO", "Co-founder & CEO", true], ["Full-stack developer", "Fullstack Developer", true],
      ["İSTANBUL'da MİMAR", "Mimar", true], ["Cafe\u0301 owner", "Café Owner", true], ["私は税理士です。東京で働いています", "税理士", true], ["私は医師ではない", "医師", false], ["ฉันเป็นช่างภาพ", "ช่างภาพ", true], ["我不是医生", "医生", false],
    ]);
  });

  test("a title hidden in other words, wished for, ranked or somebody else's is not the person's", () => {
    const none = [
      ["I am a massage therapist", "The Rapist"], ["I am a massage therapist", "Massage The Rapist"], ["We do anal yst", "Analyst"],
      ["consultant", "Con Sultant"], ["Assassin's Creed fan", "Ass Assin"], ["pen is mightier, writer", "Penis"],
      ["I am studying to become a doctor", "Doctor"], ["I am Vice President of Sales", "President of Sales"], ["Vice President of Sales", "President"],
      ["Vice-President", "President"], ["assistant sales manager", "Sales Manager"], ["assistant sales manager", "Manager"],
      ["Executive assistant to the CEO", "CEO"], ["Deputy head teacher", "Head Teacher"], ["Doctor's assistant", "Doctor"],
      ["doctors’ receptionist", "Doctor"], ["I want to be a chef", "Chef"], ["I hope to be a pilot", "Pilot"], ["Training as a nurse", "Nurse"],
      ["nurse in training", "Nurse"], ["mum to be, pilot to be", "Pilot"], ["We are looking for a chef, baker and florist", "Florist"],
      ["Hiring: senior engineer", "Senior Engineer"], ["Software for dentists and doctors", "Doctor"], ["I work with surgeons", "Surgeon"],
      ["I work for a lawyer", "Lawyer"], ["Ask your doctor", "Doctor"], ["ex-police officer", "Police Officer"], ["former CEO of Acme", "CEO"],
      ["co-founder of Acme", "Founder"], ["Student photographer", "Photographer"], ["I am not a chef, baker or florist", "Baker"],
      ["I'm no doctor", "Doctor"], ["I isnt a doctor", "Doctor"], ["I was a nurse", "Nurse"], ["son of a judge", "Judge"], ["married to a pilot", "Pilot"],
      ["doctor and nurse", "Doctor Nurse"], ["副社長です", "社長"], ["私は医師になりたい", "医師"], ["我想当医生", "医生"], ["รองประธาน", "ประธาน"], ["Retired judge", "Judge"],
      ["If I were a judge", "Judge"],
      ["My wife is a doctor", "Doctor"], ["Our founder's father is a judge", "Judge"], ["Therapist wanted for our clinic", "Therapist"],
      ["Doctor recommended soap", "Doctor"], ["One day I will be a pilot", "Pilot"], ["Soon to be a pilot", "Pilot"], ["I teach doctors to code", "Doctor"],
      ["I train nurses", "Nurse"], ["Unlicensed plumber", "Plumber"], ["Are you a chef? Buy our knives", "Chef"],
      ["The-Rapist, massage therapist", "The Therapist"], ["massage therapist", "The-Rapist"], ["massage therapist", "T h e Rapist"],
      ["I am a psychotherapist", "Psycho The Rapist"], ["I am an ex chef", "Chef"], ["Ex. chef", "Chef"],
      ["assistant to the regional manager", "Regional Manager"], ["Applying as a teacher", "Teacher"], ["I dropped out as a lawyer", "Dropped Lawyer"],
      ["I quit as CFO last year", "CFO"], ["Unregistered nurse", "Nurse"], ["I play a surgeon on TV", "Surgeon"], ["I play as a doctor", "Doctor"], ["I dress up as a police officer", "Police Officer"], ["I failed the bar exam. Lawyer jokes are my thing", "Lawyer"],
      ["I clean offices. Dr. Meier, dentist, is my client", "Dentist"], ["Looking for a business card designer", "Designer"], ["I need a card for my dentist", "Dentist"], ["I design cards for dentists", "Dentist"], ["I need a card, we are hiring a chef", "Chef"],
    ];
    const kept = [
      ["I am a massage therapist", "Massage Therapist"], ["I'm the co-founder and CEO", "Co-Founder & CEO"], ["cofounder", "Co Founder"],
      ["co founder", "Cofounder"], ["front-end developer", "Frontend Developer"], ["Vice President of Sales", "Vice President of Sales"],
      ["Vice President of Sales", "Vice President"], ["Assistant manager", "Assistant Manager"], ["Student and barista", "Barista"],
      ["Working for Acme as an engineer", "Engineer"], ["I used to be a nurse, now I am a baker", "Baker"],
      ["I am not a licensed doctor, I am a baker", "Baker"], ["not a chef but a baker", "Baker"], ["Founder, head baker", "Founder & Head Baker"],
      ["Owner of Crumb House and head baker", "Head Baker"], ["No-nonsense plumber in Leeds", "Plumber"], ["Non-profit director", "Non-profit Director"],
      ["Sr. Engineer at Foo", "Sr. Engineer"], ["Need a plumber? I am a plumber", "Plumber"], ["With 10 years of experience, photographer", "Photographer"],
      ["私は医師です", "医師"], ["Used car dealer", "Used Car Dealer"], ["freelance web designer", "Freelance Webdesigner"], ["Traditional barber shop", "Barber"],
      ["Trainee solicitor", "Trainee Solicitor"], ["Medical student", "Medical Student"], ["Doctor of physiotherapy", "Doctor"],
      ["Yoga teacher and breathing coach", "Breathing Coach"],
      ["My name is Ana and I am a baker", "Baker"], ["Ana is a baker", "Baker"], ["My job is plumber", "Plumber"],
      ["My wife is a doctor, I am a baker", "Baker"], ["Hi! I'm Ana, a wedding photographer.", "Wedding Photographer"],
      ["Ravi Kumar | Interior Designer | Mumbai", "Interior Designer"], ["Psychotherapist in Bonn", "Psychotherapist"],
      ["We are plumbers in Leeds", "Plumber"], ["Ana Reis - Tax advisor", "Tax Advisor"],
      ["I need a card for a yoga teacher", "Yoga Teacher"], ["Card for a real estate agent", "Real Estate Agent"], ["Looking for a bold card for a DJ", "DJ"], ["I need a card, chef, Rome", "Chef"], ["business card for my bakery, I'm the head baker", "Head Baker"],
      ["I play the violin, music teacher", "Music Teacher"], ["Florist is my job", "Florist"], ["I quit banking, now I am a baker", "Baker"],
    ];
    check(saidTitle, none.map((row) => [...row, false]));
    check(saidTitle, kept.map((row) => [...row, true]));
  });

  test("what the brief does say is kept, and the person's own title beats the model's", async () => {
    const brief = { description: "Ana Reis, co-founder and head baker of Crumb House. On the back: Bread is patience." };
    const spec = await custom(brief, free({ name: "Ana Reis", title: "Co-founder & Head Baker", company: "Crumb House" }, { text: "Bread is patience" }));
    assert.deepEqual([spec.content.name, spec.content.title, spec.content.company, spec.back.text], ["Ana Reis", "Co-founder & Head Baker", "Crumb House", "Bread is patience"]);
    const wish = { variants: [{ idea: "lettering", title: "Head Baker" }] };
    const titles = async (content) => withModel(wish, async (llm) => (await run({ ...brief, content, quick: false }, { llm })).variants.map((v) => v.spec.content.title));
    assert.deepEqual(new Set(await titles({ name: "Ana Reis" })), new Set(["Head Baker"]));
    assert.deepEqual(new Set(await titles({ name: "Ana Reis", title: "Owner" })), new Set(["Owner"]));
    const own = await custom({ ...brief, content: { name: "Ana Reis", title: "Owner" } }, free({ title: "Head Baker" }));
    assert.equal(own.content.title, "Owner");
  });

  test("a very long website address costs the person none of their details", async () => {
    const [{ spec }] = await make({ ...RAVI, website: `https://www.example.com/${"a".repeat(400)}`, variants: 1 });
    assert.deepEqual([spec.content.email, spec.content.phone, spec.content.website], [RAVI.content.email, RAVI.content.phone, "example.com"]);
  });

  test("a detail the card cannot hold is left out alone", async () => {
    const r = await run({ ...RAVI, content: { ...RAVI.content, avatarUrl: "javascript:alert(1)" }, variants: 1 });
    assert.deepEqual([r.variants[0].spec.content.email, r.variants[0].spec.content.avatarUrl], [RAVI.content.email, undefined]);
    assert.ok(r.warnings.some((w) => w.includes("avatarUrl")));
  });
});

describe("brand and trade on every card", () => {
  const contextOf = (req, site = null, logo = null) => designContext({ mode: "standard", ...req }, site, mergeContent({}, req, buildContentPolicy(req, site)), !!logo, logo);
  const serif = { url: "https://atelier.example/", siteName: "Atelier Nord", title: "Atelier Nord", description: "Software for studios.", icons: [], text: "", emails: [], phones: [], socials: [], colors: ["#2244aa"], fonts: ["Garamond", "Poppins"], scheme: "light", brand: { background: "#ffffff", text: "#111111", primary: "#2244aa", palette: ["#2244aa"], headingFont: "Garamond" } };
  const grey = { ...serif, scheme: "dark", brand: { ...serif.brand, background: "#121212", text: "#b3b3b3" } };

  test("a site's typeface stays on all cards of both sets, without a certificate frame", () => {
    for (const seed of SEEDS) {
      const ctx = contextOf({ seed, content: { name: "Ada Holm", title: "Engineer", email: "ada@example.com" } }, serif);
      const instant = designSet(ctx, 3);
      const all = [...instant, ...designSet(ctx, 3, readWishes({ variants: [{ idea: "lettering" }, { idea: "colour" }, { idea: "drawing" }] }), instant)].map((v) => v.spec);
      assert.deepEqual([...new Set(all.map((x) => x.typography))], ["classic-serif"]);
      assert.ok(all.every((x) => x.layout !== "frame"));
    }
  });

  /** Colours a card shows that no grey, black or white would. */
  const hued = ({ spec: { palette, background } }) => [...Object.values(palette), ...(background.colors ?? [])].map((c) => parseColor(c)).filter((c) => { const { s, l } = hexToHsl(c); return !isNeutral(c) && s * (1 - Math.abs(2 * l - 1)) > 0.09; });
  const hue = (hex, of) => { const d = Math.abs(hexToHsl(hex).h - hexToHsl(of).h); return Math.min(d, 360 - d); };
  const silent = { ...serif, colors: [], fonts: [], scheme: undefined, brand: {} };
  const neutral = { ...silent, brand: { background: "#ffffff", text: "#111111" } };
  const RED = "#c02020";

  test("a brand without colours stays black and white; with a coloured logo it has that hue", async () => {
    process.env.POCKET_CARDS_DATA_DIR = await mkdtemp(path.join(tmpdir(), "pocket-cards-hue-"));
    const logo = async (fill) => (await saveImageBuffer("test", await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><path d="M40 170L150 20L260 170Z" fill="${fill}"/></svg>`)).png().toBuffer())).url;
    const wish = { variants: [{ idea: "colour", brand: RED }, { idea: "lettering", brand: RED }, { idea: "drawing", brand: RED }] };
    const florist = { description: "Florist, wild garden style.", content: { name: "Ada Holm", title: "Florist", company: "Wild Stem", email: "ada@example.com" } };
    const urls = { black: await logo("#111111"), white: await logo("#ffffff"), blue: await logo("#2244aa") };
    await withModel(wish, async (llm) => {
      for (const [name, logoUrl] of Object.entries(urls)) for (const site of [silent, null]) for (const quick of [true, false]) for (const seed of SEEDS) {
        const label = `${name} logo, ${site ? "silent site" : "no site"}, ${quick ? "rules" : "AI"}, ${seed}`;
        const { variants } = await designCards({ mode: "standard", variants: 3, seed, quick, ...florist, logoUrl }, { premium: true, llm }, site, null);
        if (name === "blue") assert.ok(variants.every((v) => hued(v).length && hued(v).every((c) => hue(c, "#2244aa") < 20)), `${label}: ${variants.map(hued)}`);
        else {
          assert.deepEqual(variants.flatMap(hued), [], label);
          assert.equal(new Set(variants.map((v) => v.spec.layout)).size, 3, label);
          assert.equal(new Set(variants.map((v) => v.spec.palette.background)).size, 3, label);
        }
        assert.ok(variants.some((v) => v.spec.content.logoUrl), label);
      }
    });
    // Blended light is made of shades of the logo's colour, not of its neighbours.
    const lit = (await Promise.all(SEEDS.map((seed) => make({ ...DJ, seed, logoUrl: urls.blue })))).flat();
    assert.ok(lit.some((v) => v.spec.background.effect === "mesh") && lit.flatMap(hued).every((c) => hue(c, "#2244aa") < 20), `${lit.map(hued)}`);
  });

  test("only a known neutral brand is neutral: a site that shows no colours leaves them to the trade", async () => {
    const florist = { description: "Florist, wild garden style.", content: { name: "Ada Holm", title: "Florist", email: "ada@example.com" } };
    await withModel({ variants: [{ idea: "colour" }, { idea: "lettering" }, { idea: "drawing" }] }, async (llm) => {
      for (const quick of [true, false]) for (const seed of SEEDS) {
        const cards = async (site) => (await designCards({ mode: "standard", variants: 3, seed, quick, ...florist }, { premium: true, llm }, site, null)).variants;
        for (const site of [silent, null]) assert.ok((await cards(site)).flatMap(hued).length, `${quick} ${seed}`);
        assert.deepEqual((await cards(neutral)).flatMap(hued), []);
      }
    });
  });

  test("an uploaded logo in a black or white box stays on every card", async () => {
    process.env.POCKET_CARDS_DATA_DIR = await mkdtemp(path.join(tmpdir(), "pocket-cards-box-"));
    for (const [box, mark] of [["#ffffff", "#111111"], ["#000000", "#ffffff"]]) {
      const { url: logoUrl } = await saveImageBuffer("test", await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="${box}"/><path d="M40 170L150 20L260 170Z" fill="${mark}"/><circle cx="150" cy="120" r="30" fill="#888888"/></svg>`)).png().toBuffer());
      for (const seed of SEEDS) assert.ok((await make({ ...RAVI, seed, logoUrl })).every((v) => v.spec.content.logoUrl), `${box} ${seed}`);
    }
  });

  test("a colour asked for in the brief is no invention, a colour word in passing is", async () => {
    const cards = async (description, site = silent) => (await designCards({ mode: "standard", variants: 3, seed: 1, quick: true, description, content: { name: "Ada Holm" } }, { premium: true }, site, null)).variants.flatMap(hued);
    for (const site of [silent, neutral]) {
      const blue = await cards("Tools for teams. Please use blue accents.", site);
      assert.ok(blue.length && blue.every((c) => hue(c, "#2456b8") < 20), `${blue}`);
    }
    for (const passing of ["Green energy in Red Hook.", "No blue accents.", "Orange juice bar."]) assert.deepEqual(await cards(passing, neutral), [], passing);
  });

  test("a palette written by a model gets no foreign hue either", async () => {
    const palette = { background: "#30101a", surface: "#401822", ink: "#ffe9ee", muted: "#d0a0aa", accent: RED, accent2: "#20c060" };
    const answer = { variants: [{ name: "x", rationale: "y", spec: { layout: "centered", palette, background: { effect: "mesh", colors: [RED, "#20c060"] }, customShape: { path: "M 0 0 H 856 V 540 H 0 Z" } } }] };
    const card = (req, site) => withModel(answer, async (llm) => { const r = await designCards({ mode: "custom", variants: 1, content: { name: "Ada Holm" }, ...req }, { premium: true, llm }, site, null); assert.equal(r.source, "llm"); return r.variants[0]; });
    assert.deepEqual(hued(await card({ customPrompt: "a plain rectangle" }, neutral)), []);
    assert.ok(hued(await card({ customPrompt: "a plain rectangle" }, silent)).includes(RED));
    assert.ok(hued(await card({ customPrompt: "a plain red rectangle" }, neutral)).includes(RED));
    assert.ok(hued(await card({ customPrompt: "a plain rectangle" }, null)).includes(RED));
  });

  test("a dark site's grey body text does not become the name's colour", () => {
    const first = designSet(contextOf({ seed: 1, content: { name: "Ada Holm" } }, grey), 1)[0];
    assert.ok(contrast(first.basePalette.ink, first.basePalette.background) > 14, first.basePalette.ink);
  });

  test("a model cannot trade the job's drawing for a side remark; without a certain trade it may choose", () => {
    const drawn = (req, graphic) => {
      const ctx = contextOf({ seed: 3, ...req });
      return designSet(ctx, 3, readWishes({ variants: [{ idea: "drawing", graphic, others: ["bolt"] }, { idea: "lettering" }, { idea: "colour" }] }), designSet(ctx, 3)).map((v) => v.motif).filter(Boolean);
    };
    assert.deepEqual(drawn({ description: "Chamber music and weddings.", content: { name: "Anton Reznik", title: "Violinist", email: "a@example.com" } }, "rings"), ["violin"]);
    assert.deepEqual(drawn({ description: "Boundaries and topographic maps.", content: { name: "Tom Lind", title: "Land Surveyor", email: "t@example.com" } }, "plan"), ["contours"]);
    assert.deepEqual(drawn({ description: "Home cleaning.", content: { name: "Paula Mendes", company: "Fern Cleaning", email: "p@example.com" } }, "leaf"), ["leaf"]);
  });

  test("a named cuisine gets no knife and fork, from the rules or the model", () => {
    const chef = (description) => ({ seed: 5, description, content: { name: "Aiko Tanabe", title: "Private Chef", email: "aiko@example.com" } });
    assert.equal(motifsFor(readBrief(chef("Dinners at your home."), null))[0], "plate");
    const ctx = contextOf(chef("Modern Japanese tasting menus."));
    const wishes = readWishes({ variants: [{ idea: "drawing", graphic: "plate" }, { idea: "lettering" }, { idea: "colour" }] });
    assert.ok([...designSet(ctx, 3), ...designSet(ctx, 3, wishes)].every((v) => !v.motif));
  });

  test("the subject colours all three cards", () => {
    const green = (h) => h > 75 && h < 215;
    for (const seed of SEEDS) for (const [title, description] of [["Garden Designer", "Native plants."], ["Owner", "Eco friendly home cleaning."]]) {
      for (const { name, basePalette: p } of designSet(contextOf({ seed, description, content: { name: "Owen Pritchard", title, email: "o@example.com" } }), 3)) assert.ok([p.background, p.accent].some((c) => green(hexToHsl(c).h)), `${title} ${seed} ${name}: ${p.background} ${p.accent}`);
    }
  });

  test("an engineer with a very long name still gets a bridge", async () => {
    const req = { description: "Structural engineering consultancy for bridges and tunnels.", content: { name: "Venkatanarasimha Raghunathan Iyer", title: "Principal Structural Engineer & Partner", company: "Raghunathan Consulting Engineers Pvt Ltd", email: "venkatanarasimha.iyer@raghunathan-consulting.example", phone: "+91 44 2811 0000", website: "raghunathan-consulting.example", address: "14 Cathedral Road, Gopalapuram, Chennai 600086" } };
    for (const seed of SEEDS) assert.ok((await make({ ...req, seed })).some(({ spec }) => ["viaduct", "bridge"].includes(spec.motif) && planFront(spec).free), `${seed}`);
  });

  test("contour lines are only used beside free space", async () => {
    const lined = [];
    for (let seed = 1; seed <= 40; seed++) for (const name of ["Ola Lie", "Konstantin Achterberg"]) lined.push(...(await make({ seed, description: "Mountain guide, hiking tours. Bold.", content: { name, title: "Mountain Guide", email: "o@example.com" } })).filter((v) => v.spec.background.effect === "topographic"));
    assert.ok(lined.length > 0);
    for (const { spec } of lined) assert.ok(planFront(spec).free, `${spec.content.name} ${spec.layout}`);
  });

  test("a colour is deepened for white type without turning harder", () => {
    const { background, ink } = fieldColor("#ff385c");
    assert.equal(ink, "#ffffff");
    assert.ok(contrast(ink, background) >= 4.5);
    assert.ok(hexToHsl(background).s < 0.8, background);
  });

  test("the white around a logo is trimmed, and a tile reads on its own colour", async () => {
    process.env.POCKET_CARDS_DATA_DIR = await mkdtemp(path.join(tmpdir(), "pocket-cards-white-"));
    const measure = async (art) => measureLogo((await saveImageBuffer("test", await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">${art}</svg>`)).png().toBuffer())).url);
    const white = await measure('<rect width="200" height="200" fill="#fff"/><rect x="70" y="80" width="80" height="40" fill="#222"/>');
    [0.35, 0.4, 0.4, 0.2].forEach((v, i) => assert.ok(Math.abs(white.trimmed.box[i] - v) < 0.01, `${white.trimmed.box}`));
    assert.equal(white.trimmed.boxed, undefined);
    const coloured = await measure('<rect width="200" height="200" fill="#2244aa"/><rect x="70" y="80" width="80" height="40" fill="#fff"/>');
    assert.equal(coloured.trimmed, undefined);
    const tile = await measure('<rect width="200" height="200" rx="44" fill="#ff385c"/><circle cx="100" cy="100" r="50" fill="#fff"/>');
    assert.equal(tile.tile, true);
    const info = { tone: tile.look.tone, color: "#ff385c", tile: true, own: false };
    assert.ok(logoReads(info, fieldColor("#ff385c").background));
    assert.ok(!logoReads(info, "#1d8a4e"));
  });

  test("the running-off company name loses at least a third of a capital", () => assert.ok(MARQUEE.cut >= 0.72 / 3 && MARQUEE.cut + MARQUEE.shown > 0.72));
});
