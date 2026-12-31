/**
 * Works out how a page's background moves without a browser: CSS animations are read from the
 * page's own @keyframes; for a canvas or WebGL background the page's scripts are downloaded and
 * searched as plain text for what they draw. Nothing from the site is ever run or kept, only the
 * family of movement, a few numbers and colours. Unclear evidence means no movement.
 */
import { createHash } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { covers, isDecor, isShown, type Scene } from "./backdrop";
import { absolutise, afterSilence, attr, isTransient, openTags, safeFetchText, splitBlocks } from "./context";
import type { Sheet, Styles } from "./css";
import { hexOf, parseCssColor, splitTop, toOklab } from "./css-color";
import { textIn, walk, type El } from "./dom";
import type { BackgroundMotion, MotionFamily, SiteBackdrop } from "../types";

/** What the page's code says about its movement, before it is matched to the backdrop's colours. */
export interface MotionRead {
  family: MotionFamily;
  confidence: number;
  speed: number;
  direction: number;
  /** Colours found next to the drawing code. */
  colors: string[];
}

const MAX_SCRIPTS = 10;
const SCRIPT_BYTES = 200 * 1024;
/** Runs beside the logo and backdrop downloads, which usually take as long. */
const FIRST_MS = 1500;
const SECOND_MS = 700;
/** Below this a guess is not used. */
const SURE = 0.6;

/* ------------------------------ What is behind the headline ----------------------------- */

/** Background elements around the headline: decoration beside it at every level up to <body>. */
function behind(root: El, styles: Styles, headline: El | null): El[] {
  const found: El[] = [];
  for (let at = headline; at?.parent && found.length < 60; at = at.parent) {
    if (at !== headline) found.push(at); // a section may animate its own background
    for (const c of at.parent.children) {
      if (c === at || found.length >= 60) continue;
      const live = c.tag === "canvas" || c.tag === "video";
      if ((!live && !isDecor(styles, c)) || !isShown(styles, c)) continue;
      walk(c, (e) => { if (found.length < 60) found.push(e); });
    }
    if (at.tag === "body") break;
  }
  return found;
}

/* ------------------------------------- CSS movement ------------------------------------- */

/** Characters of @keyframes looked at per page. */
const MAX_FRAMES = 2_000_000;

/** All @keyframes rules by name (the last one wins, as in a browser). */
export function readKeyframes(sheets: Sheet[]): Map<string, string> {
  const out = new Map<string, string>();
  let room = MAX_FRAMES;
  for (const { css } of sheets) {
    const at = /@(?:-webkit-)?keyframes\s+["']?([\w-]{1,80})["']?\s*\{/gi;
    for (let m = at.exec(css); m && out.size < 400 && room > 0; m = at.exec(css)) {
      let depth = 1;
      let i = at.lastIndex;
      const stop = Math.min(css.length, i + 6000);
      for (; i < stop && depth; i++) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0;
      room -= i - at.lastIndex + 100;
      if (depth) continue;
      out.set(m[1], css.slice(at.lastIndex, i - 1));
      at.lastIndex = i;
    }
  }
  return out;
}

const seconds = (s: string) => (/^[\d.]+m?s$/.test(s) ? parseFloat(s) / (s.endsWith("ms") ? 1000 : 1) : null);
const bounded = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;

/** Seconds the card's own version of a family takes; keeps the site's pace, within calm limits. */
const PACE: Partial<Record<MotionFamily, number>> = { pan: 24, zoom: 40, blobs: 44, blend: 36, grain: 1.2 };
const pace = (family: MotionFamily, duration: number) => bounded((PACE[family] ?? duration) / duration, 0.5, 1.5);

/** Where a background-position animation heads, in degrees (90 = to the right). */
function heading(frames: string): number {
  const at = [...frames.matchAll(/background-position(-[xy])?\s*:\s*([^;}]{1,60})/gi)].map((m) => {
    const [a, b] = m[2].trim().replace(/left|top/g, "0").replace(/right|bottom/g, "100").replace(/center/g, "50").split(/\s+/).map(parseFloat);
    return m[1] === "-y" ? [0, a || 0] : m[1] === "-x" ? [a || 0, 0] : [a || 0, b || 0];
  });
  const from = at.length > 1 ? at[0] : [0, 0];
  const to = at.find((p) => p[0] !== from[0] || p[1] !== from[1]) ?? [1, 0];
  const dx = to[0] - from[0], dy = to[1] - from[1];
  return Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 450) % 360);
}

