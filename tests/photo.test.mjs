// Words on a photo: whatever the picture, every line of text keeps 4.5:1 against the pixels behind it.
// Here a real browser draws the cards and the pixels are measured, so no assumption about the shade is needed.
// Needs the app (its CSS and fonts) at BASE_URL and an installed Chrome (or CHROME_PATH). `npm test` runs it.
// PHOTO_SHOTS=<folder> also saves the cards as they look, one picture per photo.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { dumpDom, findChrome, shoot } from "./chrome.mjs";

const { CardRenderer } = await import("@/components/card/CardRenderer");
const dir = mkdtempSync(path.join(os.tmpdir(), "pc-photo-"));
process.env.POCKET_CARDS_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const { cardGeometry } = await import("@/components/card/shape");
const { LAYOUTS } = await import("@/lib/catalog");
const { DEFAULT_SPEC } = await import("@/lib/defaults");
const { photoShade, setsWordColors, washPaint, wordPalette } = await import("@/components/card/PhotoShade");
const { contrast, luminance, mix } = await import("@/lib/client/color");
const { designCards } = await import("@/lib/generator/index");
const { saveImageBuffer } = await import("@/lib/server/uploads");
const { withEffect, withPalette, withPicture, withSiteLook } = await import("@/lib/restyle");
const { settleBackdrop } = await import("@/lib/generator/backdrop");
const { CardSpecSchema } = await import("@/lib/generator/schema");

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

