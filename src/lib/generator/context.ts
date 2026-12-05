/**
 * Business-website context extraction for the generator.
 * Fetches a page server-side with SSRF guards and pulls out brand signals.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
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

function ipv6Private(ip: string): boolean {
  const s = ip.toLowerCase();
  if (s === "::" || s === "::1") return true;
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8");
}

export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return ipv4Private(ip);
  if (v === 6) return ipv6Private(ip);
  return true;
}

/** Throws if the URL points at localhost / private network space. */
export async function assertPublicUrl(u: URL): Promise<void> {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http(s) URLs are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Refusing to fetch a local address");
  }
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Refusing to fetch a private address");
    return;
  }
  const addrs = await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error("Refusing to fetch a private address");
}

/** fetch() with SSRF checks on every redirect hop, timeout and byte cap. Returns text. */
export async function safeFetchText(start: URL, accept = "text/html,application/xhtml+xml"): Promise<{ url: URL; body: string; contentType: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUrl(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { "user-agent": UA, accept, "accept-language": "en;q=0.9,*;q=0.5" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!loc) throw new Error(`Redirect without location (${res.status})`);
      url = new URL(loc, url);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Website responded ${res.status}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    const body = await readCapped(res, MAX_BYTES);
    return { url, body, contentType };
  }
  throw new Error("Too many redirects");
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const buf = new Uint8Array(Math.min(total, max));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, buf.length - off);
    buf.set(c.subarray(0, take), off);
    off += take;
    if (off >= buf.length) break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

/* ------------------------------ extraction ------------------------------ */

const attr = (tag: string, name: string): string | undefined => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  const v = m ? (m[1] ?? m[2] ?? m[3]) : undefined;
  return v !== undefined ? decodeEntities(v).trim() : undefined;
};

function metaContent(html: string, key: string): string | undefined {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const t of tags) {
    const n = (attr(t, "name") ?? attr(t, "property") ?? attr(t, "itemprop") ?? "").toLowerCase();
    if (n === key) {
      const c = attr(t, "content");
      if (c) return c;
    }
  }
  return undefined;
}

function absolutise(href: string | undefined, base: URL): string | undefined {
  if (!href) return undefined;
  try {
    const u = new URL(href, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function extractVisibleText(html: string, max = 1500): string {
  const text = html
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/section|\/header|\/footer)\b[^>]*>/gi, ". ")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(text)
    .replace(/\s+/g, " ")
    .replace(/(\s*\.\s*){2,}/g, ". ")
    .replace(/^[.\s]+/, "")
    .trim()
    .slice(0, max);
}

/** Collect colours from <style> blocks, style="" attributes and theme-color; rank by frequency. */
export function extractColors(html: string, limit = 6): string[] {
  const sources: string[] = [];
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) sources.push(m[1]);
  for (const m of html.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) sources.push(m[1] ?? m[2] ?? "");
  const css = sources.join("\n").slice(0, 400000);
  const counts = new Map<string, number>();
  const bump = (hex: string | null, w = 1) => {
    if (!hex || isNeutral(hex)) return;
    counts.set(hex, (counts.get(hex) ?? 0) + w);
  };
  for (const m of css.matchAll(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi)) bump(parseColor(m[0]));
  for (const m of css.matchAll(/rgba?\([^)]*\)/gi)) bump(parseColor(m[0]));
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

export function extractContext(html: string, base: URL): SiteContext {
  const head = html.slice(0, 200000);
  const titleRaw = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const title = titleRaw ? decodeEntities(titleRaw).replace(/\s+/g, " ").trim().slice(0, 160) : undefined;
  const description = (metaContent(head, "description") ?? metaContent(head, "og:description"))?.slice(0, 400);
  const siteName = metaContent(head, "og:site_name")?.slice(0, 100) ?? metaContent(head, "application-name")?.slice(0, 100);
  const ogImage = absolutise(metaContent(head, "og:image") ?? metaContent(head, "twitter:image"), base);
  const theme = parseColor(metaContent(head, "theme-color") ?? metaContent(head, "msapplication-tilecolor"));

  const icons: Array<{ url: string; score: number }> = [];
  for (const t of head.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = (attr(t, "rel") ?? "").toLowerCase();
    if (!/icon|logo|mask-icon/.test(rel)) continue;
    const url = absolutise(attr(t, "href"), base);
    if (!url) continue;
    const size = parseInt(attr(t, "sizes")?.split("x")[0] ?? "0", 10) || 0;
    const score = (rel.includes("apple-touch") ? 300 : 0) + (url.endsWith(".svg") ? 250 : 0) + size;
    icons.push({ url, score });
  }
  // <img> tags that look like a logo
  for (const t of html.match(/<img\b[^>]*>/gi)?.slice(0, 80) ?? []) {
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
  const colors = extractColors(html);
  if (theme && !isNeutral(theme) && !colors.includes(theme)) colors.unshift(theme);

  const fullText = decodeEntities(html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " "));
  const emails = [...new Set((fullText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((e) => e.toLowerCase()))]
    .filter((e) => !/\.(png|jpe?g|webp|gif|svg)$/.test(e) && !/example\.|sentry|wixpress/.test(e))
    .slice(0, 5);
  const phones = [...new Set((fullText.match(/(?:tel:)?\+?\d[\d\s().-]{7,18}\d/g) ?? []).map((p) => p.replace(/^tel:/, "").trim()))]
    .filter((p) => p.replace(/\D/g, "").length >= 8 && p.replace(/\D/g, "").length <= 15)
    .slice(0, 5);

  const socials: SocialLink[] = [];
  for (const t of html.match(/<a[^>]*>/gi)?.slice(0, 600) ?? []) {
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
  };
}

/** Fetch and analyse a website. Throws on network / policy errors. */
export async function fetchSiteContext(website: string): Promise<SiteContext> {
  const u = normaliseUrl(website);
  if (!u) throw new Error("Invalid website URL");
  const { url, body, contentType } = await safeFetchText(u);
  if (contentType && !/html|xml|text\/plain/i.test(contentType)) throw new Error(`Website returned ${contentType}`);
  return extractContext(body, url);
}
