/**
 * Business-website context extraction for the generator.
 * Fetches a page server-side with SSRF guards and pulls out brand signals.
 *
 * Contents (line):
 *     93  Fetching: SSRF guard, retries, size caps
 *    402  Extraction: text, colours, fonts, contacts
 *    694  Loading a page with its stylesheets
 */
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { pipeline, type Readable } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { hexToHsl, isNeutral, parseColor } from "./color";
import type { Sheet } from "./css";
import { hexOf, parseCssColor } from "./css-color";
import { findClose } from "./dom";
import { decodeEntities } from "./sanitize";
import { findProfiles } from "./socials";
import type { SiteBackdrop, SocialLink } from "../types";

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
  backdrop?: SiteBackdrop;
  logoTone?: "dark" | "light" | "color";
  logoOpaque?: boolean;
}

export { socialPlatformFor } from "./socials";

const MAX_BYTES = 1000 * 1024;
const TIMEOUT_MS = 5000;
/** The longest any caller may allow one request. */
const MAX_TIMEOUT_MS = 10_000;
const UNREADABLE = "Website could not be read";
/** Stylesheets together get this long, then the page is read with what has arrived. */
const CSS_BUDGET_MS = 7000;
const MAX_CSS_FILE = 1200 * 1024;
const MAX_CSS_TOTAL = 3000 * 1024;
/** Stylesheets of one page, imported ones included. */
const MAX_CSS_FILES = 80;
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
    (first === 0x2001 && w[1] === 0) || // 2001::/32 Teredo, which carries an IPv4 address in disguise
    (first === 0x64 && w[1] === 0xff9b && w[2] === 1) || // 64:ff9b:1::/48 NAT64 inside a network
    (zeros(4) && w[4] === 0xffff && w[5] === 0) || // ::ffff:0:a.b.c.d, translated IPv4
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

/** Node gives each address only 250 ms to connect by default, which far-away servers miss. */
const SLOW_CONNECT = { autoSelectFamilyAttemptTimeout: 1200 } as object;

/** One page load's connections, reused between files. Every socket is opened through guardedLookup. */
interface Agents { http: http.Agent; https: https.Agent }

function request(url: URL, headers: Record<string, string>, signal: AbortSignal, agents?: Agents): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(url, { method: "GET", headers, lookup: guardedLookup, ...SLOW_CONNECT, signal, agent: agents ? agents[url.protocol === "https:" ? "https" : "http"] : false }, (res) => {
      const h: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
      resolve({ status: res.statusCode ?? 0, headers: h, body: res });
    });
    req.on("error", reject);
    req.end();
  });
}

interface FetchOptions {
  agents?: Agents;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Called when an answer starts and with every piece of it. */
  onData?: () => void;
  /** Bytes left for a group of downloads that run side by side. */
  room?: Room;
}
interface Room { left: number }

/** The server answered, and the answer is no. Asking again would not help. */
class RefusedError extends Error {
  /** `gone`: the file does not exist, for visitors either, so nothing is missing. Any other refusal may be meant for us alone. */
  constructor(message: string, readonly gone: boolean) { super(message); }
}

/** Worth a second try: timeouts, dropped connections and 5xx. Not refusals, by the server or by our own guards, nor a host that is wrong for everyone. */
export function isTransient(e: unknown): boolean {
  if (e instanceof RefusedError) return false;
  if (/^(ENOTFOUND|CERT_|ERR_TLS_CERT|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO|HOSTNAME_MISMATCH)/.test(String((e as { code?: unknown })?.code ?? ""))) return false;
  return !/private address|local address|Only http|Too many redirects|Redirect without/.test(e instanceof Error ? e.message : "");
}

export interface RetryOptions {
  /** Both tries together end within this, even while data is still arriving. */
  budgetMs: number;
  /** Start the second try next to the first when nothing arrives within this time (or the flow stops, see PAUSE_MS). */
  slowMs: number;
  /** Give up when nothing has arrived for this long and no second try is left. Default: only at `budgetMs`. */
  idleMs?: number;
  /** Second tries left, shared between the files of one page. */
  retries?: { left: number };
  /** When anything last arrived for a group of files that share the visitor's line: while one moves, the others are waiting, not stuck. */
  line?: { at: number };
}