/* Made-up photos, drawn with the light, grain and depth of real ones: a beach at noon, a city at night, a market stall. */
const dice = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const scene = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs>${defs}<filter id="grain" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .5 0"/></filter></defs>${body}<rect width="1200" height="800" filter="url(#grain)" opacity=".16"/></svg>`;
const blur = (id, x, y = x) => `<filter id="${id}" x="-.5" y="-.5" width="2" height="2"><feGaussianBlur stdDeviation="${x} ${y}"/></filter>`;
/** Cloudy or streaky texture in one colour. */
const cloud = (id, freq, color, gain, cut, seed = 3) => `<filter id="${id}" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="5" seed="${seed}"/><feColorMatrix values="0 0 0 0 ${color[0]}  0 0 0 0 ${color[1]}  0 0 0 0 ${color[2]}  ${gain} 0 0 0 ${cut}"/></filter>`;
const grade = (id, ...stops) => `<linearGradient id="${id}" x2="0" y2="1">${stops.map(([at, c]) => `<stop offset="${at}" stop-color="${c}"/>`).join("")}</linearGradient>`;
const ball = (id, light, main, dark) => `<radialGradient id="${id}" cx=".36" cy=".3" r=".75"><stop stop-color="${light}"/><stop offset=".35" stop-color="${main}"/><stop offset="1" stop-color="${dark}"/></radialGradient>`;
function beach() {
  return scene(
    grade("sky", [0, "#5fa8dc"], [0.7, "#c4e2f2"], [1, "#eef6f7"]) + grade("sea", [0, "#3f8fae"], [0.6, "#58b7bf"], [1, "#bfe6dc"]) + grade("sand", [0, "#d9c39c"], [0.25, "#efe0c0"], [1, "#f7ecd4"]) + blur("soft", 5) + blur("haze", 26)
    + cloud("clouds", ".004 .011", [1, 1, 1], 5, -2.3) + cloud("waves", ".008 .11", [1, 1, 1], 5, -2.6, 8) + cloud("deep", ".006 .07", [0.08, 0.3, 0.42], 4, -2.1, 5) + cloud("dunes", ".012 .05", [0.55, 0.42, 0.26], 2.4, -1.15, 9),
    `<rect width="1200" height="380" fill="url(#sky)"/><rect width="1200" height="360" filter="url(#clouds)"/><circle cx="930" cy="110" r="90" fill="#fff" filter="url(#haze)"/>
    <path d="M0 352Q160 300 330 330T640 346L760 356V380H0Z" fill="#6f8f8c" filter="url(#soft)"/><rect y="372" width="1200" height="230" fill="url(#sea)"/><rect y="372" width="1200" height="230" filter="url(#deep)" opacity=".6"/><rect y="372" width="1200" height="230" filter="url(#waves)" opacity=".85"/>
    <path d="M0 590Q300 540 620 580T1200 560V800H0Z" fill="#fff" filter="url(#soft)"/><path d="M0 606Q300 556 620 596T1200 576V800H0Z" fill="url(#sand)"/><clipPath id="c"><path d="M0 610Q300 560 620 600T1200 580V800H0Z"/></clipPath><rect y="540" width="1200" height="260" filter="url(#dunes)" clip-path="url(#c)" opacity=".7"/>
    <g transform="translate(250 640)"><ellipse cx="70" cy="92" rx="150" ry="14" fill="#6b5535" opacity=".45" filter="url(#soft)"/><path d="M66 -120L72 90" stroke="#efe9df" stroke-width="7"/><path d="M-80 -70Q66 -200 212 -70Q176 -92 139 -70Q102 -92 66 -70Q30 -92 -7 -70Q-44 -92 -80 -70Z" fill="#d8483b"/><path d="M-7 -70Q10 -140 66 -152Q122 -140 139 -70Q102 -92 66 -70Q30 -92 -7 -70Z" fill="#f6efe4"/></g>`);
}
function night() {
  const r = dice(7), lights = ["#ffd58a", "#ffe9bf", "#ffb45e", "#cfe4ff"];
  const row = (top, color, unit, lit) => { let out = ""; for (let x = -20; x < 1220;) { const w = unit * (0.6 + r()), h = (520 - top) * (0.45 + r() * 0.55); out += `<rect x="${x}" y="${520 - h}" width="${w}" height="${h}" fill="${color}"/>`; for (let wy = 530 - h; wy < 506; wy += 13) for (let wx = x + 6; wx < x + w - 8; wx += 11) if (r() < lit) out += `<rect x="${wx}" y="${wy}" width="5" height="7" fill="${lights[Math.floor(r() * 4)]}" opacity="${0.45 + r() * 0.55}"/>`; x += w + r() * 14; } return out; };
  const city = `<g opacity=".7">${row(150, "#1a2140", 70, 0.1)}</g>${row(250, "#0c1122", 95, 0.24)}`;
  return scene(
    grade("sky", [0, "#060a1c"], [0.6, "#1b2450"], [1, "#5a3f63"]) + grade("water", [0, "#141a34"], [1, "#04060f"]) + blur("soft", 1.2) + blur("glow", 16) + blur("mirror", 5, 20) + cloud("ripple", ".006 .12", [0.02, 0.03, 0.08], 5, -2.2, 4) + cloud("clouds", ".003 .01", [0.45, 0.35, 0.5], 3, -1.6),
    `<rect width="1200" height="540" fill="url(#sky)"/><rect width="1200" height="420" filter="url(#clouds)" opacity=".5"/><g filter="url(#glow)" opacity=".55">${city}</g><g filter="url(#soft)">${city}</g><rect y="518" width="1200" height="282" fill="url(#water)"/><g transform="translate(0 1040) scale(1 -1)" filter="url(#mirror)" opacity=".75"><clipPath id="c"><rect y="240" width="1200" height="282"/></clipPath><g clip-path="url(#c)">${city}</g></g><rect y="518" width="1200" height="282" filter="url(#ripple)" opacity=".8"/>`
    + Array.from({ length: 16 }, () => { const x = r() * 1200, y = 640 + r() * 150, s = 16 + r() * 34; return `<circle cx="${x}" cy="${y}" r="${s}" fill="${lights[Math.floor(r() * 4)]}" opacity="${0.14 + r() * 0.24}" filter="url(#soft)"/>`; }).join(""));
}
function market() {
  const r = dice(11), kinds = [["a", 34], ["b", 30], ["c", 38], ["d", 25], ["e", 32], ["f", 22]];
  const crate = (cx, cy, i) => { const [kind, size] = kinds[i % kinds.length]; let out = `<rect x="${cx}" y="${cy}" width="292" height="258" fill="#20150c"/>`; for (let y = cy + 20; y < cy + 250; y += size * 1.25) for (let x = cx + 20 + r() * 12; x < cx + 280; x += size * 1.55) { const s = size * (0.85 + r() * 0.3), px = x + r() * 10 - 5, py = y + r() * 12 - 6; out += `<ellipse cx="${px + 4}" cy="${py + 8}" rx="${s}" ry="${s}" fill="#120b06" opacity=".55" filter="url(#soft)"/><ellipse cx="${px}" cy="${py}" rx="${s}" ry="${s * (0.88 + r() * 0.12)}" fill="url(#${kind})"/><ellipse cx="${px - s * 0.3}" cy="${py - s * 0.38}" rx="${s * 0.2}" ry="${s * 0.12}" fill="#fff" opacity=".7" filter="url(#soft)"/>`; } return `${out}<path d="M${cx - 6} ${cy + 246}h304v24h-304zM${cx - 8} ${cy - 4}h14v270h-14z" fill="url(#wood)"/>`; };
  let body = `<rect width="1200" height="800" fill="#2a1c10"/>`;
  for (let i = 0; i < 12; i++) body += crate((i % 4) * 300 + 4, Math.floor(i / 4) * 268 + 2, (i * 5 + Math.floor(i / 4)) % 6);
  for (const [x, y, text] of [[190, 190, "2.40"], [760, 210, "1.80"], [470, 480, "3.10"], [1010, 470, "0.95"]]) body += `<g transform="rotate(-4 ${x} ${y})"><rect x="${x + 3}" y="${y + 5}" width="104" height="62" fill="#000" opacity=".5" filter="url(#soft)"/><rect x="${x}" y="${y}" width="104" height="62" fill="#fbf8ee"/><text x="${x + 52}" y="${y + 42}" font-size="34" font-family="sans-serif" font-weight="bold" text-anchor="middle" fill="#1d1d1d">${text}</text></g>`;
  return scene(ball("a", "#ffd9a0", "#f28a1c", "#9a4406") + ball("b", "#ff9d8c", "#cf2222", "#5c0808") + ball("c", "#fff3a6", "#f0c520", "#8f6a05") + ball("d", "#d7f08c", "#79ab2a", "#2c4a0b") + ball("e", "#ffe1cf", "#ee9a72", "#97402b") + ball("f", "#a99ad8", "#46307d", "#150b2e") + grade("wood", [0, "#c79a63"], [1, "#8b5f33"]) + blur("soft", 3), body);
}
const SCENES = { bright: beach(), dark: night(), busy: market() };

const jpeg = async (svg) => `data:image/jpeg;base64,${(await sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer()).toString("base64")}`;

const PALETTES = [
  { background: "#0d1420", surface: "#18222f", ink: "#f4f1ea", muted: "#98a2b3", accent: "#d8b56a", accent2: "#7d8aa0" },
  { background: "#fbf7f0", surface: "#f0e9dc", ink: "#222222", muted: "#6d665c", accent: "#8a4b2d", accent2: "#c9a27c" },
  // A full brand colour: its text has no contrast to spare even on the plain card.
  { background: "#6755e6", surface: "#5646cf", ink: "#ffffff", muted: "#e9e6ff", accent: "#ffd400", accent2: "#f26bf2" },
];
const PEOPLE = [
  { name: "Ada Holm", title: "Innkeeper", company: "Lakeside House", email: "ada@lakeside.example", phone: "+45 20 55 01 34", website: "lakeside.example", socials: [] },
  { name: "Priyanka Raghunathan", title: "Head of Partnerships", company: "Marigold Studio", tagline: "Design for small makers", email: "priyanka@marigoldstudio.example", phone: "+91 98200 41520", website: "marigoldstudio.example", socials: [] },
];
const FINISHES = ["matte", "gloss", "soft-touch", "emboss"];

/** `tone`: what is known about the photo. */
async function cards(photo, tone) {
  const out = [];
  const add = (name, spec) => out.push({ name, spec: { ...spec, animation: "none" } });
  for (const [i, { id: layout }] of LAYOUTS.entries()) for (const orientation of ["landscape", "portrait"]) {
    const n = out.length;
    add(`${layout} ${orientation}`, { ...DEFAULT_SPEC, layout, orientation, palette: PALETTES[(i + (orientation === "portrait" ? 1 : 0)) % 3], finish: FINISHES[n % 4] === "soft-touch" && i % 3 !== 0 ? "matte" : FINISHES[n % 4], typography: ["swiss", "classic-serif", "technical"][n % 3], content: PEOPLE[n % 2], background: { effect: "image", intensity: [0.6, 1, 0.3][n % 3], imageUrl: photo, imageTone: tone, colors: n % 4 === 3 ? [] : [PALETTES[0].background] } });
  }
  // A card from before text was measured that got a new photo, and a picture laid over another effect in the editor.
  const old = { ...DEFAULT_SPEC, layout: "classic", palette: PALETTES[0], content: PEOPLE[0] };
  for (const known of [tone, undefined]) add("older card", withPicture({ ...old, background: { effect: "image", intensity: 1, imageUrl: "/api/files/oldphoto00000000" } }, photo, known));
  const over = withPicture({ ...old, background: { effect: "mesh", intensity: 0.5, colors: [] } }, photo, tone);
  add("picture over an effect", { ...over, background: { ...over.background, imageOpacity: 0.9 } });
  // A light card with a photo nothing is known about, as saved before its tone was kept.
  for (const imageOpacity of [0.35, 0.9]) add(`light card, picture at ${imageOpacity}`, { ...over, palette: PALETTES[1], background: { ...over.background, imageTone: undefined, imageOpacity } });
  add("picture that moves", { ...old, background: { effect: "image", intensity: 0.7, imageUrl: photo, colors: [], motion: { family: "zoom", speed: 1, density: 0.5, scale: 1, direction: 90, seed: 1 } } });
  // What the designer makes from a website with this picture, and from an uploaded photo.
  const { url: stored } = await saveImageBuffer("someone", Buffer.from(photo.split(",")[1], "base64"));
  const brand = { background: "#fbf7f0", text: "#222222", primary: "#8a4b2d", backdrop: { kind: "image", imageUrl: stored, base: "#fbf7f0", colors: ["#f2c7b9", "#a8cbed"], confidence: 0.9 } };
  const site = { url: "https://lakeside.example/", siteName: "Lakeside House", title: "Lakeside House", description: "A small hotel by a lake.", icons: [], text: "", emails: [], phones: [], socials: [], colors: ["#8a4b2d"], fonts: [], scheme: "light", brand };
  const make = async (req, from) => (await designCards({ mode: "standard", variants: 3, seed: 1, quick: true, description: "A small hotel by a lake.", content: PEOPLE[0], ...req }, { premium: true }, from, from && { website: from.url, colors: { palette: [] }, fonts: { all: [] } })).variants;
  const sets = { "website, first card": (await make({}, site)).slice(0, 1), "website, all cards": await make({ siteBackground: "all" }, site), "uploaded photo": await make({ referenceImageUrl: stored, preferences: { effect: "image" } }, null) };
  for (const [name, variants] of Object.entries(sets)) for (const { spec } of variants) {
    assert.equal(spec.background.imageUrl, stored, name);
    add(name, { ...spec, background: { ...spec.background, imageUrl: photo } });
  }
  return out;
}

const W = 1300, COLS = 4, CELL = 300, ROW = 340;
/** Runs in the page: every line of text with its colour and how solid it is, in pixels of the page. */
function measure() {
  // Foil is a gradient between two mixtures of the ink (globals.css); each has to read.
  const rgb = (e, color) => { const probe = document.createElement("i"), c = document.createElement("canvas").getContext("2d"); probe.style.color = color; e.append(probe); c.fillStyle = getComputedStyle(probe).color; c.fillRect(0, 0, 1, 1); probe.remove(); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const painted = (e, style) => { const foil = e.closest(".pc-finish-foil .pc-foil"); return foil ? [rgb(foil, "var(--foil-a)"), rgb(foil, "var(--foil-b)")] : [rgb(e, style.color)]; };
  return [...document.querySelectorAll("[data-n]")].flatMap((card) => [...card.querySelectorAll(".pc-content *")].flatMap((e) => {
    const style = getComputedStyle(e);
    let opacity = 1;
    for (let a = e; !a.classList.contains("pc-content"); a = a.parentElement) opacity *= Number(getComputedStyle(a).opacity);
    if (e.closest("svg,[aria-hidden]")) return [];
    return [...e.childNodes].filter((q) => q.nodeType === 3 && q.data.trim()).flatMap((q) => {
      const g = document.createRange();
      g.selectNodeContents(q);
      return [...g.getClientRects()].map((r) => ({ n: Number(card.dataset.n), side: card.dataset.side, text: q.data, colors: painted(e, style), opacity, box: [r.left + scrollX, r.top + scrollY, r.width, r.height] }));
    });
  }));
}

/** The cards side by side on one page. `extra`: more CSS for it. */
async function sheet(list) {
  const home = await (await fetch(`${BASE}/login`)).text();
  const styles = [...home.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map((m) => m[0]).join(""), css = home.match(/<html[^>]*class="([^"]*)"/)?.[1] ?? "";
  assert.ok(styles, `no style sheets at ${BASE}/login`);
  const sides = list.flatMap(({ spec }, n) => ["front", ...(n % 5 ? [] : ["back"])].map((side) => ({ n, side, html: renderToStaticMarkup(createElement(CardRenderer, { spec: { ...spec, back: { enabled: true, style: "text", text: "Come and see the lake in winter, the door is open" } }, side, still: true, shadow: false })) })));
  const height = Math.ceil(sides.length / COLS) * ROW + 40;
  const cells = sides.map(({ n, side, html }, i) => `<div data-n="${n}" data-side="${side}" style="position:absolute;left:${10 + (i % COLS) * (CELL + 20)}px;top:${10 + Math.floor(i / COLS) * ROW}px;width:${list[n].spec.orientation === "portrait" ? 180 : CELL}px">${html}</div>`).join("");
  const page = (extra) => () => `<!doctype html><html class="${css}"><head>${styles}<style>body{margin:0;background:#888;overflow:hidden}${extra}</style></head><body><div style="position:relative;height:${height}px">${cells}</div><script>onload=async()=>{for(const f of document.fonts)f.load().catch(()=>{});await document.fonts.ready;const o=document.createElement("pre");o.id="out";o.textContent=JSON.stringify((${measure})());document.body.append(o)}</script></body></html>`;
  return { page, sides, size: { width: W, height } };
}

/** What the words stand on: the page without its letters. Large initials are part of the design and stay. */
const BARE = ".pc-content *:not([aria-hidden]){color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}.pc-foil{background:none!important}.pc-content img,.pc-content svg{visibility:hidden}";
const pixels = async (png) => sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });

