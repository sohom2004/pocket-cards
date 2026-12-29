/**
 * Brand analyser: reads a company website's design and works out what a card
 * needs to feel like part of the same brand.
 *
 *  - colour roles (page background, body text, primary/button colour, secondary)
 *  - heading and body fonts (resolving CSS variables and next/font hashed names)
 *  - corner style of buttons/cards
 *  - the company logo, downloaded (SSRF-guarded) and stored as a local upload
 *
 * Results are cached per URL for 15 minutes so the wizard preview and the
 * following generate call don't fetch the site twice.
 *
 * Contents (line):
 *      37  Rules, variables, colours and fonts
 *     166  extractBrandTokens
 *     247  Logo: candidates, colouring, download
 *     369  analyzeBrand, cache
 */
import type { BrandProfile } from "../types";
import { saveImageBuffer, sniffImage } from "../server/uploads";
import { hexToHsl, isNeutral, parseColor } from "./color";
import {
  absolutise,
  attr,
  collectCss,
  extractContext,
  fetchSitePage,
  normaliseUrl,
  openTags,
  safeFetchBytes,
  splitBlocks,
  type Block,
  type BrandTokens,
  type SiteContext,
} from "./context";

/* ------------------------------- CSS parsing ------------------------------ */

interface Rule {
  selector: string;
  decls: Map<string, string>;
}

/** Innermost `selector { decls }` blocks; good enough for design-token extraction (handles @media nesting). */
function parseRules(css: string): Rule[] {
  const rules: Rule[] = [];
  let before = 0; // where the text after the previous brace starts
  let open = -1; // the last "{", as long as no other brace follows it
  let from = 0; // where its selector starts
  for (const { 0: brace, index } of css.matchAll(/[{}]/g)) {
    const [block, start] = [open, from];
    from = before;
    before = index + 1;
    open = brace === "{" ? index : -1;
    if (brace === "{" || block === -1) continue;
    const selector = css.slice(Math.max(start, block - 400), block).trim().toLowerCase();
    if (selector.startsWith("@font-face") || selector.startsWith("@")) continue;
    const decls = new Map<string, string>();
    for (const d of css.slice(block + 1, index).split(";")) {
      const i = d.indexOf(":");
      if (i < 1) continue;
      const prop = d.slice(0, i).trim();
      const val = d.slice(i + 1).replace(/!important/i, "").trim();
      if (prop && val) decls.set(prop.startsWith("--") ? prop : prop.toLowerCase(), val);
    }
    if (decls.size) rules.push({ selector, decls });
  }
  return rules;
}

function collectVars(rules: Rule[]): Map<string, string> {
  const vars = new Map<string, string>();
  // :root / html / body definitions win over component-scoped ones.
  const ranked = [...rules].sort((a, b) => rootScore(b.selector) - rootScore(a.selector));
  for (const r of ranked) for (const [k, v] of r.decls) if (k.startsWith("--") && !vars.has(k)) vars.set(k, v);
  return vars;
}

const rootScore = (sel: string) => (/(^|[\s,]):root\b|(^|[\s,])html\b|(^|[\s,])body\b/.test(sel) ? 2 : 0) - (/dark|\.theme-|prefers/.test(sel) ? 1 : 0);

/** Variables may contain each other; a few lines can stand for gigabytes. No colour or font list is longer than this. */
const MAX_VALUE = 1000;

function resolveVars(value: string, vars: Map<string, string>, depth = 0): string {
  if (depth > 5 || !value.includes("var(")) return value;
  let room = MAX_VALUE;
  const out = value.replace(/var\(\s*(--[\w-]+)\s*(?:,([^()]*(?:\([^()]*\)[^()]*)?))?\)/g, (_, name: string, fb?: string) => {
    const v = vars.get(name) ?? fb ?? "";
    return (room -= v.length) < 0 ? "" : v;
  });
  return room < 0 ? out : resolveVars(out, vars, depth + 1);
}