const LISTEN_MS = 100;

/**
 * Calls `fn` after `ms` of waiting in vain; returns what cancels it. While this process is busy (reading
 * another page, compiling) it cannot hear an answer, and may not even have sent the question. So the wait
 * is counted in short steps, and a step that ended late says nothing about the website.
 */
export function afterSilence(ms: number, fn: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  let silent = 0;
  const step = () => {
    const wait = Math.min(LISTEN_MS, ms - silent);
    const due = Date.now() + wait;
    timer = setTimeout(() => {
      if (Date.now() - due < LISTEN_MS) silent += wait;
      if (silent < ms) step();
      else fn();
    }, wait);
  };
  step();
  return () => clearTimeout(timer);
}

/** Once data flows, a pause this long means the connection is stuck; before that the server may just be thinking. */
const PAUSE_MS = 700;

/** One try. It calls `onData` whenever something arrives, which shows that it is slow rather than stuck. */
type Try<T> = (signal: AbortSignal, timeoutMs: number, attempt: 1 | 2, onData: () => void) => Promise<T>;

/**
 * Runs `get` and, once, a second try: at once when the first fails, or alongside it when nothing
 * arrives. A download that is receiving data is left alone: a second one would only take half of
 * the same slow line. The first success counts and the other try is aborted. Rejects when both
 * fail, or at once on a failure that would only repeat.
 */
export function fetchWithRetry<T>(get: Try<T>, { budgetMs, slowMs, idleMs = budgetMs, retries, line }: RetryOptions): Promise<T> {
  const until = Date.now() + budgetMs;
  return new Promise<T>((resolve, reject) => {
    const stops: AbortController[] = [];
    let running = 0;
    let done = false;
    let hush = () => {};
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      hush();
      clearTimeout(end);
      settle();
      for (const s of stops) s.abort();
    };
    const timedOut = () => finish(() => reject(new Error("Timed out")));
    const maySecond = () => !done && stops.length < 2 && until - Date.now() >= 300 && (!retries || retries.left > 0);
    /** (Re)starts the wait for data. */
    const listen = (wait = slowMs, since = Date.now()) => {
      if (done) return;
      hush();
      const again = maySecond();
      hush = afterSilence(Math.max(1, since + (again ? wait : idleMs) - Date.now()), () => {
        if (line && line.at > since) return listen(wait, line.at);
        // The last shared second try may be taken by another file while this one waits: then wait on.
        if (!again) timedOut();
        else if (!second()) listen();
      });
    };
    const run = () => {
      const left = until - Date.now();
      const stop = new AbortController();
      stops.push(stop);
      running++;
      listen();
      get(stop.signal, left, stops.length as 1 | 2, () => { if (line) line.at = Date.now(); listen(Math.min(slowMs, PAUSE_MS)); }).then(
        (v) => finish(() => resolve(v)),
        (e) => {
          running--;
          if (done) return;
          if (!isTransient(e)) return finish(() => reject(e));
          if (!second() && !running) finish(() => reject(e));
        },
      );
    };
    const second = (): boolean => {
      if (!maySecond()) return false;
      if (retries) retries.left--;
      run();
      return true;
    };
    const end = setTimeout(timedOut, budgetMs);
    run();
  });
}

/** fetch() with SSRF checks on every redirect hop, timeout and byte cap. Returns text. */
export async function safeFetchText(start: URL, accept = "text/html,application/xhtml+xml", max = MAX_BYTES, opts: FetchOptions = {}): Promise<{ url: URL; body: string; contentType: string }> {
  const { url, bytes, contentType } = await safeFetchBytes(start, accept, max, opts);
  return { url, body: new TextDecoder("utf-8", { fatal: false }).decode(bytes), contentType };
}

