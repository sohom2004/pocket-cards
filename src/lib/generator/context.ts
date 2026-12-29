/**
 * Business-website context extraction for the generator.
 * Fetches a page server-side with SSRF guards and pulls out brand signals.
 *
 * Contents (line):
 *      21  What a website read gives
 *      98  Address checks
 *     192  Downloading
 *     252  Extraction: blocks and tags, text, CSS, fonts, colours
 *     422  extractContext
 *     498  Stylesheets, fetchSitePage, fetchSiteContext
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { hexToHsl, isNeutral, parseColor } from "./color";
import { decodeEntities } from "./sanitize";
import type { SocialLink } from "../types";

export interface SiteContext {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  ogImage?: string;
  themeColor?: string;
  /** Absolute icon / logo URL candidates, best first. */
  icons: string[];
  /** Visible text snippet (≤ 1500 chars). */
  text: string;
  /** Brand-ish colours ranked by frequency (hex), neutrals excluded. */
  colors: string[];
  /** Emails / phones literally present on the page (used to allow LLM-found contacts). */
  emails: string[];
  phones: string[];
  /** Social profile links found in <a href>. */
  socials: SocialLink[];
  /** Font families the site uses (from its CSS / Google Fonts links), most used first. */
  fonts: string[];
  /** Whether the site's look is predominantly dark or light (best guess from its CSS backgrounds). */
  scheme?: "dark" | "light";
  /** Role-based design tokens, set by the brand analyser (brand.ts). */
  brand?: BrandTokens;
}

export interface BrandTokens {
  background?: string;
  text?: string;
  primary?: string;
  secondary?: string;
  headingFont?: string;
  bodyFont?: string;
  corners?: "sharp" | "soft" | "round";
}

const SOCIAL_HOSTS: Array<[RegExp, SocialLink["platform"]]> = [
  [/(^|\.)linkedin\.com$/, "linkedin"],
  [/(^|\.)(x|twitter)\.com$/, "x"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)github\.com$/, "github"],
  [/(^|\.)dribbble\.com$/, "dribbble"],
  [/(^|\.)behance\.net$/, "behance"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)facebook\.com$/, "facebook"],
];

export function socialPlatformFor(url: string): SocialLink["platform"] | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    for (const [re, p] of SOCIAL_HOSTS) if (re.test(host)) return p;
  } catch {
    /* ignore */
  }
  return null;
}

const MAX_BYTES = 500 * 1024;
const TIMEOUT_MS = 5000;
const UA = "PocketCardsBot/1.0 (+business card generator)";

export function normaliseUrl(input: string): URL | null {
  let s = input.trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s.replace(/^\/+/, "")}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname.includes(".") && isIP(u.hostname) === 0) return null;
    u.hash = "";
    return u;
  } catch {
    return null;
  }
}

/* ------------------------------ SSRF guard ------------------------------ */

function ipv4Private(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return true;
  const [a, b] = p;
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

/** Expands any IPv6 text form (incl. "::" and a dotted IPv4 tail) to 8 numbers, or null. */
function ipv6Words(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0];
  const dotted = s.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    if ([a, b, c, d].some((n) => n > 255)) return null;
    s = s.slice(0, dotted.index) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const words = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail].map((h) => parseInt(h, 16));
  return words.length === 8 && words.every((w) => Number.isInteger(w) && w >= 0 && w <= 0xffff) ? words : null;
}

function ipv6Private(ip: string): boolean {
  const w = ipv6Words(ip);
  if (!w) return true;
  const zeros = (n: number) => w.slice(0, n).every((x) => x === 0);
  // IPv4 carried inside IPv6 (::ffff:a.b.c.d mapped, ::a.b.c.d compatible, 64:ff9b::/96 NAT64):
  // judge the embedded IPv4 address, whatever text form it was written in.
  const embedded = (zeros(5) && w[5] === 0xffff) || zeros(6) || (w[0] === 0x64 && w[1] === 0xff9b && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0);
  if (embedded) {
    if (zeros(6) && w[6] === 0 && w[7] <= 1) return true; // :: and ::1
    return ipv4Private(`${w[6] >> 8}.${w[6] & 255}.${w[7] >> 8}.${w[7] & 255}`);
  }
  const first = w[0];
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link local
    (first & 0xffc0) === 0xfec0 || // fec0::/10 site local (deprecated)
    (first & 0xff00) === 0xff00 || // multicast
    (first === 0x2001 && w[1] === 0x0db8) || // documentation
    (first === 0x2002) // 6to4 can tunnel to any IPv4, including private ones
  );
}

