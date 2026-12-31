/**
 * Brand analyser: reads a company website's design and works out what a card
 * needs to feel like part of the same brand.
 *
 *  - the page's main backdrop (backdrop.ts): flat colour, gradient, soft blend, pattern or image
 *  - colour roles (background, body text, primary/button colour, secondary), judged by what the
 *    page's elements really use rather than by what its stylesheets mention
 *  - heading and body fonts, corner style of buttons/cards
 *  - the company logo, downloaded (SSRF-guarded), stored as a local upload, with its tone
 *
 * Everything is read statically from HTML + CSS; no browser is involved.
 * Results are cached per URL for 15 minutes so the wizard preview and the
 * following generate call don't fetch the site twice.
 *
 * Contents (line):
 *     75  Colour evidence
 *    143  Fonts
 *    171  Reading a page
 *    318  Logo
 *    467  Public: analyzeBrand, cache
 */
import { setImmediate as pause } from "node:timers/promises";
import type { BrandProfile } from "../types";
import { sanitizeUploadedSvg, saveImageBuffer, SHARED, sniffImage } from "../server/uploads";
import { fillAppShell, isAppShell } from "./app-shell";
import { readApart } from "./app-worker";
import { Budget } from "./budget";
import { contrast, hexToHsl, isDark, isNeutral } from "./color";
import { isPage, isShown, readBackdrop, settleBackdrop, parseGradient, type Scene } from "./backdrop";
import { Styles, type Sheet } from "./css";
import { liftSvg, lostInCleaning, ownStyle } from "./logo-svg";
import { hexOf, labDistance, lightness, over, parseCssColor, splitTop, toOklab, urlIn, type Rgba } from "./css-color";
import { closest, label, labelled, parseHtml, textIn, walk, type El } from "./dom";
import { applyInitialTheme } from "./initial-theme";
import { readMotion, settleMotion } from "./motion";
import { asPhoto, asRaster, isPhoto } from "./pictures";
import { UnusablePicture, type PictureUse } from "./raster";
import { logoLook, readPixels, svgLook, type LogoLook } from "./pixels";
import {
  contactLinks,
  contactsIn,
  absolutise,
  attr,
  cleanFont,
  extractContext,
  failureReason,
  fetchSitePage,
  fetchWithRetry,
  isCodeFont,
  isStockColor,
  isTransient,
  linkedFonts,
  normaliseUrl,
  openTags,
  safeFetchBytes,
  safeFetchText,
  splitBlocks,
  type BrandTokens,
  type SiteContext,
} from "./context";

const WEB_DEFAULTS = new Set(["#ffff00", "#00ff00", "#ff0000", "#0000ff", "#ff00ff", "#00ffff", "#0000ee"]);
/** A colour that can stand for the brand: visibly coloured, not near-black/white, not a browser or framework default. */
function brandish(c: string | null | undefined): c is string {
  if (!c || isNeutral(c) || WEB_DEFAULTS.has(c.toLowerCase()) || isStockColor(c)) return false;
  const { s, l } = hexToHsl(c);
  return s >= 0.25 && l >= 0.18 && l <= 0.85;
}

const hueDistance = (a: string, b: string) => {
  const d = Math.abs(hexToHsl(a).h - hexToHsl(b).h);
  return Math.min(d, 360 - d);
};

/* ----------------------------- Colour evidence ---------------------------- */

/** How strongly the page points at each colour. Near-identical colours count together. */
export class Evidence {
  private readonly list: Array<{ hex: string; lab: ReturnType<typeof toOklab>; score: number; strong: number; link: number }> = [];
  /** `strong`: from a place that carries the brand (buttons, logo, site bar, headlines, brand variables); `link`: text links. */
  add(c: Rgba | string | null | undefined, weight: number, from?: "strong" | "link"): void {
    const rgb = typeof c === "string" ? parseCssColor(c) : c;
    if (!rgb || rgb.a < 0.6) return;
    const hex = hexOf(rgb);
    if (!brandish(hex)) return;
    const lab = toOklab(rgb);
    const near = this.list.find((e) => labDistance(e.lab, lab) < 0.045);
    const entry = near ?? { hex, lab, score: 0, strong: 0, link: 0 };
    if (!near && this.list.length < 300) this.list.push(entry);
    entry.score += weight;
    if (from) entry[from] += weight;
  }
  /** Most telling first: places that carry the brand count fully, everything else a quarter. */
  ranked(): Array<{ hex: string; score: number; strong: number; link: number }> {
    const rank = (e: { score: number; strong: number }) => e.strong + (e.score - e.strong) / 4;
    return [...this.list].sort((a, b) => rank(b) - rank(a));
  }
}