function colorOf(value: string | undefined, vars: Map<string, string>): string | null {
  if (!value) return null;
  const v = resolveVars(value, vars).trim();
  // "background" shorthand may contain gradients / urls; take the first colour token.
  const token = v.match(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?)\([^)]{0,200}\)|\b(?:white|black)\b/i)?.[0];
  if (!token) return null;
  // Translucent colours aren't a reliable page colour.
  const alpha = token.match(/^(?:rgba|hsla)\([^)]*[,/]\s*([\d.]+%?)\s*\)$/i)?.[1];
  if (alpha && parseFloat(alpha) / (alpha.endsWith("%") ? 100 : 1) < 0.6) return null;
  return parseColor(token);
}

const GENERIC = /^(sans-serif|serif|monospace|system-ui|ui-sans-serif|ui-serif|ui-monospace|-apple-system|blinkmacsystemfont|segoe ui|roboto|helvetica|helvetica neue|arial|inherit|initial|unset|cursive|fantasy)$/i;

/** First real family from a font-family value, cleaned of next/font hashes and "Fallback" stacks. */
function fontOf(value: string | undefined, vars: Map<string, string>): string | undefined {
  if (!value) return undefined;
  for (const part of resolveVars(value, vars).split(",")) {
    let f = part.trim().replace(/^['"]|['"]$/g, "").trim();
    if (!f || f.length > 200 || f.startsWith("var(")) continue;
    f = f.replace(/^_+/, "").replace(/_[0-9a-f]{4,}$/i, "").replace(/_/g, " ").replace(/\s+fallback$/i, "").trim();
    if (!f || GENERIC.test(f) || f.length > 40 || /icon|awesome|symbol/i.test(f)) continue;
    return f;
  }
  return undefined;
}

function firstVar(vars: Map<string, string>, re: RegExp, pick: (v: string) => string | null | undefined): string | undefined {
  for (const [k, v] of vars) {
    if (!re.test(k)) continue;
    const r = pick(v);
    if (r) return r;
  }
  return undefined;
}

function px(v: string): number | null {
  const m = v.trim().split(/\s+/)[0].match(/^([\d.]+)(px|rem|em|%)?$/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  if (m[2] === "%") return n >= 50 ? 999 : n;
  return m[2] === "rem" || m[2] === "em" ? n * 16 : n;
}

const WEB_DEFAULTS = new Set(["#ffff00", "#00ff00", "#ff0000", "#0000ff", "#ff00ff", "#00ffff"]);
/** A colour that can stand for the brand: visibly coloured, not near-black/white, not a pure CSS default. */
function brandish(c: string | null | undefined): c is string {
  if (!c || isNeutral(c) || WEB_DEFAULTS.has(c.toLowerCase())) return false;
  const { s, l } = hexToHsl(c);
  return s >= 0.25 && l >= 0.18 && l <= 0.85;
}

/** WCAG contrast ratio between two hex colours. */
function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

const hueDistance = (a: string, b: string) => {
  const x = hexToHsl(a).h;
  const y = hexToHsl(b).h;
  return Math.min(Math.abs(x - y), 360 - Math.abs(x - y));
};

/** Role-based design tokens from a site's HTML + CSS. */
export function extractBrandTokens(html: string, extraCss: string, site: SiteContext): BrandTokens {
  const rules = parseRules(collectCss(html, extraCss));
  const vars = collectVars(rules);
  const isRoot = (s: string) => /(^|[\s,])(:root|html|body)\b/.test(s) && !/dark|\.theme-/.test(s);
  const isButton = (s: string) => /(^|[\s,.#])(button|btn|cta|\[type=["']?submit)/.test(s) && !/(close|icon|link|ghost|secondary|outline)/.test(s);
  const isHeading = (s: string) => /(^|[\s,])h[12]\b|\.(heading|title|display|headline)/.test(s);

  // Background & text
  let background: string | undefined;
  let text: string | undefined;
  for (const r of rules) {
    if (!isRoot(r.selector)) continue;
    background ??= colorOf(r.decls.get("background-color") ?? r.decls.get("background"), vars) ?? undefined;
    text ??= colorOf(r.decls.get("color"), vars) ?? undefined;
  }
  background ??= firstVar(vars, /^--(colou?r-)?(bg|background|page-bg|background-primary|bg-primary|canvas|base-100)$/, (v) => colorOf(v, vars));
  text ??= firstVar(vars, /^--(colou?r-)?(text|foreground|fg|text-primary|body-text|base-content)$/, (v) => colorOf(v, vars));
  if (!background && site.scheme) background = site.scheme === "dark" ? "#0b0b0c" : "#ffffff";

  // Primary / secondary brand colour
  let primary = firstVar(vars, /^--(colou?r-)?(brand|primary|accent|cta)(-(colou?r|base|default|500|600|main))?$/, (v) => {
    const c = colorOf(v, vars);
    return brandish(c) ? c : null;
  });
  if (!primary) {
    const counts = new Map<string, number>();
    for (const r of rules) {
      if (!isButton(r.selector)) continue;
      const c = colorOf(r.decls.get("background-color") ?? r.decls.get("background"), vars);
      if (brandish(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    primary = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  if (!primary) {
    for (const r of rules) {
      if (!/(^|[\s,])a(\b|:)/.test(r.selector)) continue;
      const c = colorOf(r.decls.get("color"), vars);
      if (brandish(c)) {
        primary = c;
        break;
      }
    }
  }
  primary ??= brandish(site.themeColor) ? site.themeColor : site.colors.find(brandish);
  const secondary =
    firstVar(vars, /^--(colou?r-)?(secondary|accent-2|brand-secondary)(-(colou?r|base|500))?$/, (v) => {
      const c = colorOf(v, vars);
      return brandish(c) && c !== primary ? c : null;
    }) ?? site.colors.find((c) => brandish(c) && c !== primary && (!primary || hueDistance(c, primary) > 25));
  // Text that wouldn't be readable on the page background is a light/dark-mode mix-up; drop it.
  if (text && background && contrastRatio(text, background) < 3) text = undefined;

  // Fonts
  let headingFont: string | undefined;
  let bodyFont: string | undefined;
  for (const r of rules) {
    if (!headingFont && isHeading(r.selector)) headingFont = fontOf(r.decls.get("font-family"), vars);
    if (!bodyFont && isRoot(r.selector)) bodyFont = fontOf(r.decls.get("font-family"), vars);
  }
  headingFont ??= firstVar(vars, /^--font-(heading|display|title|headline|serif)/, (v) => fontOf(v, vars));
  bodyFont ??= firstVar(vars, /^--font-(sans|body|base|text|primary|default)/, (v) => fontOf(v, vars));
  bodyFont ??= site.fonts[0] ? fontOf(site.fonts[0], vars) : undefined;
  headingFont ??= site.fonts.map((f) => fontOf(f, vars)).find((f) => f && f !== bodyFont) ?? bodyFont;

  // Corner style of buttons / cards
  const radii: number[] = [];
  for (const r of rules) {
    if (!isButton(r.selector) && !/card|panel|tile/.test(r.selector)) continue;
    const v = r.decls.get("border-radius");
    if (!v) continue;
    const n = px(resolveVars(v, vars));
    if (n !== null) radii.push(n);
  }
  radii.sort((a, b) => a - b);
  const median = radii.length ? radii[Math.floor(radii.length / 2)] : null;
  const corners = median === null ? undefined : median <= 3 ? "sharp" : median <= 14 ? "soft" : "round";

  return { background, text, primary, secondary, headingFont, bodyFont, corners };
}

/* ---------------------------------- Logo ---------------------------------- */

interface LogoCandidate {
  source: "header" | "schema" | "icon";
  url?: string;
  svg?: string;
}

const whole = (b: Block) => `${b.open}${b.inner}</${b.tag}>`;

function headerRegion(html: string): string {
  for (const [tag, longest] of [["header", 120000], ["nav", 80000]] as const) {
    const block = splitBlocks(html, [tag]).blocks.find((b) => b.inner.length <= longest);
    if (block) return whole(block);
  }
  const body = html.search(/<body\b/i);
  return html.slice(Math.max(0, body), Math.max(0, body) + 40000);
}

const LOGOISH = /logo|brand|wordmark|logotype/i;

export function extractLogoCandidates(html: string, base: URL, site: SiteContext): LogoCandidate[] {
  const out: LogoCandidate[] = [];
  const push = (c: LogoCandidate) => {
    if (c.url && out.some((o) => o.url === c.url)) return;
    out.push(c);
  };
  const home = (href: string | undefined) => {
    if (!href) return false;
    try {
      const u = new URL(href, base);
      return u.host === base.host && (u.pathname === "/" || u.pathname === "");
    } catch {
      return false;
    }
  };

  // 1. Logo inside the page header: an <img>/<svg> that says "logo", or the home link's image.
  const header = headerRegion(html);
  for (const t of openTags(header, "img")) {
    const hay = `${attr(t, "src") ?? ""} ${attr(t, "alt") ?? ""} ${attr(t, "class") ?? ""} ${attr(t, "id") ?? ""}`;
    const src = absolutise(attr(t, "src") ?? attr(t, "data-src"), base);
    if (src && !src.startsWith("data:") && LOGOISH.test(hay)) push({ source: "header", url: src });
  }
  for (const { open, inner } of splitBlocks(header, ["a"]).blocks) {
    if (inner.length > 30000) continue;
    const href = attr(open, "href");
    const label = `${attr(open, "aria-label") ?? ""} ${attr(open, "class") ?? ""}`;
    if (!home(href) && !LOGOISH.test(label)) continue;
    const svg = splitBlocks(inner, ["svg"]).blocks[0];
    if (svg && whole(svg).length > 200) push({ source: "header", svg: whole(svg) });
    const img = openTags(inner, "img")[0];
    const src = img ? absolutise(attr(img, "src") ?? attr(img, "data-src"), base) : undefined;
    if (src && !src.startsWith("data:")) push({ source: "header", url: src });
    if (out.length >= 3) break;
  }
  for (const block of splitBlocks(header, ["svg"]).blocks) {
    const { open, inner } = block;
    const svg = whole(block);
    const title = inner.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "";
    if (LOGOISH.test(`${attr(open, "class") ?? ""} ${attr(open, "aria-label") ?? ""} ${attr(open, "id") ?? ""} ${title}`) && svg.length > 200) {
      push({ source: "header", svg });
    }
  }

  // 2. Structured data: Organization.logo
  for (const { open, inner } of splitBlocks(html, ["script"]).blocks) {
    if (!/type=["']application\/ld\+json["']/i.test(open)) continue;
    const logo = inner.match(/"logo"\s*:\s*(?:"([^"]{1,2000})"|\{[^}]{0,2000}?"url"\s*:\s*"([^"]{1,2000})")/);
    const url = absolutise(logo?.[1] ?? logo?.[2], base);
    if (url) push({ source: "schema", url });
  }

  // 3. Anything else on the page that calls itself a logo, then large site icons.
  for (const icon of site.icons) if (!/favicon\.ico($|\?)/i.test(icon)) push({ source: LOGOISH.test(icon) ? "header" : "icon", url: icon });
  return out.slice(0, 6);
}

/**
 * Logos lifted out of a page often get their colour from the site's CSS (currentColor,
 * var(--x), or a class). Outside the page that colour is lost, so bake in a solid one.
 */
function bakeSvgColors(svg: string, color = "#111111"): string {
  let out = svg.replace(/currentColor/gi, color).replace(/(fill|stroke)\s*=\s*"var\([^"]*\)"/gi, `$1="${color}"`).replace(/(fill|stroke)\s*:\s*var\([^;"]{0,300}\)/gi, `$1:${color}`);
  const open = openTags(out, "svg")[0] ?? "";
  const at = out.indexOf(open); // a file may start with an <?xml …?> line
  const shapes = openTags(out.slice(at + open.length), "(?:path|rect|circle|ellipse|polygon|polyline|text|g|use)");
  const shapeHasFill = shapes.some((t) => /\sfill\s*=\s*"(?!none)/i.test(t) || /fill\s*:/i.test(t));
  // Root says fill="none" (or nothing) and no shape sets its own fill → the colour came from page CSS.
  if (!shapeHasFill) {
    const fixed = /\sfill\s*=\s*"[^"]*"/i.test(open) ? open.replace(/\sfill\s*=\s*"[^"]*"/i, ` fill="${color}"`) : open.replace(/<svg\b/i, `<svg fill="${color}"`);
    out = out.slice(0, at) + fixed + out.slice(at + open.length);
  }
  return out;
}

/** Download candidates in order and store the first real image as a local upload. */
async function resolveLogo(candidates: LogoCandidate[], textColor?: string): Promise<{ url: string; source: LogoCandidate["source"] } | null> {
  for (const c of candidates) {
    try {
      let data: Buffer;
      if (c.svg) {
        let svg = c.svg.includes("xmlns=") ? c.svg : c.svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
        svg = bakeSvgColors(svg, textColor);
        data = Buffer.from(svg, "utf8");
      } else if (c.url) {
        const u = new URL(c.url);
        const { bytes } = await safeFetchBytes(u, "image/svg+xml,image/png,image/webp,image/jpeg;q=0.9,*/*;q=0.1", 4 * 1024 * 1024);
        data = Buffer.from(bytes);
      } else continue;
      if (data.length < 150) continue;
      const kind = sniffImage(data);
      if (!kind) continue;
      if (kind.ext === "svg" && !c.svg) data = Buffer.from(bakeSvgColors(data.toString("utf8"), textColor), "utf8");
      const saved = await saveImageBuffer("system", data, "site-logo");
      return { url: saved.url, source: c.source };
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

/* --------------------------------- Public --------------------------------- */

type CacheEntry = { at: number; value: { site: SiteContext; profile: BrandProfile } };
const g = globalThis as unknown as { __pcBrandCache?: Map<string, CacheEntry> };
const cache = (g.__pcBrandCache ??= new Map());
const TTL = 15 * 60 * 1000;

/**
 * Read a website and build its brand profile (logo downloaded and stored locally). Throws on fetch errors.
 * One read serves everyone, so the logo belongs to nobody: it must outlive the account that asked first.
 */
export async function analyzeBrand(website: string): Promise<{ site: SiteContext; profile: BrandProfile }> {
  const key = normaliseUrl(website)?.toString();
  if (!key) throw new Error("Invalid website URL");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  const { url, html, css } = await fetchSitePage(website);
  const site = extractContext(html, url, css);
  const tokens = extractBrandTokens(html, css, site);
  site.brand = tokens;
  // Lead the colour list with the role colours so every consumer sees the real brand colour first.
  site.colors = [...new Set([tokens.primary, tokens.secondary, ...site.colors].filter((c): c is string => !!c))].slice(0, 6);
  if (tokens.headingFont || tokens.bodyFont) {
    site.fonts = [...new Set([tokens.headingFont, tokens.bodyFont, ...site.fonts].filter((f): f is string => !!f))].slice(0, 4);
  }
  const darkSite = site.scheme === "dark" || (!!tokens.background && hexToHsl(tokens.background).l < 0.35);
  const logo = await resolveLogo(extractLogoCandidates(html, url, site), tokens.text ?? (darkSite ? "#f5f5f5" : "#111111"));

  const profile: BrandProfile = {
    website: url.toString(),
    name: site.siteName ?? site.title?.split(/\s[|–—-]\s/)[0]?.trim(),
    summary: site.description ?? (site.text ? site.text.slice(0, 220) : undefined),
    logoUrl: logo?.url,
    logoSource: logo?.source,
    colors: { background: tokens.background, text: tokens.text, primary: tokens.primary, secondary: tokens.secondary, palette: site.colors },
    fonts: { heading: tokens.headingFont, body: tokens.bodyFont, all: site.fonts },
    scheme: site.scheme ?? (tokens.background ? (hexToHsl(tokens.background).l < 0.35 ? "dark" : "light") : undefined),
    corners: tokens.corners,
  };
  site.scheme ??= profile.scheme;
  const value = { site, profile };
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  return value;
}