/** Same guards as safeFetchText, returning raw bytes (used for logo images). */
export async function safeFetchBytes(start: URL, accept: string, max: number, opts: FetchOptions = {}): Promise<{ url: URL; bytes: Uint8Array; contentType: string }> {
  const timeout = AbortSignal.timeout(Math.max(1, Math.min(MAX_TIMEOUT_MS, opts.timeoutMs ?? TIMEOUT_MS)));
  const signal = opts.signal ? AbortSignal.any([timeout, opts.signal]) : timeout;
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUrl(url);
    const res = await request(url, { "user-agent": UA, accept, "accept-language": "en;q=0.9,*;q=0.5", "accept-encoding": "gzip, br" }, signal, opts.agents);
    opts.onData?.();
    if (res.status >= 300 && res.status < 400) {
      res.body.destroy();
      const loc = res.headers.location;
      if (!loc) throw new Error(`Redirect without location (${res.status})`);
      url = new URL(loc, url);
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      res.body.destroy();
      throw res.status >= 500 ? new Error(UNREADABLE) : new RefusedError(`${UNREADABLE} (${res.status})`, res.status === 404 || res.status === 410);
    }
    const bytes = await readCapped(decoded(res), max, opts);
    return { url, bytes, contentType: res.headers["content-type"] ?? "" };
  }
  throw new Error("Too many redirects");
}

/** Unpacks a compressed body as it streams; readCapped() limits the unpacked size, so a "zip bomb" stops at the cap. */
function decoded(res: RawResponse): Readable {
  const enc = (res.headers["content-encoding"] ?? "").trim().toLowerCase();
  const unpack = enc === "gzip" || enc === "x-gzip" ? createGunzip() : enc === "br" ? createBrotliDecompress() : enc === "deflate" ? createInflate() : null;
  if (!unpack) return res.body;
  pipeline(res.body, unpack, () => { /* errors reach the reader through `unpack` */ });
  return unpack;
}