export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return ipv4Private(ip);
  if (v === 6) return ipv6Private(ip);
  return true;
}

/** Throws if the URL is not http(s) or names a local host. Addresses are checked at connect time. */
export async function assertPublicUrl(u: URL): Promise<void> {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http(s) URLs are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Refusing to fetch a local address");
  }
  if (isIP(host) && isPrivateIp(host)) throw new Error("Refusing to fetch a private address");
}

/**
 * DNS lookup used for the actual connection. Every resolved address is checked, and the socket
 * connects to the address that was checked, so a name that answers "public" first and "private"
 * on the next lookup (DNS rebinding) can't slip through.
 */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  const timer = setTimeout(() => callback(new Error("DNS lookup timed out"), "", 4), TIMEOUT_MS);
  dnsLookup(hostname, { all: true, family: options.family as 0 | 4 | 6 | undefined }, (err, addrs) => {
    clearTimeout(timer);
    if (err) return callback(err, "", 4);
    const list = addrs as LookupAddress[];
    if (!list.length || list.some((a) => isPrivateIp(a.address))) {
      return callback(new Error("Refusing to fetch a private address"), "", 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

interface RawResponse { status: number; headers: Record<string, string>; body: IncomingMessage }

function request(url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(url, { method: "GET", headers, lookup: guardedLookup, signal, agent: false }, (res) => {
      const h: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
      resolve({ status: res.statusCode ?? 0, headers: h, body: res });
    });
    req.on("error", reject);
    req.end();
  });
}

/** fetch() with SSRF checks on every redirect hop, timeout and byte cap. Returns text. */
export async function safeFetchText(start: URL, accept = "text/html,application/xhtml+xml"): Promise<{ url: URL; body: string; contentType: string }> {
  const { url, bytes, contentType } = await safeFetchBytes(start, accept, MAX_BYTES);
  return { url, body: new TextDecoder("utf-8", { fatal: false }).decode(bytes), contentType };
}

/** Same guards as safeFetchText, returning raw bytes (used for logo images). */
export async function safeFetchBytes(start: URL, accept: string, max: number): Promise<{ url: URL; bytes: Uint8Array; contentType: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUrl(url);
    const res = await request(url, { "user-agent": UA, accept, "accept-language": "en;q=0.9,*;q=0.5", "accept-encoding": "identity" }, signal);
    if (res.status >= 300 && res.status < 400) {
      res.body.destroy();
      const loc = res.headers.location;
      if (!loc) throw new Error(`Redirect without location (${res.status})`);
      url = new URL(loc, url);
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      res.body.destroy();
      throw new Error("Website could not be read");
    }
    const bytes = await readCapped(res.body, max);
    return { url, bytes, contentType: res.headers["content-type"] ?? "" };
  }
  throw new Error("Too many redirects");
}

async function readCapped(body: IncomingMessage, max: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of body as AsyncIterable<Buffer>) {
      chunks.push(chunk);
      total += chunk.byteLength;
      if (total >= max) break;
    }
  } finally {
    body.destroy();
  }
  return new Uint8Array(Buffer.concat(chunks).subarray(0, max));
}

/* ------------------------------ extraction ------------------------------ */

export const attr = (tag: string, name: string): string | undefined => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  const v = m ? (m[1] ?? m[2] ?? m[3]) : undefined;
  return v !== undefined ? decodeEntities(v).trim() : undefined;
};

function metaContent(html: string, key: string): string | undefined {
  for (const t of openTags(html, "meta")) {
    const n = (attr(t, "name") ?? attr(t, "property") ?? attr(t, "itemprop") ?? "").toLowerCase();
    if (n === key) {
      const c = attr(t, "content");
      if (c) return c;
    }
  }
  return undefined;
}