export function cssMotion(els: El[], styles: Styles, frames: Map<string, string>): MotionRead | null {
  let best: MotionRead | null = null;
  const offer = (family: MotionFamily, confidence: number, duration: number, direction = 90) => {
    if (!best || confidence > best.confidence) best = { family, confidence, speed: pace(family, duration), direction, colors: [] };
  };
  for (const el of els) for (const pseudo of ["", "before", "after"]) {
    const get = (p: string) => styles.get(el, p, pseudo) ?? "";
    const names = get("animation-name"), whole = get("animation");
    if (!whole && !names) continue;
    if (pseudo && /^(|none|normal)$/.test(get("content"))) continue;
    for (const one of splitTop(whole || names, ",").slice(0, 4)) {
      const parts = one.trim().split(/\s+/);
      const name = [...parts, ...names.split(/[\s,]+/)].find((p) => frames.has(p));
      const duration = parts.map(seconds).find((s) => s !== null) ?? seconds(get("animation-duration").split(",")[0].trim()) ?? 0;
      // Entrances play once; only what never stops is the background's movement.
      if (!name || !/infinite/.test(`${one} ${get("animation-iteration-count")}`) || duration <= 0) continue;
      const f = frames.get(name)!;
      const label = `${el.attrs.class ?? ""} ${el.attrs.id ?? ""} ${name}`;
      const paint = `${get("background")} ${get("background-image")}`;
      const gradient = /gradient\(/i.test(paint);
      const picture = /url\(/i.test(paint) || el.tag === "img" || el.children.some((c) => c.tag === "img");
      const soft = /blur\(\s*(?!0(px)?\s*\))/.test(get("filter")) || /radial-gradient/i.test(paint) || /blob|orb|glow|aurora/i.test(label);
      const moves = /translate|\b(top|left|right|bottom|margin)\s*:/i.test(f);
      if (/noise|grain/i.test(`${label} ${paint}`) && (moves || /background-position/i.test(f)) && duration < 12) offer("grain", 0.8, 1.2);
      else if (/background-position/i.test(f) && gradient) offer("pan", 0.85, Math.max(4, duration), heading(f));
      else if (/scale/i.test(f) && picture && covers(styles, el, pseudo, true) && duration >= 6) offer("zoom", 0.75, duration);
      else if (gradient && /rotate|--[\w-]*angle|hue-rotate/i.test(f) && duration >= 4 && covers(styles, el, pseudo, true)) offer("blend", 0.65, duration);
      else if (soft && (moves || /scale/i.test(f)) && duration >= 3) offer("blobs", 0.7, duration * 2);
    }
  }
  return best;
}

/* ------------------------------------ Drawing scripts ------------------------------------ */

/** Site code only: analytics, players, frameworks and polyfills never draw the hero. */
const FOREIGN = /google|gtm|gtag|analytics|segment|hotjar|clarity|facebook|fbevents|hubspot|hs-scripts|intercom|drift|crisp|recaptcha|turnstile|cookie|consent|onetrust|sentry|datadog|posthog|mixpanel|amplitude|stripe\.com\/v3|polyfill|framework-|webpack-|turbopack-|main-app|jquery|react(-dom)?[.@-]|youtube|vimeo|wistia/i;
/** The site's own address says nothing about the script: a "driftwood.example" is not the chat tool of that name. */
export const isForeign = (script: string, page: URL): boolean => FOREIGN.test(script.replace(`//${page.host}/`, "//"));
const MOVING_NAME = /wave|aurora|particle|fluid|shader|webgl|canvas|scene|gradient|flow|mesh|stars?\b|orbs?\b|smoke|ribbon|three/i;
/** Words from utility frameworks and page structure: they say nothing about which script draws there. */
const COMMON = /^(absolute|relative|fixed|inset|pointer|hidden|block|size|full|canvas|scene|background|container|wrapper|hero|section|content|layout|main|root|page|body|image|picture|static)$/i;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

interface Hooks {
  /** Exact class names and ids a script would look its element up by. */
  names: string[];
  ids: string[];
  /** A canvas is in the page itself. */
  canvas: boolean;
}

function hooksOf(els: El[]): Hooks | null {
  const names = new Set<string>();
  const ids = new Set<string>();
  let canvas = false;
  let wanted = false;
  for (const el of els) {
    if (el.tag === "body" || el.tag === "html" || el.tag === "main") continue;
    const own = `${el.attrs.class ?? ""} ${el.attrs.id ?? ""}`;
    // An empty, named layer is filled in by a script.
    const stage = textIn(el) === 0 && MOVING_NAME.test(own);
    if (el.tag !== "canvas" && !stage) continue;
    if (el.tag === "canvas") canvas = true;
    wanted = true;
    if (el.attrs.id && /^[\w-]{2,60}$/.test(el.attrs.id)) ids.add(el.attrs.id);
    for (const c of own.split(/\s+/)) if (c.length >= 4 && c.length < 60 && !/[:[\]/]/.test(c) && (c.includes("-") || c === el.attrs.id || c.length > 6)) names.add(c);
  }
  return wanted ? { names: [...names].slice(0, 24), ids: [...ids].slice(0, 8), canvas } : null;
}

/** Reads only the part of a bundle that draws. */
function drawingPart(js: string): string {
  if (js.length <= 64_000) return js;
  const marks = [...js.matchAll(/getContext\(|gl_FragColor|gl_PointSize|fragmentShader/g)].slice(0, 6).map((m) => m.index);
  let out = "";
  let end = 0;
  for (const m of marks) {
    const from = Math.max(end, m - 12_000);
    if (m + 12_000 <= end) continue;
    end = m + 12_000;
    out += js.slice(from, end);
  }
  return out;
}

const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

/** Which family a piece of drawing code belongs to, judged by the calls and words it uses. */
export function familyOf(js: string): { family: MotionFamily; confidence: number } | null {
  if (!/requestAnimationFrame|useFrame|setAnimationLoop|\.ticker\b/.test(js) && !/gl_FragColor|tsparticles|particlesJS/i.test(js)) return null;
  const has = (re: RegExp) => re.test(js);
  const score: Partial<Record<MotionFamily, number>> = {};
  const give = (f: MotionFamily, v: number) => { score[f] = Math.max(score[f] ?? 0, v); };
  const shader = has(/gl_FragColor|gl_Position|precision\s+(high|medium)p\s+float|fragmentShader|#version 300 es/);
  if (has(/tsparticles|particlesJS|loadSlim|loadFull/i)) give("particles", 0.75);
  if (shader) {
    const noise = has(/snoise|simplex|perlin|\bfbm\b|noise\s*\(/i);
    if (has(/plane|ribbon|cloth|displace/i) && has(/twist|ribbon|silk|cloth/i)) give("ribbons", 0.72);
    if (noise && has(/\bmix\s*\(|smoothstep/)) give("blend", has(/ribbon|silk|cloth|twist/i) ? 0.55 : 0.68);
    if (has(/gl_PointSize|PointsMaterial/)) give("particles", 0.66);
  }
  if (has(/getContext\(\s*["'`]2d/)) {
    const lines = count(js, /\.lineTo\(|\.bezierCurveTo\(|\.quadraticCurveTo\(/g);
    const arcs = count(js, /\.arc\(/g);
    const round = has(/lineCap\s*=\s*["'`]round/);
    const wraps = has(/%\s*1(?![\d.])/) || has(/lineDashOffset/);
    const waves = count(js, /Math\.(sin|cos)\(/g);
    const chance = count(js, /Math\.random\(/g);
    if (has(/swirl|vortex|vortices|whorl|curl(?!y)|flow-?field/i) && lines && round) give("strokes", 0.78);
    if (lines && round && wraps && !arcs) give("streams", 0.72);
    if (arcs && chance >= 3 && has(/\.(x|y)\s*\+=|\bv[xy]\b|velocity|twinkle/)) give("particles", lines > 2 ? 0.62 : 0.72);
    if (has(/createRadialGradient/) && waves >= 2 && !lines) give("blobs", 0.66);
    if (lines && waves >= 2 && !wraps && !arcs && !chance) give("waves", 0.64);
  }
  const [first, second] = (Object.entries(score) as Array<[MotionFamily, number]>).sort((a, b) => b[1] - a[1]);
  if (!first) return null;
  // Two readings that fit equally well are no reading.
  return { family: first[0], confidence: second && first[1] - second[1] < 0.05 ? first[1] - 0.2 : first[1] };
}

/** The largest list of colours written together in the code, and any single "r,g,b" ink. */
export function colorsIn(js: string): string[] {
  let best: string[] = [];
  for (const m of js.matchAll(/\[\s*(?:["'`]#[0-9a-f]{3,8}["'`]\s*(?:,\s*)?){3,12}\]/gi)) {
    const list = [...new Set((m[0].match(/#[0-9a-f]{3,8}/gi) ?? []).map((c) => parseCssColor(c)).filter((c) => c !== null).map(hexOf))];
    if (list.length > best.length) best = list;
  }
  if (best.length >= 3) return best.slice(0, 9);
  for (const m of js.matchAll(/["'`](?:rgba?\()?(\d{1,3}),\s?(\d{1,3}),\s?(\d{1,3})["'`,]/g)) {
    const c = parseCssColor(`rgb(${m[1]},${m[2]},${m[3]})`);
    if (!c) continue;
    const [, a, b] = toOklab(c);
    if (Math.hypot(a, b) > 0.06) return [hexOf(c)];
  }
  return [];
}

/** Resolves to what is known after `ms` (without the pauses of this process); a slow file never holds up the card. `onMiss` hears of files lost to a passing problem. */
const within = <T>(ms: number, jobs: Array<Promise<T>>, onMiss: (error: unknown) => void): Promise<T[]> => {
  const done: T[] = [];
  let failed = 0;
  let cancel = () => {};
  const all = Promise.all(jobs.map((j) => j.then((v) => { done.push(v); }, (e) => { failed++; if (isTransient(e)) onMiss(e); })));
  return Promise.race([all, new Promise<void>((r) => { cancel = afterSilence(ms, r); })]).then(() => {
    cancel();
    if (done.length + failed < jobs.length) onMiss(new Error("script timed out"));
    return [...done];
  });
};

/** The script looks up, or itself creates, one of the hero's layers. */
function mentions(js: string, hooks: Hooks): boolean {
  if (hooks.ids.some((id) => [`getElementById("${id}")`, `getElementById('${id}')`, `"#${id}"`, `'#${id}'`].some((call) => js.includes(call)))) return true;
  return hooks.names.some((n) => !COMMON.test(n) && new RegExp(`["'\`#. ]${n.replace(/[^\w-]/g, "")}(?![\\w-])`).test(js));
}

interface Script { url: URL | null; name: string; js: string }

async function scriptMotion(html: string, page: URL, hooks: Hooks, onFail: (error: unknown) => void): Promise<MotionRead | null> {
  const { blocks } = splitBlocks(html, ["script"]);
  const inline: Script[] = [];
  const urls = new Set<string>();
  for (const b of blocks) {
    if (/\snomodule\b/i.test(b.open) || /type\s*=\s*["']?(application\/(ld\+)?json|speculationrules|importmap)/i.test(b.open)) continue;
    const src = absolutise(attr(b.open, "src"), page);
    if (src) urls.add(src);
    else if (b.inner.length > 200 && b.inner.length < 200_000) inline.push({ url: null, name: "", js: b.inner });
  }
  for (const t of openTags(html, "link")) {
    const href = /modulepreload/i.test(t) ? absolutise(attr(t, "href"), page) : undefined;
    if (href) urls.add(href);
  }
  // A page's scripts come from one or two hosts: a few shared connections beat one handshake each.
  const agents = { http: new http.Agent({ keepAlive: true, maxSockets: 5 }), https: new https.Agent({ keepAlive: true, maxSockets: 5 }) };
  const load = async (u: string): Promise<Script> => {
    const { url, body } = await safeFetchText(new URL(u), "text/javascript,application/javascript,*/*;q=0.1", SCRIPT_BYTES, { agents }); // how long we wait is decided by within()
    return { url, name: squash(url.pathname.split("/").pop()?.split(/[-.]/)[0] ?? ""), js: body };
  };
  let missed: unknown;
  const miss = (e: unknown) => { missed ??= e; };
  const wanted = [...urls].filter((u) => !isForeign(u, page)).slice(0, MAX_SCRIPTS);
  const scripts = [...inline, ...(await within(FIRST_MS, wanted.map(load), miss))];

  // Lazily loaded parts are named in the entry file; follow the ones called like the hero's layer.
  const stems = hooks.names.map(squash).filter((n) => n.length >= 6 && !COMMON.test(n));
  const lazy = new Set<string>();
  for (const s of scripts) {
    if (!s.url) continue;
    for (const quoted of s.js.slice(0, 60_000).matchAll(/["'`]([\w./-]{9,150}\.js)["'`]/g)) {
      const m = quoted[1].match(/^((?:\.{0,2}\/)?[\w./-]{0,80}?([A-Za-z]\w{3,40})-[\w-]{4,20}\.js)$/);
      if (!m || lazy.size >= 2 || !MOVING_NAME.test(m[2]) || !stems.some((n) => n.startsWith(squash(m[2])))) continue;
      const u = absolutise(m[1], s.url);
      if (u && !urls.has(u)) lazy.add(u);
    }
  }
  const parts = lazy.size ? await within(SECOND_MS, [...lazy].map(load), miss) : [];
  agents.http.destroy();
  agents.https.destroy();

  const drawn = [...scripts, ...parts].map((s) => {
    const js = drawingPart(s.js);
    return { js, named: parts.includes(s) || mentions(s.js, hooks), hit: familyOf(js) };
  }).filter((d) => d.hit);
  // Tied to the hero by name, or the only drawing the whole page has.
  const named = drawn.filter((d) => d.named);
  const pick = (named.length ? named : hooks.canvas && drawn.length === 1 ? drawn : []).sort((a, b) => b.hit!.confidence - a.hit!.confidence)[0];
  if (!pick) {
    // The file that draws the backdrop may be the one that did not arrive.
    if (missed) onFail(missed);
    return null;
  }
  return { family: pick.hit!.family, confidence: pick.hit!.confidence * (pick.named ? 1 : 0.88), speed: 1, direction: 90, colors: colorsIn(pick.js) };
}

/* ----------------------------------------- Result ---------------------------------------- */

/** Never throws; null when nothing moves or when it is not clear what does. `onFail`: nothing was found, but a script was lost to a passing problem. */
export async function readMotion(html: string, page: URL, sheets: Sheet[], read: { root: El; styles: Styles; scene: Scene }, onFail: (error: unknown) => void = () => {}): Promise<MotionRead | null> {
  try {
    const els = behind(read.root, read.styles, read.scene.headline);
    if (els.some((e) => e.tag === "video")) return null; // filmed, not drawn
    const byCss = cssMotion(els, read.styles, readKeyframes(sheets));
    const hooks = hooksOf(els);
    const byScript = hooks ? await scriptMotion(html, page, hooks, onFail) : null;
    return [byScript, byCss].find((m) => m && m.confidence >= SURE) ?? null;
  } catch (e) {
    onFail(e);
    return null;
  }
}

/** Neighbours in hue next to each other, starting after the widest gap: no muddy mixes in between. */
function aroundTheWheel(list: string[]): string[] {
  const hue = (hex: string) => { const [, a, b] = toOklab(parseCssColor(hex)!); return Math.atan2(b, a) / (2 * Math.PI) + 0.5; };
  const all = list.map((c) => ({ c, h: hue(c) })).sort((x, y) => x.h - y.h);
  const gap = (i: number) => (all[i].h - all[(i + all.length - 1) % all.length].h + 1) % 1;
  const start = all.reduce((best, _, i) => (gap(i) > gap(best) ? i : best), 0);
  return [...all.slice(start), ...all.slice(0, start)].map((x) => x.c);
}

/** Puts the movement on the backdrop, if the colours it needs were really found on the page. */
export function settleMotion(found: MotionRead | null, backdrop: SiteBackdrop, primary: string | undefined, host: string): BackgroundMotion | undefined {
  if (!found) return undefined;
  const { family } = found;
  if (family === "zoom" && !backdrop.imageUrl) return undefined;
  let colors: string[] | undefined;
  if (family === "streams" || family === "waves" || family === "particles") {
    const ink = found.colors[0] ?? primary ?? backdrop.colors[0];
    if (!ink) return undefined;
    colors = family === "streams" ? [ink] : found.colors.length ? found.colors.slice(0, 4) : [ink];
  } else if (family !== "zoom" && family !== "grain") {
    const enough = family === "strokes" ? 3 : family === "blobs" ? 1 : 2;
    // What visitors see (a poster picture, a gradient) is better evidence than numbers in code.
    const list = family !== "strokes" && backdrop.colors.length >= enough ? backdrop.colors : found.colors.length >= enough ? found.colors : backdrop.colors;
    if (list.length < enough) return undefined;
    colors = family === "ribbons" ? aroundTheWheel(list.slice(0, 6)) : list.slice(0, 9);
  }
  return {
    family,
    speed: found.speed,
    density: 0.5,
    scale: 1,
    direction: found.direction,
    seed: createHash("sha1").update(host).digest().readUInt32BE(0) >>> 1,
    ...(colors ? { colors } : {}),
  };
}