/** Colour under every text box, as the browser paints it, then the lowest contrast in each box. */
async function weakest(chrome, list) {
  const { page, size } = await sheet(list);
  const found = (await dumpDom(chrome, BASE, "/", { "/": page("") })).match(/<pre id="out">([\s\S]*?)<\/pre>/)?.[1];
  assert.ok(found, "the page was not measured");
  const texts = JSON.parse(found.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"));
  const { data, info } = await pixels(await shoot(chrome, BASE, "/", { "/": page(BARE) }, size));
  const lum = (c) => c.reduce((a, v, i) => a + [0.2126, 0.7152, 0.0722][i] * ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
  const results = texts.flatMap((t) => t.colors.map((color) => ({ ...t, color }))).map(({ n, side, text, color, opacity, box: [x, y, w, h] }) => {
    let least = 99;
    for (let py = Math.floor(y); py < y + h; py++) for (let px = Math.floor(x); px < x + w; px++) {
      const at = (py * info.width + px) * 3, under = [data[at], data[at + 1], data[at + 2]], seen = under.map((v, i) => v + (color[i] - v) * opacity);
      const [a, b] = [lum(seen), lum(under)];
      least = Math.min(least, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
    }
    return { name: `${list[n].name} ${side}: ${text}`, least };
  });
  return { results, shot: () => shoot(chrome, BASE, "/", { "/": page("") }, size) };
}

/** Share of each card where at least 70% of a pixel comes from the photo: the difference between a white and a black photo. */
async function clearShare(chrome) {
  const flat = async (color) => `data:image/png;base64,${(await sharp({ create: { width: 60, height: 40, channels: 3, background: color } }).png().toBuffer()).toString("base64")}`;
  const shots = [];
  // The same cards, designed for one photo, with another in its place.
  const list = await cards(await jpeg(SCENES.busy));
  let sides;
  for (const color of ["#ffffff", "#000000"]) {
    const imageUrl = await flat(color);
    const made = await sheet(list.map((c) => ({ ...c, spec: { ...c.spec, background: { ...c.spec.background, imageUrl } } })));
    sides = made.sides;
    shots.push(await pixels(await shoot(chrome, BASE, "/", { "/": made.page(BARE) }, made.size)));
  }
  const [white, black] = shots, { width } = white.info;
  return sides.map(({ n, side }, i) => {
    const { spec, name } = list[n], portrait = spec.orientation === "portrait", { wMm, hMm } = cardGeometry(spec);
    const w = portrait ? 180 : CELL, h = Math.floor((w * hMm) / wMm), left = 10 + (i % COLS) * (CELL + 20), top = 10 + Math.floor(i / COLS) * ROW;
    let clear = 0;
    for (let y = top; y < top + h; y++) for (let x = left; x < left + w; x++) { const at = (y * width + x) * 3; if (white.data[at] - black.data[at] >= 0.7 * 255) clear++; }
    // Seven lines and a long name fill much of a narrow card, whatever the design.
    return { name, side, layout: spec.layout, finish: spec.finish, least: portrait && spec.content === PEOPLE[1] && side === "front" ? 0.38 : 0.45, clear: clear / (w * h) };
  });
}

const PANELS = ["split", "band", "sidebar"];

describe("words on a photo, drawn by a browser", () => {
  const chrome = findChrome(), skip = chrome ? false : "no Chrome found; set CHROME_PATH";
  for (const [name, svg] of Object.entries(SCENES)) test(`a ${name} photo: every line of text keeps 4.5:1`, { skip }, async () => {
    const { results, shot } = await weakest(chrome, await cards(await jpeg(svg), name === "bright" ? "light" : "dark"));
    if (process.env.PHOTO_SHOTS) writeFileSync(path.join(process.env.PHOTO_SHOTS, `photo-${name}.png`), await shot());
    assert.ok(results.length > 200, `${results.length} lines`);
    const weak = results.filter((r) => r.least < 4.5).sort((a, b) => a.least - b.least);
    assert.equal(weak.length, 0, `${weak.length} of ${results.length}:\n${weak.slice(0, 60).map((r) => `${r.least.toFixed(2)} ${r.name}`).join("\n")}`);
  });
  test("the photo stays clear on about half of every card without a panel, a little less on crowded narrow ones", { skip }, async () => {
    const found = await clearShare(chrome), pc = (v) => `${Math.round(v * 100)}%`.padStart(4);
    if (process.env.PHOTO_SHOTS) console.log(found.map((f) => `${pc(f.clear)}  ${f.name} ${f.side} (${f.layout}, ${f.finish})`).join("\n"));
    const hidden = found.filter((f) => !["older card", "light card, picture at 0.35"].includes(f.name) && !(f.side === "front" && PANELS.includes(f.layout)) && f.clear < f.least);
    assert.equal(hidden.length, 0, hidden.map((f) => `${pc(f.clear)} ${f.name} ${f.side} (${f.layout}, ${f.finish})`).join("\n"));
  });
});

/** Pastel light, strong in the file and behind an even veil on the page, as many websites have it. */
const GLOW = scene(blur("far", 90) + blur("near", 60), `<rect width="1200" height="800" fill="#e6e4e2"/><g filter="url(#far)"><circle cx="420" cy="180" r="230" fill="#ff7a55"/><circle cx="330" cy="560" r="260" fill="#4a8df0"/><circle cx="1010" cy="690" r="240" fill="#f45cf0"/></g><g filter="url(#near)"><circle cx="700" cy="420" r="120" fill="#ffc07a"/></g>`).replace(/<rect[^>]*url\(#grain\)[^>]*>/g, "");
const VEIL = 0.6;

describe("a website's soft backdrop", () => {
  const chrome = findChrome();
  const base = { r: 237, g: 237, b: 237, a: 1 };
  const made = (async () => {
    const file = await sharp(Buffer.from(GLOW)).webp({ quality: 95 }).toBuffer();
    const sceneOf = { base, backdrop: { kind: "solid", base: "#ededed", colors: [], confidence: 0.5 }, images: [{ url: "https://a.example/glow.webp", opacity: 1, covers: true, page: { kind: "solid", base: "#ededed", colors: [], confidence: 0.5 }, wash: [{ stops: [{ ...base, a: VEIL }, { ...base, a: VEIL }], angle: 180, opacity: 1 }] }] };
    const backdrop = await settleBackdrop(sceneOf, async () => file, async (data) => (await saveImageBuffer("someone", data)).url);
    const site = { url: "https://glow.example/", siteName: "Glow", title: "Glow", description: "Software that keeps up.", icons: [], text: "", emails: [], phones: [], socials: [], colors: ["#6755e6"], fonts: [], scheme: "light", brand: { background: "#ededed", text: "#2b2b2b", primary: "#6755e6", backdrop } };
    const { variants } = await designCards({ mode: "standard", variants: 3, seed: 1, quick: true, description: "Software", content: PEOPLE[0], siteBackground: "all" }, { premium: true }, site, { website: site.url, colors: { palette: [] }, fonts: { all: [] } });
    return { file, backdrop, specs: variants.map((v) => v.spec) };
  })();
  /** A card of every layout and finish that carries the backdrop. */
  const all = async () => { const { specs: [s] } = await made; return LAYOUTS.filter((l) => l.id !== "figure").flatMap(({ id }, i) => ["matte", ["gloss", "soft-touch", "spot-gloss", "foil"][i % 4]].map((finish) => ({ ...s, layout: id, finish }))); };
  const wash = (s) => Number(washPaint(s).match(/([\d.]+)\)$/)[1]);
  const shaded = (s) => renderToStaticMarkup(createElement(CardRenderer, { spec: s, side: "front", still: true, shadow: false })).includes("<feGaussianBlur");

  test("the reader notes how strong the picture is and how far the page covers it", async () => {
    const { backdrop, specs } = await made;
    assert.equal(backdrop.kind, "image");
    assert.ok(Math.abs(backdrop.soft.veil - VEIL) < 0.03, `${backdrop.soft.veil}`);
    assert.ok(luminance(backdrop.soft.dark) < 0.35 && luminance(backdrop.soft.light) > 0.7, JSON.stringify(backdrop.soft));
    for (const s of specs) assert.deepEqual([s.background.soft, s.siteLook.background.soft], [backdrop.soft, backdrop.soft]);
  });
  test("lies under one even wash as strong as the site's own, without shades behind the words", async () => {
    for (const s of (await made).specs) {
      assert.ok(Math.abs(wash(s) - VEIL) < 0.06, `${s.layout}: ${wash(s)}`);
      assert.equal(photoShade(s), null);
      assert.equal(shaded(s), false);
      const photo = withPicture(s, "/api/files/someonesphoto00", "light");
      assert.ok(photoShade(photo) && shaded(photo), "a photo keeps its shade");
    }
  });
  test("is still one after saving, another palette or effect and back; a photo in its place is a photo", async () => {
    const { specs: [s], backdrop } = await made;
    const saved = CardSpecSchema.parse(JSON.parse(JSON.stringify(s)));
    assert.deepEqual(saved.background.soft, backdrop.soft);
    assert.deepEqual(withPalette(saved, { accent: "#aa2255" }).background.soft, backdrop.soft);
    const photo = withPicture(saved, "/api/files/someonesphoto00", "dark");
    assert.equal(photo.background.soft, undefined);
    for (const x of [withEffect(saved, "marble"), photo]) assert.deepEqual(withSiteLook(x).background, saved.background);
  });
  test("the words read on every colour of a picture with many hues, under a card of any colour", async () => {
    let seed = 3;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const at = (c, w, paper) => mix(c, paper, w), weak = [];
    const { specs: [s] } = await made;
    for (let i = 0; i < 40; i++) {
      const colors = Array.from({ length: 16 }, () => [next(), next(), next()].map((v) => Math.round(v * 255)));
      const file = await sharp(Buffer.from(colors.flat()), { raw: { width: 4, height: 4, channels: 3 } }).resize(64, 64, { kernel: "cubic" }).png().toBuffer();
      const page = { kind: "solid", base: "#ededed", colors: [], confidence: 0.5 };
      const { soft } = await settleBackdrop({ base, backdrop: page, images: [{ url: "https://a.example/hues.svg", opacity: 1, covers: true, page, wash: [{ stops: [{ ...base, a: 0.7 }, { ...base, a: 0.7 }], angle: 180, opacity: 1 }] }] }, async () => file, async () => "/api/files/hues000000000000");
      assert.ok(soft, `picture ${i} is a backdrop`);
      const px = await sharp(file).removeAlpha().raw().toBuffer(), seen = new Set();
      for (let k = 0; k < px.length; k += 3) seen.add(`#${px.subarray(k, k + 3).toString("hex")}`);
      const background = `#${[next(), next(), next()].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")}`, ink = luminance(background) > 0.18 ? "#000000" : "#ffffff";
      const spec = CardSpecSchema.parse({ ...s, siteLook: undefined, finish: "matte", palette: { ...s.palette, background, ink, muted: mix(ink, background, 0.3) }, background: { ...s.background, soft: { ...soft, veil: 0 } } });
      const w = wash(spec), { muted } = wordPalette(spec);
      for (const word of [ink, muted]) { const least = Math.min(...[...seen].map((c) => contrast(word, at(c, w, background)))); if (least < Math.min(4.5, contrast(ink, background) * 0.94)) weak.push(`${i} ${word} on ${background}: ${least.toFixed(2)}`); }
    }
    assert.deepEqual(weak, []);
  });
  test("odd strengths in a saved card are refused, not drawn", async () => {
    const { specs: [s] } = await made;
    for (const soft of [{}, { dark: "red", light: "#fff", veil: 0.5 }, { dark: "#000000", light: "#ffffff", veil: 7 }, "x"]) assert.equal(CardSpecSchema.safeParse({ ...s, background: { ...s.background, soft } }).success, false, JSON.stringify(soft));
  });
  test("every line of text keeps 4.5:1 on it", { skip: chrome ? false : "no Chrome found; set CHROME_PATH" }, async () => {
    const { file, specs } = await made, imageUrl = `data:image/webp;base64,${file.toString("base64")}`;
    const at = (s) => ({ ...s, background: { ...s.background, imageUrl, motion: undefined }, siteLook: { ...s.siteLook, background: { ...s.siteLook.background, imageUrl } } });
    const list = [...specs, ...(await all())].flatMap((s, i) => [["now", s], ["stronger", { ...s, background: { ...s.background, soft: { ...s.background.soft, veil: 0 } } }]].map(([name, x]) => ({ name: `${i} ${name} ${s.layout} ${s.finish}`, spec: at(x) })));
    const { results, shot } = await weakest(chrome, list);
    if (process.env.PHOTO_SHOTS) writeFileSync(path.join(process.env.PHOTO_SHOTS, "photo-backdrop.png"), await shot());
    assert.ok(results.length > 200, `${results.length} lines`);
    const weak = results.filter((r) => r.least < 4.5).sort((a, b) => a.least - b.least);
    assert.equal(weak.length, 0, `${weak.length} of ${results.length}:\n${weak.slice(0, 40).map((r) => `${r.least.toFixed(2)} ${r.name}`).join("\n")}`);
  });
});

describe("cards saved before there was a shade", () => {
  const palette = PALETTES[1], draw = (spec, side = "front") => renderToStaticMarkup(createElement(CardRenderer, { spec, side, still: true, shadow: false }));
  const old = (background, finish = "matte") => ({ ...DEFAULT_SPEC, layout: "classic", finish, palette, content: PEOPLE[0], background: { effect: "image", intensity: 0.5, ...background } });
  /** What the first release laid over a picture, thinner at the top. */
  const { r, g, b } = Object.fromEntries(["r", "g", "b"].map((k, i) => [k, parseInt(palette.background.slice(1 + 2 * i, 3 + 2 * i), 16)]));
  const wash = `linear-gradient(180deg, rgba(${r}, ${g}, ${b}, 0.52) 0%, rgba(${r}, ${g}, ${b}, 0.71) 100%)`;

  test("keep their own words and the wash they were chosen with, with a photo, one laid over an effect, or none yet", () => {
    for (const side of ["front", "back"]) {
      for (const background of [{ imageUrl: "/api/files/oldphoto00000000" }, {}]) assert.ok(draw(old(background), side).includes(wash), JSON.stringify(background));
      for (const background of [{ imageUrl: "/api/files/oldphoto00000000" }, { effect: "mesh", imageUrl: "/api/files/oldphoto00000000", imageOpacity: 0.8 }]) {
        const spec = old(background), html = draw(spec, side);
        assert.equal(wordPalette(spec), spec.palette);
        assert.ok(!html.includes("<feGaussianBlur"), "no shade");
        assert.ok(html.includes(`--c-ink:${palette.ink}`), "the ink that was picked");
      }
    }
  });
  test("get the shade with the next photo, also when nothing is known about it", () => {
    for (const tone of ["light", "dark", undefined]) {
      const next = withPicture(old({ imageUrl: "/api/files/oldphoto00000000" }), "/api/files/newphoto00000000", tone);
      assert.ok(photoShade(next), `${tone}`);
      assert.ok(draw(next).includes("rgba("));
      assert.ok(!draw(next).includes(wash));
    }
  });
  test("get the shade with one of the newer layouts, whose words have no other way to read, and lose it with the layout", () => {
    const before = old({ imageUrl: "/api/files/oldphoto00000000" }), moved = { ...before, layout: "headline" };
    assert.ok(photoShade(moved) && !draw(moved).includes(wash));
    assert.equal(draw({ ...moved, layout: before.layout }).replace(/pc[A-Za-z0-9]+-?/g, ""), draw(before).replace(/pc[A-Za-z0-9]+-?/g, ""));
  });
  test("the palette's text colours count wherever the editor doesn't say otherwise", () => {
    const red = (spec) => ({ ...spec, palette: { ...spec.palette, ink: "#aa0000" } });
    const measured = old({ colors: [], imageUrl: "/x", imageTone: "light" });
    for (const [spec, says] of [[old({ imageUrl: "/x" }), false], [old({}), false], [measured, true], [{ ...measured, background: { ...measured.background, soft: { dark: "#dddddd", light: "#ffffff", veil: 0.5 } } }, false]]) {
      assert.equal(setsWordColors(spec), says);
      assert.equal(wordPalette(red(spec)).ink === "#aa0000", !says);
    }
  });
});

describe("cards for an uploaded photo", () => {
  const make = async (referenceImageUrl) => (await designCards({ mode: "standard", variants: 3, seed: 1, quick: true, description: "A small hotel by a lake.", content: PEOPLE[0], referenceImageUrl, preferences: { effect: "image" } }, { premium: true }, null, null)).variants.map((v) => v.spec);
  const url = async (svg) => (await saveImageBuffer("someone", await sharp(Buffer.from(svg)).jpeg().toBuffer())).url;
  const darkWords = ({ palette: p }) => luminance(p.ink) < luminance(p.background);

  test("dark words on a bright photo, white ones on the others, on layouts that leave it clear", async () => {
    for (const [name, svg] of Object.entries(SCENES)) {
      const specs = await make(await url(svg));
      assert.deepEqual(specs.map(darkWords), specs.map(() => name === "bright"), name);
      for (const s of specs) assert.ok(!["headline", "monogram", "stacked", "marquee"].includes(s.layout) && s.finish === "matte", `${name}: ${s.layout} ${s.finish}`);
    }
  });
  test("dark words need a light card and a photo known to be bright; the others get a dark shade", () => {
    for (const [i, palette] of PALETTES.entries()) for (const imageTone of ["light", "dark", undefined]) for (const effect of ["image", "mesh"]) {
      const spec = { ...DEFAULT_SPEC, palette, background: { effect, intensity: 0.6, colors: [], imageUrl: "/x", imageTone, imageOpacity: 0.9 } };
      const dark = i === 1 && imageTone === "light", { ink } = wordPalette(spec), { color } = photoShade(spec);
      assert.deepEqual([luminance(ink) < 0.1, luminance(color) > 0.5], [dark, dark], `${i} ${imageTone} ${effect}`);
      assert.ok(dark || luminance(color) < 0.05, color);
    }
  });
  test("a photo that is gone still gives cards", async () => {
    for (const s of await make("/api/files/gonegonegone0000")) assert.ok(contrast(s.palette.ink, s.palette.background) >= 4.5);
  });
});