const BUTTON = /(^|[-_ ])(btn|button|cta)([-_ ]|$)|button|btn/i;
const NOT_CTA = /close|icon|toggle|hamburger|dismiss|cookie|consent|social|share|whatsapp|scroll|carousel|slick|swiper|arrow|dot|tab\b/i;

const isButton = (el: El) =>
  el.tag === "button" || (el.tag === "input" && /^(submit|button)$/i.test(el.attrs.type ?? "")) || el.attrs.role === "button" || (el.tag === "a" && BUTTON.test(label(el)));

/** First real colour of an element's background (gradient buttons: their most vivid stop). */
function fillOf(styles: Styles, el: El): Rgba | null {
  const short = styles.get(el, "background");
  const image = styles.get(el, "background-image") ?? short;
  if (image && /gradient\(/.test(image)) {
    for (const part of splitTop(image, ",").flatMap((p) => splitTop(p, " "))) {
      const stops = parseGradient(part)?.stops.filter((s) => s.a > 0.6) ?? [];
      if (stops.length) return stops.find((s) => brandish(hexOf(s))) ?? stops[0];
    }
  }
  const c = parseCssColor(styles.get(el, "background-color"));
  if (c) return c;
  for (const bit of short ? splitTop(short, " ") : []) {
    const b = parseCssColor(bit);
    if (b) return b;
  }
  return null;
}

/** A short link painted as a button, whatever its class is called. */
function isPill(styles: Styles, el: El): boolean {
  if (el.tag !== "a" || (fillOf(styles, el)?.a ?? 0) < 0.6) return false;
  const n = textIn(el);
  return n > 1 && n < 32;
}

/** "222 47% 11%" (shadcn-style variables) as well as any normal colour. */
const varColor = (v: string) => parseCssColor(v) ?? (/^[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%$/.test(v.trim()) ? parseCssColor(`hsl(${v.trim()})`) : null);

function radiusOf(v: string | undefined): number | null {
  const m = v?.trim().split(/[\s/]+/)[0].match(/^([\d.]+(?:e[+-]?\d+)?)(px|rem|em|%)?$/i);
  if (!m) return v && /infinity/i.test(v) ? 999 : null;
  const n = parseFloat(m[1]);
  if (m[2] === "%") return n >= 50 ? 999 : n;
  return m[2] === "rem" || m[2] === "em" ? n * 16 : n;
}

/* ----------------------------------- Fonts --------------------------------- */

const FONT_SIZE = /^(?:[\d.]+(?:px|r?em|%|vw|pt)|(?:clamp|calc|min|max)\(.*\)|(?:x{0,2}-)?(?:small|large)|medium)(\/.*)?$/i;
/** The families in a `font` shorthand: [style weight] size[/line-height] family, family */
function familyIn(short: string | undefined): string | undefined {
  if (!short || short.length > 1000) return undefined;
  const bits = splitTop(short.replace(/\s*\/\s*/g, "/"), " ");
  const size = bits.findIndex((b) => FONT_SIZE.test(b));
  return size === -1 ? undefined : bits.slice(size + 1).join(" ") || undefined;
}

/** The family an element is really set in: inherited, preferring one the page ships over local stacks. */
function fontOf(styles: Styles, el: El, linked: Set<string>): string | undefined {
  for (let p: El | null = el; p; p = p.parent) {
    let v = styles.get(p, "font-family");
    if (!v) {
      v = familyIn(styles.get(p, "font"));
    }
    if (!v || /^(inherit|unset|initial|revert(-layer)?)$/i.test(v)) continue;
    const parts = splitTop(v, ",").map((f) => f.replace(/^['"]|['"]$/g, "").trim());
    const shipped = parts.find((f) => (styles.faces.has(f.toLowerCase()) || linked.has(f.toLowerCase())) && !/fallback/i.test(f) && cleanFont(f));
    if (shipped) return cleanFont(shipped);
    // A stack that opens with a system font is a system-font site.
    return parts.length ? cleanFont(parts[0]) : undefined;
  }
  return undefined;
}

/* ------------------------------- Reading a page ---------------------------- */

export interface PageRead {
  root: El;
  styles: Styles;
  scene: Scene;
  evidence: Evidence;
  /** Main button colour when it is a neutral (black / cream buttons of a monochrome brand). */
  neutralCta?: string;
  tokens: BrandTokens;
}

const isOverlay = labelled(/cookie|consent|modal/i);
const isBarName = labelled(/(^|[-_ ])(header|navbar|topbar)([-_ ]|$)/i);
const isPopup = labelled(/modal|popup|cookie/i);
const isSiteHead = labelled(/header|navbar|topbar|site-?head/i);

/** Role-based design tokens from a site's HTML + CSS (`styles`: the sheets, when they were taken in before). Colours are settled later by pickColors(), once the logo is known. */
export function readPage(html: string, sheets: Sheet[], site: SiteContext, budget = new Budget(), styles = new Styles(sheets, budget)): PageRead {
  const root = parseHtml(html);
  applyInitialTheme(root, html);
  const page = new URL(site.url);
  const scene = readBackdrop(root, styles, page);
  const base = scene.base;
  const evidence = new Evidence();
  const linked = new Set([...linkedFonts(html), ...sheets.flatMap((s) => linkedFonts(s.css.slice(0, 20_000)))].map((f) => f.toLowerCase()));

  let neutralCta: string | undefined;
  let cta = false;
  const radii: number[] = [];
  let paragraph: El | undefined;
  let seen = 0;
  let after = 0;
  let pastHeadline = !scene.headline;
  walk(root, (el) => {
    if (seen > 1800) return false;
    if (el.tag === "head" || el.tag === "template" || el.tag === "dialog" || el.tag === "footer" || "hidden" in el.attrs) return false;
    if (!isPage(el) && (styles.get(el, "display") === "none" || isOverlay(el))) return false;
    seen++;
    if (el === scene.headline) pastHeadline = true;
    // The first screen matters most; the long tail of a page (demos, customer stories) counts a little.
    if (pastHeadline) after++;
    const near = after < 120 ? 1 : 0.2;
    if ((isButton(el) || isPill(styles, el)) && !NOT_CTA.test(label(el))) {
      const fill = fillOf(styles, el);
      if (fill && fill.a > 0.6) {
        // The first filled button is the page's main call to action.
        evidence.add(fill, (cta ? 4 : 10) * near, "strong");
        cta = true;
        const hex = hexOf(over(fill, base));
        if (!neutralCta && !brandish(hex) && !isStockColor(hex) && contrast(hex, hexOf(base)) > 4) neutralCta = hex;
      }
      const r = radiusOf(styles.get(el, "border-radius"));
      if (r !== null && (fill || styles.get(el, "border"))) radii.push(r);
    } else {
      if (/(^|[-_ ])(card|panel|tile)([-_ ]|$)/i.test(label(el))) {
        const r = radiusOf(styles.get(el, "border-radius"));
        if (r !== null) radii.push(r);
      }
      const fill = fillOf(styles, el);
      const isBar = (e: El | null) => !!e && (e.tag === "header" || e.tag === "nav" || isBarName(e));
      const bar = !pastHeadline && (isBar(el) || isBar(el.parent)); // the bar itself, not the menus inside it
      if (fill) evidence.add(fill, bar ? 4 : 1.2 * near, bar ? "strong" : undefined);
      if (bar) for (const side of ["border-bottom", "border-top"]) {
        const [width, , ...ink] = splitTop(styles.get(el, side) ?? "", " ");
        if (parseFloat(width) >= 3) evidence.add(ink.join(" "), 3, "strong");
      }
    }
    const ink = styles.get(el, "color");
    // Text blended with what is behind it does not show in its own colour.
    if (ink && !closest(el, (e) => /^(?!normal|initial)\w/.test(styles.get(e, "mix-blend-mode") ?? ""))) {
      const heading = closest(el, (e) => /^h[12]$/.test(e.tag));
      // Two copies of a headline on top of each other are an effect; neither shows its own colour.
      const title = heading?.parent?.children.some((c) => c !== heading && c.tag === "h1" && heading.tag === "h1") ? null : heading;
      evidence.add(parseCssColor(ink), (title && title === scene.headline ? 3 : title ? 1.4 : 0.8) * near, title ? "strong" : el.tag === "a" ? "link" : undefined);
    }
    if (!paragraph && pastHeadline && el.tag === "p" && el.textLength > 15) paragraph = el;
  });

  // Variables a site calls its brand colour, as seen from the hero.
  const scope = styles.vars(scene.headline ?? root.children.find((c) => c.tag === "html") ?? root);
  const named = new Set<string>();
  let looked = 0;
  for (const k in scope) {
    if (named.size > 12 || looked++ > 20_000) break;
    const m = k.match(/^--(?:[a-z]+-)?(?:colou?rs?-)?(brand|primary|accent|cta)(?:-(?:colou?r|base|default|500|600|main|bg))?$/i);
    const c = m ? varColor(scope[k]) : null;
    if (!c || named.has(hexOf(c))) continue;
    evidence.add(c, /brand|primary/i.test(m![1]) ? 4 : 2, "strong");
    named.add(hexOf(c));
  }
  if (site.themeColor) evidence.add(site.themeColor, 2, "strong");
  site.colors.forEach((c, i) => evidence.add(c, Math.max(0.2, 1 - i * 0.2)));

  const textFrom = paragraph ?? scene.headline ?? root;
  const readable = (el: El) => {
    const c = parseCssColor(styles.inherited(el, "color"));
    const hex = c ? hexOf(over(c, base)) : undefined;
    return hex ? { hex, ratio: contrast(hex, hexOf(base)) } : null;
  };
  const bodyEl = root.children.find((c) => c.tag === "html")?.children.find((c) => c.tag === "body") ?? root;
  // The page's own text colour, else its running text or headline. Text that
  // would not be readable on this background sits on something else, so it says nothing.
  const inks = [bodyEl, textFrom, scene.headline].flatMap((el) => (el ? [readable(el)] : [])).filter((t) => t !== null && t.ratio >= 3) as Array<{ hex: string; ratio: number }>;
  const text = (inks.find((t) => t.ratio >= 7) ?? inks.sort((a, b) => b.ratio - a.ratio)[0])?.hex
    // No colour written anywhere: the browser's own black.
    ?? (!styles.inherited(textFrom, "color") && lightness(base) > 0.6 ? "#000000" : undefined);

  let heading: El | null = scene.headline;
  if (!heading) walk(root, (el) => { if (!heading && /^h[1-3]$/.test(el.tag) && isShown(styles, el)) heading = el; return !heading; });
  const bodyFont = fontOf(styles, paragraph ?? bodyEl, linked) ?? fontOf(styles, bodyEl, linked);
  // A headline may set its words in an inner span.
  const inner = heading?.children.find((c) => c.textLength > 8 && (styles.get(c, "font-family") || styles.get(c, "font")));
  const headingFont = (heading ? fontOf(styles, inner ?? heading, linked) : undefined) ?? bodyFont;
  const known = site.fonts.find((f) => !isCodeFont(f) && linked.has(f.toLowerCase()));

  radii.sort((a, b) => a - b);
  const median = radii.length ? radii[Math.floor(radii.length / 2)] : null;
  const corners = median === null ? undefined : median <= 3 ? "sharp" : median <= 14 ? "soft" : "round";

  return {
    root, styles, scene, evidence, neutralCta,
    tokens: { background: hexOf(base), text, headingFont: headingFont ?? known, bodyFont: bodyFont ?? known, corners },
  };
}

const bodyInk = ({ root, styles }: PageRead) => {
  const body = root.children.find((c) => c.tag === "html")?.children.find((c) => c.tag === "body");
  const c = body && parseCssColor(styles.inherited(body, "color"));
  return c ? hexOf(c) : undefined;
};

/** Primary and secondary colour from what the page uses, with the logo's colours as a strong hint. */
export function pickColors(read: Pick<PageRead, "evidence" | "neutralCta">, logoColors: string[] = [], background = "#ffffff"): { primary?: string; secondary?: string } {
  logoColors.slice(0, 3).forEach((c, i) => read.evidence.add(c, i === 0 ? 6 : 3, "strong"));
  const ranked = read.evidence.ranked();
  // Colours seen only in passing (code samples, customer stories) don't make a brand colour.
  const primary = ranked.find((e) => e.strong >= 1 || (!read.neutralCta && e.link >= 1.5))?.hex;
  if (!primary) return { primary: read.neutralCta };
  const others = ranked.filter((e) => e.hex !== primary && hueDistance(e.hex, primary) > 25 && hexToHsl(e.hex).s >= 0.35);
  // A page painted in the brand colour itself needs an accent that shows on it.
  const secondary = contrast(primary, background) < 1.3
    ? others.find((e) => contrast(e.hex, background) >= 3)
    : others.find((e) => e.strong >= 2.5);
  return { primary, secondary: secondary?.hex };
}

/* ---------------------------------- Logo ---------------------------------- */

interface LogoCandidate {
  source: "header" | "schema" | "icon";
  url?: string;
  svg?: string;
  /** Parts of the inline drawing that could not be found on the page. */
  lost?: string[];
  /** Colour the page gives this logo through CSS (currentColor). */
  ink?: string;
}

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const LOGOISH = /logo|brand|wordmark|logotype/i;

export function extractLogoCandidates(html: string, read: Pick<PageRead, "root" | "styles" | "scene" | "tokens">, site: SiteContext): LogoCandidate[] {
  const { root, styles, scene } = read;
  const base = new URL(site.url);
  const fallbackInk = read.tokens.text ?? (lightness(scene.base) < 0.5 ? "#f5f5f5" : "#111111");
  const strong: Array<LogoCandidate & { el?: El }> = [];
  const weak: typeof strong = [];
  const imgs = new Set<string>();
  const home = (el: El | null) => {
    if (!el?.attrs.href) return false;
    try {
      const u = new URL(el.attrs.href, base);
      // "/", or the start page of a language: /in, /en-us
      return u.host.replace(/^www\./, "") === base.host.replace(/^www\./, "") && !u.search && (/^\/([a-z]{2}([-_][a-z]{2})?\/?|(index|home|default)(\.\w{3,5})?)?$/i.test(u.pathname) || u.pathname === base.pathname) && /^(#(top|home|hero|start|page|header|root)?)?$/i.test(u.hash);
    } catch {
      return false;
    }
  };

  // 1. The site bar at the top: the picture inside the link home, or one that calls itself the logo.
  let past = false;
  let count = 0;
  walk(root, (el) => {
    if (el === scene.headline) past = true;
    if (el.tag === "img") { const u = absolutise(el.attrs.src, base); if (u) imgs.add(u); }
    if (past || count++ > 1500) return;
    if (el.tag === "a" && !el.children.some((c) => c.svg || c.tag === "img") && home(el) && isShown(styles, el)) {
      // Logo drawn as the background of the link home.
      for (const p of ["", "before"]) {
        const bg = urlIn(styles.get(el, "background-image", p) ?? styles.get(el, "background", p) ?? "");
        const url = bg && !bg.startsWith("data:") ? absolutise(bg, base) : undefined;
        if (url) weak.push({ source: "header", url });
      }
    }
    if (el.tag !== "img" && !el.svg) return;
    if (!isShown(styles, el) || closest(el, isPopup)) return;
    const link = closest(el, (e) => e.tag === "a");
    const bar = closest(el, (e) => e.tag === "header" || e.tag === "nav" || e.attrs.role === "banner" || isSiteHead(e));
    const named = LOGOISH.test(`${label(el)} ${el.attrs.src ?? ""} ${el.attrs.alt ?? ""} ${el.attrs["aria-label"] ?? ""} ${link ? `${label(link)} ${link.attrs["aria-label"] ?? ""}` : ""} ${el.parent ? label(el.parent) : ""}`);
    const isHome = home(link);
    // A menu entry with a picture and words leads to a partner or a product, whose logo it shows.
    if (!isHome && (!(named && bar) || (link && textIn(link) > 2))) return;
    const into = isHome && named ? strong : weak;
    if (el.svg) {
      if (el.svg.length < 200 && !/<use\b/i.test(el.svg)) return;
      const c = parseCssColor(styles.inherited(el, "color"));
      const ink = c ? hexOf(over(c, scene.base)) : undefined;
      into.push({ source: "header", el, ink });
      return;
    }
    const raw = el.attrs.src && !el.attrs.src.startsWith("data:") ? el.attrs.src : (el.attrs["data-src"] ?? el.attrs["data-lazy-src"]);
    const url = absolutise(raw, base);
    if (url) into.push({ source: "header", url });
  });
  // Only the few that will be looked at are worth taking out of the page.
  const out: LogoCandidate[] = [...strong, ...weak].slice(0, 4).map(({ el, ...c }) => (el?.svg ? { ...c, ...liftSvg(el.svg, { styles, el, root, ink: c.ink ?? fallbackInk, base: scene.base }) } : c));

  // 2. Structured data: Organization.logo
  for (const b of splitBlocks(html, ["script"]).blocks) {
    if (!/application\/ld\+json/i.test(b.open)) continue;
    const logo = b.inner.slice(0, 200_000).match(/"logo"\s*:\s*(?:"([^"]{1,1000})"|\{[^{}]{0,2000}?"(?:url|contentUrl)"\s*:\s*"([^"]{1,1000})")/);
    const url = absolutise((logo?.[1] ?? logo?.[2])?.replace(/\\\//g, "/"), base);
    if (url && !out.some((o) => o.url === url)) out.push({ source: "schema", url });
  }

  // 3. The site's own icons (never pictures from the page body, unless the page calls one its icon: those are products or customers).
  const stated = new Set(openTags(html, "link").filter((t) => /icon/i.test(attr(t, "rel") ?? "")).map((t) => absolutise(attr(t, "href"), base)));
  for (const icon of site.icons) if (!/favicon\.ico($|\?)/i.test(icon) && (!imgs.has(icon) || stated.has(icon)) && !out.some((o) => o.url === icon)) out.push({ source: "icon", url: icon });
  return out.slice(0, 6);
}

const WORTH = { header: 30, schema: 18, icon: 10 };

interface Logo { data: Buffer; source: LogoCandidate["source"]; look: LogoLook }

/** The sanitiser reads 200 KB of a drawing, so a much larger file could only come out damaged. */
const MAX_LOGO_SVG = 1_000_000;
const liftFile = (text: string, budget: Budget) =>
  text.length > MAX_LOGO_SVG
    ? { svg: "", lost: ["file too large"] }
    : budget.run(() => liftSvg(text, { styles: new Styles([{ css: ownStyle(text) }], budget), ink: "#000000", base: WHITE }));

/** Downloads the candidates together and keeps the best one that is a real image. */
async function resolveLogo(candidates: LogoCandidate[], budget: Budget, onFail: (error: unknown) => void): Promise<Logo | null> {
  const retries = { left: 4 };
  const lost: Array<{ score: number; error: unknown }> = [];
  // One after the other: a user may only have a few drawings waiting.
  let last: Promise<unknown> = Promise.resolve();
  const see = (data: Buffer) => {
    const mine = last.then(() => readPixels(data, 96));
    last = mine;
    return mine;
  };
  const tried = await Promise.all(
    candidates.map(async (c, i): Promise<(Logo & { score: number }) | null> => {
      try {
        let data: Buffer;
        if (c.svg) data = Buffer.from(c.svg, "utf8");
        else if (c.url) data = Buffer.from((await fetchWithRetry(
          (signal, timeoutMs, _attempt, onData) => safeFetchBytes(new URL(c.url!), "image/svg+xml,image/png,image/webp,image/jpeg;q=0.9,*/*;q=0.1", 4 * 1024 * 1024, { timeoutMs, signal, onData }),
          { budgetMs: 3000, slowMs: 1500, retries },
        ).catch((e) => { if (isTransient(e)) lost.push({ score: WORTH[c.source] - i, error: e }); throw e; })).bytes);
        else return null;
        if (data.length < 150) return null;
        const kind = sniffImage(data);
        if (!kind) return null;
        if (kind.ext === "svg") {
          const text = data.toString("utf8");
          // A file knows nothing of the page: its currentColor is the browser's black.
          const whole = c.svg ? { svg: text, lost: c.lost ?? [] } : liftFile(text, budget);
          const clean = budget.run(() => sanitizeUploadedSvg(whole.svg));
          if (whole.lost.length || lostInCleaning(whole.svg, clean)) {
            // Better another picture, or none, than a logo with a piece missing.
            console.warn(`Logo (${c.source}) left out, it would lose a part: ${whole.lost.join(", ").slice(0, 120) || "not accepted by the SVG sanitiser"}`);
            return null;
          }
          data = Buffer.from(clean, "utf8");
        }
        const pixels = await see(data);
        const look = pixels ? logoLook(pixels) : kind.ext === "svg" ? svgLook(data.toString("utf8")) : { colors: [] };
        if (pixels && look.tone === undefined && !look.colors.length) return null; // draws nothing
        // A transparent mark from the page beats one in its own box, wherever that came from.
        const score = WORTH[c.source] - (look.opaque ? 15 : 0) - i;
        return { data, source: c.source, look, score };
      } catch {
        return null;
      }
    }),
  );
  const best = tried.filter((t) => t !== null).sort((a, b) => b.score - a.score)[0] ?? null;
  // A lost candidate only matters when it could have won.
  for (const l of lost) if (!best || l.score > best.score) onFail(l.error);
  return best;
}

/* --------------------------------- Public --------------------------------- */

interface Brand {
  site: SiteContext;
  profile: BrandProfile;
  /** What was lost to a passing problem ("backdrop: ETIMEDOUT"). Empty for a complete read. */
  partial: string[];
}
interface CacheEntry {
  at: number;
  value: Promise<Brand>;
  ttl?: number;
  /** Latest complete read, which stands in while the site only answers in part. */
  whole?: Brand;
}
const g = globalThis as unknown as { __pcBrandCache?: Map<string, CacheEntry> };
const cache = (g.__pcBrandCache ??= new Map());
const TTL = 15 * 60 * 1000;
/** A partial read serves the requests of one generation, then the site is tried again. */
const PARTIAL_TTL = 30 * 1000;

/** Read a website and build its brand profile (logo downloaded and stored locally). Throws on fetch errors. */
// The read is shared by everyone, so its files belong to nobody's account: they must not disappear
// together with the account of whoever asked first.
export async function analyzeBrand(website: string): Promise<Brand> {
  const key = normaliseUrl(website)?.toString();
  if (!key) throw new Error("Invalid website URL");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.ttl ?? TTL)) return hit.value;
  // The promise is cached, so the wizard's quick and normal requests share one read of the site.
  const entry: CacheEntry = { at: Date.now(), whole: hit?.whole, value: analyse(website).then((read) => {
    if (!read.partial.length) {
      entry.whole = read;
      return read;
    }
    console.warn(`Brand read of ${new URL(key).host} was partial: ${read.partial.join("; ")}`);
    entry.at = Date.now();
    entry.ttl = PARTIAL_TTL;
    return entry.whole ?? read;
  }) };
  const { value } = entry;
  cache.set(key, entry);
  value.catch(() => { if (cache.get(key)?.value === value) cache.delete(key); });
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  return value;
}

/** A slow page and its stylesheets take from the backdrop's time, so that the whole read still ends. */
const READ_MS = 17_000;

/** An app's whole code comes in one file, far larger than a stylesheet. */
const MAX_APP_SCRIPT = 2500 * 1024;

/** The page colour a site states for the browser's own frame, when it is a neutral one (a coloured one is the brand's). */
function statedPage(html: string): string | undefined {
  const tag = openTags(html, "meta").find((t) => /^theme-color$/i.test(attr(t, "name") ?? "") && !/dark/i.test(attr(t, "media") ?? ""));
  const c = parseCssColor(tag && attr(tag, "content"));
  return c && !brandish(hexOf(c)) && Math.abs(lightness(c) - 0.5) > 0.3 ? hexOf(c) : undefined;
}

/** Stores the photo of the first screen: the one behind the headline, else a still of its film or the picture beside it. */
async function sitePhoto(behind: Buffer | undefined, others: string[], load: (url: string) => Promise<Buffer | null>, store: (data: Buffer) => Promise<string>): Promise<string | undefined> {
  let data = behind;
  for (const u of data ? [] : others.slice(0, 1)) {
    const found = await load(u);
    const pixels = found && (await readPixels(found, 64));
    if (pixels && isPhoto(pixels)) data = found;
  }
  const file = data && (await asPhoto(data));
  return file ? store(file) : undefined;
}

/** A script of a page that is drawn in the browser. All of them together end at `until`. */
async function appScript(url: string, until: number): Promise<string | null> {
  try {
    const file = await fetchWithRetry(
      (signal, timeoutMs, _attempt, onData) => safeFetchText(new URL(url), "text/javascript,application/javascript,*/*;q=0.1", MAX_APP_SCRIPT, { timeoutMs, signal, onData }),
      { budgetMs: Math.max(0, Math.min(3500, until - Date.now())), slowMs: 1200, idleMs: 1500 },
    );
    return file.body;
  } catch (e) {
    if (isTransient(e)) throw e;
    return null;
  }
}

async function analyse(website: string): Promise<Brand> {
  const until = Date.now() + READ_MS;
  const { url, html: sent, css, sheets, missing, failed } = await fetchSitePage(website);
  const unfilled: string[] = [];
  const filledBy = Date.now() + 6000;
  const shell = isAppShell(sent);
  const budget = new Budget();
  const html = shell ? await fillAppShell(sent, url, (u) => appScript(u, filledBy), undefined, readApart(budget)).catch((e) => { unfilled.push(`app: ${failureReason(e)}`); return sent; }) : sent;
  // Between two parts the server gets to answer others.
  await pause();
  const site = budget.run(() => extractContext(html, url, css));
  // Words read out of a script may be sample text. Contacts count when the page sends them as text, or makes a link of them.
  if (shell) Object.assign(site, budget.run(() => contactsIn(sent + contactLinks(html))));
  await pause();
  const styles = budget.run(() => new Styles(sheets, budget));
  await pause();
  const read = budget.run(() => readPage(html, sheets, site, budget, styles));
  await pause();
  const candidates = budget.run(() => extractLogoCandidates(html, read, site));
  const { tokens, scene } = read;
  const partial = [...failed, ...unfilled];
  const lost = (what: string) => (e: unknown) => { partial.push(`${what}: ${failureReason(e)}`); };
  const store = async (data: Buffer, name: string, use: PictureUse) => (await saveImageBuffer(SHARED, data, name, use)).url;

  const picture = async (u: string, budgetMs: number) => {
    const file = await fetchWithRetry(
      (signal, timeoutMs, _attempt, onData) => safeFetchBytes(new URL(u), "image/webp,image/png,image/jpeg;q=0.9,image/svg+xml;q=0.8,image/avif;q=0.7", 4 * 1024 * 1024, { timeoutMs, signal, onData }),
      { budgetMs, slowMs: 2000, idleMs: 2500 },
    ).catch((e) => { if (isTransient(e)) throw e; return null; });
    return file && asRaster(Buffer.from(file.bytes));
  };
  let photo: Buffer | undefined;

  const [logo, backdrop, movement] = await Promise.all([
    resolveLogo(candidates, budget, lost("logo"))
      .then(async (l) => (l ? { ...l, url: await store(l.data, "site-logo", "logo") } : null))
      .catch((e) => {
        // A damaged file stays damaged: asking again soon would not help.
        if (e instanceof UnusablePicture) console.warn(`Logo of ${url.host} left out: ${e.message}`);
        else lost("logo")(e);
        return null;
      }),
    settleBackdrop(
      scene,
      // The picture makes the card, so a slow download may take its time as long as it moves.
      (u) => picture(u, Math.min(9000, Math.max(5000, until - Date.now()))),
      (data) => store(data, "site-backdrop", "photo"),
      lost("backdrop"),
      (data) => { photo ??= data; },
    ),
    readMotion(html, url, sheets, read, lost("movement")),
  ]);
  const sitePhotoUrl = await sitePhoto(photo, scene.photos, (u) => picture(u, Math.min(4000, until - Date.now())), (data) => store(data, "site-photo", "photo")).catch((e) => { if (!(e instanceof UnusablePicture)) lost("photo")(e); return undefined; });

  // Nobody saw this page: what its empty box stands on is no look to vouch for.
  if (shell && isAppShell(html)) backdrop.confidence = Math.min(backdrop.confidence, 0.45);
  // Read with holes in its styling, the page may look quite different from this.
  // (a gradient or picture that was found is real all the same, so it stays above the designer's cut-off).
  // A page that was too much work to read to the end is as good as one without its styling.
  if (budget.spent) partial.push("page: too much work, not read to the end");
  const holes = budget.spent ? Infinity : missing;
  if (holes) backdrop.confidence = Math.min(backdrop.confidence, holes <= sheets.length / 4 ? 0.7 : backdrop.kind === "solid" ? 0.4 : 0.55);
  // Most of the styling is missing and nothing left says what the page looks like: the browser's
  // black on white is not the brand, so leave the look out instead of reporting it.
  const unseen = holes > sheets.length / 4 && !scene.declared && backdrop.kind === "solid";
  const stated = unseen ? statedPage(html) : undefined;
  if (unseen) tokens.text = undefined;
  else if (backdrop.base !== tokens.background) {
    const hex = [tokens.text, bodyInk(read)].find((t) => t && contrast(t, backdrop.base) >= 4);
    tokens.text = hex;
  }
  // No text would be readable on it: the text visitors read sits on something else.
  if (!tokens.text) backdrop.confidence = Math.min(backdrop.confidence, 0.45);
  Object.assign(tokens, pickColors(read, logo?.look.colors, backdrop.base), { ...(unseen ? { background: stated, corners: undefined } : { background: backdrop.base, backdrop }), logoTone: logo?.look.tone, logoOpaque: logo?.look.opaque });
  const motion = settleMotion(movement, backdrop, tokens.primary, url.hostname);
  if (motion) backdrop.motion = motion;
  site.brand = tokens;
  // Lead the colour list with the role colours so every consumer sees the real brand colour first.
  // A black-and-white brand has no brand colour: the page's ink stands in, and stray colours stay out.
  const mono = !brandish(tokens.primary);
  tokens.primary ??= tokens.text;
  // Last resort: a black or white logo at least says that the brand is not a colour.
  const tone = unseen && !stated && !logo?.look.opaque ? logo?.look.tone : undefined;
  if (tone === "dark" || tone === "light") tokens.primary ??= tone === "dark" ? "#111111" : "#f5f5f5";
  const strong = read.evidence.ranked().filter((e) => e.strong >= 1 || (!mono && e.score >= 1.5)).map((e) => e.hex);
  site.colors = [...new Set([tokens.primary, tokens.secondary, ...strong, ...(mono ? [] : site.colors)].filter((c): c is string => !!c))].slice(0, 6);
  site.fonts = [...new Set([tokens.headingFont, tokens.bodyFont, ...site.fonts].filter((f): f is string => !!f))].slice(0, 4);
  const base = unseen ? (stated ?? (tone === "light" ? "#000000" : undefined)) : backdrop.base; // a light logo stands on a dark page
  site.scheme = base ? (isDark(base) ? "dark" : "light") : undefined;

  const profile: BrandProfile = {
    website: url.toString(),
    name: site.siteName ?? site.title?.split(/\s[|–—-]\s/)[0]?.trim(),
    summary: site.description ?? (site.text ? site.text.slice(0, 220) : undefined),
    logoUrl: logo?.url,
    logoSource: logo?.source,
    colors: { background: tokens.background, text: tokens.text, primary: tokens.primary, secondary: tokens.secondary, palette: site.colors },
    fonts: { heading: tokens.headingFont, body: tokens.bodyFont, all: site.fonts },
    scheme: site.scheme,
    corners: tokens.corners,
    backdrop: tokens.backdrop,
    sitePhotoUrl,
    logoTone: tokens.logoTone,
    logoOpaque: tokens.logoOpaque,
  };
  return { site, profile, partial };
}