async function readCapped(body: Readable, max: number, { onData, room }: FetchOptions): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  let whole = false;
  try {
    for await (const piece of body as AsyncIterable<Buffer>) {
      const chunk = room && piece.byteLength > room.left ? piece.subarray(0, Math.max(0, room.left)) : piece;
      chunks.push(chunk);
      total += chunk.byteLength;
      if (room) room.left -= chunk.byteLength;
      onData?.();
      if (total >= max || (room && room.left <= 0)) break;
    }
    whole = true;
  } finally {
    body.destroy();
    // A try that failed, or lost against the other one, gives its share back.
    if (room && !whole) room.left += total;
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
  const tags = openTags(html, "meta");
  for (const t of tags) {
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

/**
 * Splits out every <tag …>…</tag>, for the given tags, in one linear pass (a regex with a lazy
 * [\s\S]*? takes quadratic time on a page full of unclosed tags).
 */
export function splitBlocks(html: string, tags: string[]): { rest: string; blocks: Array<{ tag: string; open: string; inner: string }> } {
  const blocks: Array<{ tag: string; open: string; inner: string }> = [];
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

/** Every opening tag of a kind, up to `longest` characters. Linear, also on a page full of unclosed tags. */
export function openTags(html: string, name: string, longest = 1000): string[] {
  const starts = new RegExp(`<(?:${name})\\b`, "gi");
  const out: string[] = [];
  let end = -1;
  for (let m = starts.exec(html); m; m = starts.exec(html)) {
    if (end < starts.lastIndex) end = html.indexOf(">", starts.lastIndex);
    if (end === -1) break;
    if (end - starts.lastIndex > longest) continue;
    out.push(html.slice(m.index, end + 1));
    starts.lastIndex = end + 1;
  }
  return out;
}

/** The page's own CSS: <style> blocks, style="" attributes, plus any fetched stylesheets passed in. */
export function collectCss(html: string, extraCss = ""): string {
  const sources: string[] = splitBlocks(html, ["style", "script"]).blocks.filter((b) => b.tag === "style").map((b) => b.inner);
  for (const m of html.matchAll(/\sstyle\s*=\s*(?:"([^"]{0,4000})"|'([^']{0,4000})')/gi)) sources.push(m[1] ?? m[2] ?? "");
  if (extraCss) sources.push(extraCss);
  return sources.join("\n").slice(0, 2_000_000);
}

/**
 * Colours that ship with Bootstrap 3/4/5, WordPress and Elementor presets, and common widgets.
 * A page showing them says which toolkit was used, not what the brand looks like.
 */
const STOCK_COLORS = new Set(
  ("337ab7 286090 2e6da4 204d74 23527c 428bca 3071a9 2d6ca2 5cb85c 449d44 4cae4c 398439 3c763d dff0d8 d6e9c6 5bc0de 31b0d5 46b8da 31708f 245269 d9edf7 bce8f1 " +
    "f0ad4e ec971f eea236 d58512 8a6d3b fcf8e3 faebcc d9534f c9302c d43f3a ac2925 a94442 843534 f2dede ebccd1 66afe9 2b542c 66512c 245580 1b6d85 d0e9c6 c4e3f3 faf2cc ebcccc c9e2b3 a6e1ec f7e1b5 e4b9b9 c1e2b3 afd9ee f7ecb5 cd0a0a fcefa1 " +
    "007bff 0069d9 0062cc 0056b3 28a745 218838 1e7e34 17a2b8 138496 117a8b ffc107 e0a800 d39e00 dc3545 c82333 bd2130 80bdff 004085 155724 721c24 856404 0c5460 " +
    "0d6efd 0b5ed7 0a58ca 0a53be 198754 157347 146c43 0dcaf0 31d2f2 ffca2c bb2d3b b02a37 6610f2 6f42c1 d63384 fd7e14 20c997 86b7fe 052c65 6ea8fe " +
    "0693e3 cf2e2e ff6900 fcb900 7bdcb5 00d084 8ed1fc 9b51e0 f78da7 2271b1 135e96 007cba 0073aa 6ec1e4 61ce70 007aff").split(" ").map((h) => `#${h}`),
);
export const isStockColor = (hex: string) => STOCK_COLORS.has(hex.toLowerCase());
/** Share buttons and social icons: on nearly every site, never its own colour (unless its buttons say so). */
const SOCIAL_COLORS = new Set("#1877f2 #3b5998 #4267b2 #1da1f2 #55acee #0077b5 #0a66c2 #007bb5 #25d366 #128c7e #e1306c #c13584 #bd081c #e60023 #ff0000 #cd201f #dd4b39 #db4437".split(" "));

const GENERIC_FONTS = new Set([
  "sans-serif", "serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif", "ui-monospace", "ui-rounded",
  "-apple-system", "blinkmacsystemfont", "segoe ui", "roboto", "helvetica", "helvetica neue", "arial", "noto sans", "inherit", "initial",
  "unset", "menlo", "monaco", "consolas", "courier", "courier new", "liberation mono", "sfmono-regular", "sf mono", "lucida console", "helveticaneue", "apple color emoji", "segoe ui emoji", "segoe ui symbol", "noto color emoji", "emoji", "math", "fangsong",
]);

const CODE_FONT = /mono(space)?\b|\bcode|code(pro)?$|sourcecode|menlo|monaco|consolas|courier/i;
export const isCodeFont = (name: string) => CODE_FONT.test(name);

/** A family name as people know it: no quotes, next/font hashes or "Fallback" twins. Undefined for system fonts and icon sets. */
export function cleanFont(raw: string): string | undefined {
  let f = raw.trim().replace(/^['"]|['"]$/g, "").replace(/\s+/g, " ").trim();
  if (!f || f.length > 60 || f.startsWith("var(")) return undefined;
  f = f.replace(/^_+/, "").replace(/_[0-9a-f]{4,}$/i, "").replace(/_/g, " ").replace(/\s+fallback(:.*)?$/i, "").replace(/\s+(variable|vf)$/i, "").trim();
  if (!f || /fallback/i.test(f) || f.length > 40 || GENERIC_FONTS.has(f.toLowerCase()) || /icon|awesome|symbol|glyph|emoji|swiper|slick|^fa[ -]?(brands|solid|regular)?$|^(eicons|dashicons|revicons|etmodules)$|[(){}<>&]/i.test(f)) return undefined;
  return f;
}

/** Families asked for through Google Fonts / Bunny Fonts links. */
export function linkedFonts(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/fonts\.(?:googleapis\.com|bunny\.net)\/css2?\?([^"'\s>]{1,4000})/gi)) {
    for (const f of m[1].matchAll(/family=([^&:]{1,300})/g)) {
      try {
        for (const one of decodeURIComponent(f[1].replace(/\+/g, " ")).split("|")) out.push(one.replace(/:.*$/, "").trim());
      } catch {
        /* malformed */
      }
    }
  }
  return out;
}

/** Font families used by the site, most frequent first (generic/system stacks excluded, code fonts last). */
export function extractFonts(html: string, extraCss = "", limit = 4): string[] {
  const counts = new Map<string, number>();
  const bump = (name: string, w = 1) => {
    const n = cleanFont(name);
    if (n) counts.set(n, (counts.get(n) ?? 0) + w);
  };
  // Google Fonts links name families explicitly; weight them highly.
  const css = collectCss(html, extraCss);
  for (const f of [...linkedFonts(html), ...linkedFonts(css)]) bump(f, 5);
  for (const m of css.matchAll(/@font-face\s{0,20}{[^{}]{0,2000}?font-family\s*:\s*([^;}]{1,200})/gi)) bump(m[1], 2);
  for (const m of css.matchAll(/font-family\s*:\s*([^;}]{1,400})/gi)) bump(m[1].split(",")[0]);
  return [...counts.entries()].sort((a, b) => Number(isCodeFont(a[0])) - Number(isCodeFont(b[0])) || b[1] - a[1]).map(([n]) => n).slice(0, limit);
}

/** Best guess whether the site is dark or light, from its most-declared background colours. */
export function extractScheme(html: string, extraCss = ""): "dark" | "light" | undefined {
  const css = collectCss(html, extraCss);
  const counts = new Map<string, number>();
  const re = /(?:^|[;{\s])(background(?:-color)?|--[\w-]+)\s*:\s*(#[0-9a-f]{3,8}\b|rgba?\([^)]{0,100}\)|white|black)/gi;
  for (const m of css.matchAll(re)) {
    if (counts.size > MAX_COLOURS) break;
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

/** Different colours counted per page. */
const MAX_COLOURS = 20_000;

/** Collect colours from <style> blocks, style="" attributes, external CSS and theme-color; rank by frequency. */
export function extractColors(html: string, limit = 6, extraCss = ""): string[] {
  const css = collectCss(html, extraCss);
  const counts = new Map<string, number>();
  const seen = new Map<string, string | null>();
  /** Counts a colour as written; the same few are written thousands of times. */
  const bump = (text: string, read: (s: string) => string | null) => {
    let hex = seen.get(text);
    if (hex === undefined) {
      if (seen.size > MAX_COLOURS) return;
      seen.set(text, (hex = read(text)));
    }
    if (!hex || isNeutral(hex) || isStockColor(hex) || SOCIAL_COLORS.has(hex)) return;
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  };
  for (const m of css.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) bump(m[0], parseColor);
  // Tailwind writes the opacity as a variable, which is 1 unless something says otherwise.
  const solid = (s: string) => { const c = parseCssColor(s.replace(/[/,]\s*var\([^()]*\)\s*\)$/i, ")")); return c && c.a >= 0.5 ? hexOf(c) : null; };
  for (const m of css.matchAll(/(?:rgba?|hsla?|okl(?:ch|ab))\((?:[^()]|\([^()]{0,60}\)){5,80}\)/gi)) bump(m[0], solid);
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

/** E-mail addresses written in the page, and phone numbers people can read or press there. */
export function contactsIn(html: string): Pick<SiteContext, "emails" | "phones"> {
  const shown = splitBlocks(html, ["script", "style", "svg"]).rest;
  const fullText = decodeEntities(shown);
  // Ids, sizes and coordinates in the tags look like phone numbers too; a tag between two numbers keeps them apart.
  const links = openTags(shown, "a").map((t) => attr(t, "href") ?? "").filter((h) => /^tel:/i.test(h));
  const words = [...links, decodeEntities(shown.replace(/<[^<>]{1,20000}>/g, " | "))].join(" | ");
  const emails = [...new Set((fullText.match(/[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,120}\.[A-Z]{2,24}/gi) ?? []).map((e) => e.toLowerCase()))]
    .filter((e) => !/\.(png|jpe?g|webp|gif|svg)$/.test(e) && !/example\.|sentry|wixpress/.test(e))
    .slice(0, 5);
  const phones = [...new Set((words.match(/(?:tel:)?\+?\d[\d\s().-]{7,18}\d/g) ?? []).map((p) => p.replace(/^tel:/, "").trim()))]
    .filter((p) => p.replace(/\D/g, "").length >= 8 && p.replace(/\D/g, "").length <= 15)
    .slice(0, 5);
  return { emails, phones };
}

/** The links of a page that write an e-mail or call. */
export const contactLinks = (html: string): string => openTags(html, "a").filter((t) => /^(mailto|tel):/i.test(attr(t, "href") ?? "")).join("");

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
  // <img> tags that look like a logo. Not those for visitors without scripts: a slider keeps its customers' logos there.
  for (const t of openTags(splitBlocks(html, ["noscript", "script"]).rest, "img").slice(0, 80)) {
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

  const links = openTags(html, "a").slice(0, 600).map((t) => absolutise(attr(t, "href"), base)).filter((u): u is string => !!u);
  const socials = findProfiles(links, [siteName ?? "", base.hostname.replace(/^www\./, "").split(".")[0]], base.hostname);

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
    ...contactsIn(html),
    socials,
    fonts: extractFonts(html, extraCss),
    scheme: extractScheme(html, extraCss),
  };
}

/* --------------------------------- Loading -------------------------------- */

const LIB_URL = /cdnjs\.cloudflare\.com|bootstrapcdn\.com|cdn\.jsdelivr\.net|unpkg\.com|ajax\.googleapis\.com|code\.jquery\.com|\/wp-includes\/|\/plugins\/(?:woocommerce|elementor|contact-form-7|gutenberg|js_composer|revslider)\/|\/(?:bootstrap|font-?awesome|fontawesome|slick|swiper|owl|animate|jquery|magnific-popup|flexslider|lightbox|fancybox|intl-?tel-?input|select2|dashicons|normalize|aos|splide|glide|uikit|foundation|bulma|materialize|semantic)[\w.-]*\.css/i;

/** Is this file a framework / widget library as shipped, rather than the site's own styling? */
export function isLibrarySheet(url: string, css: string): boolean {
  if (LIB_URL.test(url)) return true;
  const banner = css.slice(0, 700);
  if (/Font Awesome (?:Free|Pro|\d)|animate\.css|Swiper \d|jQuery UI/i.test(banner)) return true;
  // Bootstrap compiled with the site's own colours is the site's styling.
  return /Bootstrap\s+(?:Reboot |Grid |Icons )?v?\d/i.test(banner) && /#(?:0d6efd|007bff|337ab7|428bca)\b/i.test(css);
}

interface PageSheet extends Sheet { url?: string }

/** <link rel=stylesheet> and <style> in document order, which is also their cascade order. */
function pageSheets(html: string, base: URL): Array<{ url?: URL; css?: string }> {
  const out: Array<{ url?: URL; css?: string }> = [];
  const styles = splitBlocks(html, ["style", "script", "noscript"]).blocks.filter((b) => b.tag === "style").map((b) => b.inner);
  let links = 0;
  for (const tag of openTags(html, "link|style", 2000)) {
    if (/^<style/i.test(tag)) {
      const css = styles.shift();
      if (css !== undefined && !/\smedia\s*=\s*["']?print/i.test(tag)) out.push({ css });
      continue;
    }
    const rel = attr(tag, "rel") ?? "";
    const deferred = /\bpreload\b/i.test(rel) && /\sonload\s*=/i.test(tag) && /^style$/i.test(attr(tag, "as") ?? "");
    if (!(/\bstylesheet\b/i.test(rel) || deferred) || /\balternate\b/i.test(rel)) continue;
    if (/^\s*print\s*$/i.test(attr(tag, "media") ?? "") && !/\sonload\s*=/i.test(tag)) continue;
    const href = absolutise(attr(tag, "href"), base);
    if (!href || /fonts\.(?:googleapis\.com|bunny\.net)/i.test(href) || links >= 60) continue;
    if (out.some((o) => o.url?.toString() === href)) continue;
    out.push({ url: new URL(href) });
    links++;
  }
  for (const css of styles) out.push({ css }); // anything the simple scan above did not pair up
  return out;
}

/** Hosts of a page that fails to connect often work with (or without) "www.". */
function otherHost(u: URL): URL | null {
  if (isIP(u.hostname.replace(/^\[|\]$/g, "")) || u.port) return null;
  const v = new URL(u);
  v.hostname = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
  return v.hostname.includes(".") && v.hostname !== u.hostname ? v : null;
}

/** DNS, connection and certificate errors. Not our own refusals (private address), HTTP errors or timeouts. */
export function isConnectionError(e: unknown): boolean {
  const code = String((e as { code?: unknown })?.code ?? "");
  return /^(ENOTFOUND|EAI_|ENODATA|ECONN|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EPROTO|CERT_|ERR_TLS|ERR_SSL|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO|HOSTNAME_MISMATCH)/.test(code);
}

/** Short cause for a log line; never page content. */
export const failureReason = (e: unknown) => String((e as { code?: unknown })?.code ?? (e as Error)?.message ?? e).slice(0, 80);

/** What the person is told when their website can't be read. The cause itself is for the server log. */
export function websiteProblem(website: string, e: unknown): string {
  const url = normaliseUrl(website);
  console.warn(`Website ${url?.host ?? "(no valid address)"} could not be read: ${failureReason(e)}`);
  if (!url || /^(ENOTFOUND|ENODATA)$/.test(String((e as { code?: unknown })?.code))) return "We couldn\u2019t find that website. Please check the address.";
  if (e instanceof RefusedError) return e.gone ? "We couldn\u2019t find that page. Please check the address." : "That website doesn\u2019t let us read it.";
  return "We couldn\u2019t read that website this time.";
}

async function fetchHtml(u: URL, opts: FetchOptions) {
  try {
    return await safeFetchText(u, undefined, MAX_BYTES, opts);
  } catch (e) {
    const other = isConnectionError(e) ? otherHost(u) : null;
    if (!other) throw e instanceof Error && !e.message ? new Error("Website could not be reached") : e;
    // Same guards and certificate checks; if this fails too, the first error is the useful one.
    return await safeFetchText(other, undefined, MAX_BYTES, opts).catch(() => { throw e instanceof Error && !e.message ? new Error("Website could not be reached") : e; });
  }
}

/**
 * The page without its comments. Old sites keep stylesheets and markup for Internet Explorer in them,
 * which no visitor gets. Scripts and styles are left alone: "<!--" means nothing there.
 */
export function withoutComments(html: string): string {
  const starts = /<(?:(script|style|textarea|title)(?=[\s/>])|!--)/gi;
  const unclosed = new Set<string>();
  let out = "";
  let from = 0;
  for (let m = starts.exec(html); m; m = starts.exec(html)) {
    const tag = m[1]?.toLowerCase() ?? "";
    if (unclosed.has(tag)) continue;
    // "<!-->" is a whole comment, so its end may overlap its start.
    const close = tag ? findClose(html, tag, m.index) : html.indexOf("-->", m.index + 2);
    if (close === -1) { unclosed.add(tag); continue; }
    if (!tag) {
      out += html.slice(from, m.index);
      from = close + 3;
    }
    starts.lastIndex = tag ? close : from;
  }
  return out + html.slice(from);
}

/** Fetch a website's HTML plus its linked stylesheets. Throws on network / policy errors. */
export async function fetchSitePage(website: string): Promise<{ url: URL; html: string; css: string; sheets: PageSheet[]; missing: number; failed: string[] }> {
  const u = normaliseUrl(website);
  if (!u) throw new Error("Invalid website URL");
  const agents: Agents = { http: new http.Agent({ keepAlive: true, maxSockets: 10 }), https: new https.Agent({ keepAlive: true, maxSockets: 10 }) };
  try {
    const { url, body: raw, contentType } = await fetchHtml(u, { agents });
    if (contentType && !/html|xml|text\/plain/i.test(contentType)) throw new Error(`Website returned ${contentType}`);
    const body = withoutComments(raw);
    // Each stylesheet goes through the same SSRF guard, timeout and size cap; failures are counted in `missing`.
    const until = Date.now() + CSS_BUDGET_MS;
    const room: Room = { left: MAX_CSS_TOTAL };
    let files = 0;
    let cut = false;
    let missing = 0;
    const failed: string[] = []; // why, for each stylesheet lost to a passing problem
    const retries = { left: 8 };
    const line = { at: Date.now() };
    const load = async (s: URL, depth: number): Promise<PageSheet[]> => {
      const left = until - Date.now();
      const full = room.left <= 0 || files >= MAX_CSS_FILES;
      if (full) cut = true;
      if (left < 50 || full) {
        if (!LIB_URL.test(s.toString())) {
          missing++;
          if (left < 50 && !full) failed.push("stylesheet: no time left");
        }
        return [];
      }
      files++;
      try {
        const { body: css, url: at } = await fetchWithRetry(
          // The second try opens its own connection: the shared one may be what is stuck.
          (signal, timeoutMs, attempt, onData) => safeFetchText(s, "text/css,*/*;q=0.1", MAX_CSS_FILE, { room, agents: attempt === 1 ? agents : undefined, timeoutMs, signal, onData }),
          { budgetMs: left, slowMs: 1000, idleMs: 2000, retries, line },
        );
        if (room.left <= 0) cut = true;
        const imports = depth > 0 ? [] : [...css.slice(0, 20_000).matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]{1,500})["']?\s*\)?([^;]{0,200});/gi)]
          .filter((m) => !/\bprint\b/i.test(m[2]) && !/fonts\.googleapis/i.test(m[1])).slice(0, 12).map((m) => absolutise(m[1], at)).filter((x): x is string => !!x);
        const inner = await Promise.all(imports.map((i) => load(new URL(i), depth + 1)));
        return [...inner.flat(), { css, url: at.toString(), lib: isLibrarySheet(at.toString(), css) }];
      } catch (e) {
        if (!LIB_URL.test(s.toString()) && (isTransient(e) || (e instanceof RefusedError && !e.gone))) {
          missing++;
          failed.push(`stylesheet: ${failureReason(e)}`);
        }
        return [];
      }
    };
    const sheets = (await Promise.all(pageSheets(body, url).map(async (s): Promise<PageSheet[]> => (s.url ? load(s.url, 0) : [{ css: s.css ?? "" }])))).flat();
    if (cut) failed.push("stylesheets: more than are read for one page");
    return { url, html: body, css: sheets.filter((s) => s.url && !s.lib).map((s) => s.css).join("\n"), sheets, missing, failed };
  } finally {
    agents.http.destroy();
    agents.https.destroy();
  }
}

/** Fetch and analyse a website. Throws on network / policy errors. */
export async function fetchSiteContext(website: string): Promise<SiteContext> {
  const { url, html, css } = await fetchSitePage(website);
  return extractContext(html, url, css);
}