export function absolutise(href: string | undefined, base: URL): string | undefined {
  if (!href) return undefined;
  try {
    const u = new URL(href, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export interface Block { tag: string; open: string; inner: string }

/**
 * Splits out every <tag …>…</tag>, for the given tags, in one linear pass (a regex with a lazy
 * [\s\S]*? takes quadratic time on a page full of unclosed tags). Comments are left out too.
 */
export function splitBlocks(html: string, tags: string[]): { rest: string; blocks: Block[] } {
  const blocks: Block[] = [];
  const starts = new RegExp(`<(?:(${tags.join("|")})(?=[\\s/>])|!--)`, "gi");
  const unclosed = new Set<string>();
  let rest = "";
  let from = 0;
  for (let m = starts.exec(html); m; m = starts.exec(html)) {
    const tag = m[1]?.toLowerCase() ?? "";
    if (unclosed.has(tag)) continue;
    const openEnd = tag ? html.indexOf(">", m.index) : m.index + 3;
    const closer = tag ? new RegExp(`</${tag}(?=[\\s/>])`, "gi") : /-->/g;
    closer.lastIndex = openEnd;
    const close = openEnd === -1 ? -1 : (closer.exec(html)?.index ?? -1);
    if (close === -1) { unclosed.add(tag); continue; }
    if (tag) blocks.push({ tag, open: html.slice(m.index, openEnd + 1), inner: html.slice(openEnd + 1, close) });
    const end = html.indexOf(">", close);
    rest += html.slice(from, m.index) + " ";
    from = end === -1 ? html.length : end + 1;
    starts.lastIndex = from;
  }
  return { rest: rest + html.slice(from), blocks };
}

/** Every opening tag of a kind, up to 1000 characters. Linear, also on a page full of unclosed tags. */
export function openTags(html: string, name: string): string[] {
  const starts = new RegExp(`<${name}\\b`, "gi");
  const out: string[] = [];
  let end = -1;
  for (let m = starts.exec(html); m; m = starts.exec(html)) {
    if (end < starts.lastIndex) end = html.indexOf(">", starts.lastIndex);
    if (end === -1) break;
    if (end - starts.lastIndex > 1000) continue;
    out.push(html.slice(m.index, end + 1));
    starts.lastIndex = end + 1;
  }
  return out;
}

export function extractVisibleText(html: string, max = 1500): string {
  const text = splitBlocks(html, ["script", "style", "noscript", "svg", "template", "iframe", "head"]).rest
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/section|\/header|\/footer)\b[^<>]{0,1000}>/gi, ". ")
    .replace(/<[^<>]{1,20000}>/g, " ");
  return decodeEntities(text)
    .replace(/\s+/g, " ")
    .replace(/ ?\.(?: ?\.)+ ?/g, ". ")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(0, max);
}

/** All CSS on the page: <style> blocks, style="" attributes, plus any fetched external stylesheets. */
export function collectCss(html: string, extraCss = ""): string {
  const sources: string[] = splitBlocks(html, ["style"]).blocks.map((b) => b.inner);
  for (const m of html.matchAll(/\sstyle\s*=\s*(?:"([^"]{0,4000})"|'([^']{0,4000})')/gi)) sources.push(m[1] ?? m[2] ?? "");
  if (extraCss) sources.push(extraCss);
  return sources.join("\n").slice(0, 1_200_000);
}

const GENERIC_FONTS = new Set([
  "sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded",
  "-apple-system", "blinkmacsystemfont", "segoe ui", "roboto", "helvetica", "helvetica neue", "arial", "noto sans", "inherit", "initial",
  "unset", "apple color emoji", "segoe ui emoji", "segoe ui symbol", "noto color emoji", "emoji", "math", "fangsong",
]);

/** Font families used by the site, most frequent first (generic/system stacks excluded). */
export function extractFonts(html: string, extraCss = "", limit = 4): string[] {
  const counts = new Map<string, number>();
  const bump = (name: string, w = 1) => {
    const n = name.trim().replace(/^['"]|['"]$/g, "").replace(/\s+/g, " ").trim();
    if (!n || n.length > 40 || n.startsWith("var(") || GENERIC_FONTS.has(n.toLowerCase()) || /icon|awesome|symbols|glyph/i.test(n)) return;
    counts.set(n, (counts.get(n) ?? 0) + w);
  };
  // Google Fonts links name families explicitly; weight them highly.
  for (const m of html.matchAll(/fonts\.googleapis\.com\/css2?\?([^"'\s>]+)/gi)) {
    for (const f of m[1].matchAll(/family=([^&:]+)/g)) {
      try {
        bump(decodeURIComponent(f[1].replace(/\+/g, " ")), 5);
      } catch {
        /* malformed */
      }
    }
  }
  const css = collectCss(html, extraCss);
  for (const m of css.matchAll(/@font-face\s{0,20}{[^{}]{0,2000}?font-family\s*:\s*([^;}]{1,200})/gi)) bump(m[1], 2);
  for (const m of css.matchAll(/font-family\s*:\s*([^;}]{1,400})/gi)) bump(m[1].split(",")[0]);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, limit);
}

/** Best guess whether the site is dark or light, from its most-declared background colours. */
export function extractScheme(html: string, extraCss = ""): "dark" | "light" | undefined {
  const css = collectCss(html, extraCss);
  const counts = new Map<string, number>();
  const re = /(?:^|[;{\s])(background(?:-color)?|--[\w-]+)\s*:\s*(#[0-9a-f]{3,8}\b|rgba?\([^)]{0,100}\)|white|black)/gi;
  for (const m of css.matchAll(re)) {
    if (!/bg|background/i.test(m[1])) continue;
    const hex = parseColor(m[2]);
    if (hex) counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (!top.length) return undefined;
  let dark = 0;
  let total = 0;
  for (const [hex, n] of top) {
    total += n;
    if (hexToHsl(hex).l < 0.35) dark += n;
  }
  return dark / total > 0.5 ? "dark" : "light";
}

/** Collect colours from <style> blocks, style="" attributes, external CSS and theme-color; rank by frequency. */
export function extractColors(html: string, limit = 6, extraCss = ""): string[] {
  const css = collectCss(html, extraCss);
  const counts = new Map<string, number>();
  const bump = (hex: string | null, w = 1) => {
    if (!hex || isNeutral(hex)) return;
    counts.set(hex, (counts.get(hex) ?? 0) + w);
  };
  for (const m of css.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) bump(parseColor(m[0]));
  for (const m of css.matchAll(/(?:rgba?|hsla?)\([^)]{0,100}\)/gi)) bump(parseColor(m[0]));
  // Merge near-duplicates (same hue family & lightness) so ranking isn't fragmented.
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const out: string[] = [];
  for (const [hex] of ranked) {
    const h = hexToHsl(hex);
    const dup = out.some((o) => {
      const k = hexToHsl(o);
      const dh = Math.min(Math.abs(k.h - h.h), 360 - Math.abs(k.h - h.h));
      return dh < 12 && Math.abs(k.l - h.l) < 0.1 && Math.abs(k.s - h.s) < 0.2;
    });
    if (!dup) out.push(hex);
    if (out.length >= limit) break;
  }
  return out;
}

export function extractContext(html: string, base: URL, extraCss = ""): SiteContext {
  const head = html.slice(0, 200000);
  const titleRaw = splitBlocks(head, ["title"]).blocks[0]?.inner;
  const title = titleRaw ? decodeEntities(titleRaw).replace(/\s+/g, " ").trim().slice(0, 160) : undefined;
  const description = (metaContent(head, "description") ?? metaContent(head, "og:description"))?.slice(0, 400);
  const siteName = metaContent(head, "og:site_name")?.slice(0, 100) ?? metaContent(head, "application-name")?.slice(0, 100);
  const ogImage = absolutise(metaContent(head, "og:image") ?? metaContent(head, "twitter:image"), base);
  const theme = parseColor(metaContent(head, "theme-color") ?? metaContent(head, "msapplication-tilecolor"));

  const icons: Array<{ url: string; score: number }> = [];
  for (const t of openTags(head, "link")) {
    const rel = (attr(t, "rel") ?? "").toLowerCase();
    if (!/icon|logo|mask-icon/.test(rel)) continue;
    const url = absolutise(attr(t, "href"), base);
    if (!url) continue;
    const size = parseInt(attr(t, "sizes")?.split("x")[0] ?? "0", 10) || 0;
    const score = (rel.includes("apple-touch") ? 300 : 0) + (url.endsWith(".svg") ? 250 : 0) + size;
    icons.push({ url, score });
  }
  // <img> tags that look like a logo
  for (const t of openTags(html, "img").slice(0, 80)) {
    const hay = `${attr(t, "src") ?? ""} ${attr(t, "alt") ?? ""} ${attr(t, "class") ?? ""} ${attr(t, "id") ?? ""}`.toLowerCase();
    if (!hay.includes("logo")) continue;
    const url = absolutise(attr(t, "src"), base);
    if (url && !url.startsWith("data:")) icons.push({ url, score: 400 });
  }
  icons.push({ url: new URL("/favicon.ico", base).toString(), score: -1 });
  const seen = new Set<string>();
  const iconList = icons
    .sort((a, b) => b.score - a.score)
    .map((i) => i.url)
    .filter((u) => (seen.has(u) ? false : (seen.add(u), true)))
    .slice(0, 5);

  const text = extractVisibleText(html);
  const colors = extractColors(html, 6, extraCss);
  if (theme && !isNeutral(theme) && !colors.includes(theme)) colors.unshift(theme);

  const fullText = decodeEntities(splitBlocks(html, ["script", "style"]).rest);
  const emails = [...new Set((fullText.match(/[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,120}\.[A-Z]{2,24}/gi) ?? []).map((e) => e.toLowerCase()))]
    .filter((e) => !/\.(png|jpe?g|webp|gif|svg)$/.test(e) && !/example\.|sentry|wixpress/.test(e))
    .slice(0, 5);
  const phones = [...new Set((fullText.match(/(?:tel:)?\+?\d[\d\s().-]{7,18}\d/g) ?? []).map((p) => p.replace(/^tel:/, "").trim()))]
    .filter((p) => p.replace(/\D/g, "").length >= 8 && p.replace(/\D/g, "").length <= 15)
    .slice(0, 5);

  const socials: SocialLink[] = [];
  for (const t of openTags(html, "a").slice(0, 600)) {
    const url = absolutise(attr(t, "href"), base);
    if (!url) continue;
    const platform = socialPlatformFor(url);
    if (!platform || socials.some((s) => s.platform === platform)) continue;
    const path = new URL(url).pathname;
    if (path.length < 2 || /\/(sharer|share|intent|dialog)/i.test(path)) continue;
    socials.push({ platform, url: url.replace(/\?.*$/, "") });
    if (socials.length >= 6) break;
  }

  return {
    url: base.toString(),
    title,
    description,
    siteName,
    ogImage,
    themeColor: theme ?? undefined,
    icons: iconList,
    text,
    colors: colors.slice(0, 6),
    emails,
    phones,
    socials,
    fonts: extractFonts(html, extraCss),
    scheme: extractScheme(html, extraCss),
  };
}

/** Linked stylesheets (most sites keep their brand colours and fonts there, not inline). */
function stylesheetUrls(html: string, base: URL, max = 4): URL[] {
  const out: URL[] = [];
  for (const t of openTags(html.slice(0, 300000), "link")) {
    if (!/\bstylesheet\b/i.test(attr(t, "rel") ?? "")) continue;
    const href = absolutise(attr(t, "href"), base);
    if (!href || !/^https?:/i.test(href) || /fonts\.googleapis\.com/i.test(href)) continue;
    try {
      out.push(new URL(href));
    } catch {
      /* ignore */
    }
    if (out.length >= max) break;
  }
  return out;
}

/** Fetch a website's HTML plus its linked stylesheets. Throws on network / policy errors. */
export async function fetchSitePage(website: string): Promise<{ url: URL; html: string; css: string }> {
  const u = normaliseUrl(website);
  if (!u) throw new Error("Invalid website URL");
  const { url, body, contentType } = await safeFetchText(u);
  if (contentType && !/html|xml|text\/plain/i.test(contentType)) throw new Error(`Website returned ${contentType}`);
  // Each stylesheet goes through the same SSRF guard, timeout and size cap; failures are ignored.
  const sheets = await Promise.all(
    stylesheetUrls(body, url).map((s) => safeFetchText(s, "text/css,*/*;q=0.1").then((r) => r.body).catch(() => "")),
  );
  return { url, html: body, css: sheets.join("\n") };
}

/** Fetch and analyse a website. Throws on network / policy errors. */
export async function fetchSiteContext(website: string): Promise<SiteContext> {
  const { url, html, css } = await fetchSitePage(website);
  return extractContext(html, url, css);
}
