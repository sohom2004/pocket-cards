/**
 * Works out how a card's text will sit before it is drawn: sizes, line breaks, how many contact
 * lines there is room for. The renderer draws exactly this plan, and the generator asks for it to
 * choose layouts and formats that fit, so generated cards never need an ellipsis.
 *
 * All sizes are millimetres on the printed card.
 *
 * Contents (line):
 *    30  Text measuring
 *    96  Contact lines
 *   123  Initials: monogram
 *   165  Logo sizes
 *   199  Plan: planFront
 */
import { getTypography } from "@/lib/catalog";
import { outlineOf, safeBox } from "@/lib/print-shape";
import type { CardSpec, LogoMark } from "@/lib/types";
import { cardGeometry, type CardGeometry } from "./shape";

/** Smallest contact line: 7 pt at true card size. */
export const MIN_TEXT_MM = 2.5;
/** Smallest title line: 6.5 pt. */
export const MIN_ROLE_MM = 2.33;
/** Names never go below 8.5 pt. */
export const MIN_NAME_MM = 3;
/** 1em inside a 54 mm card. */
const BASE = 2.35;

/** Advance widths of ASCII 32–126 in 1/100 em (two base-36 digits each), measured at the weight the cards use. */
const WIDTHS: Record<string, string> = {
  "inter": "0p0w1g1s1t2s1u0x11111i1v0w1b0w121u161q1s1v1p1s1m1s1s0w0x1v1v1v1i2s211u22201p1n23230s1m1y1l2k24251t251t1t1u22212u201z1t1112111c1b0z1l1q1m1q1n131r1p0q0q1l0q2i1p1p1q1q141j0z1p1n2c1l1n1l1910191v",
  "manrope": "0k101b2l1r2i1v0q19191a1l0u160u171u181o1m1p1n1q1h1p1q0y0y1s231s1j2j1v1r221y1m1g21200s1e1t1h2d20231s231u1u1p201s2q1u1p1u1617161w1u1i1m1q1m1q1o121q1r0s0t1i0s2i1r1q1q1q141i171r1j281j1k1h190u1920",
  "dm-sans": "0r0p0t281m27210g11111c1j0i1i0k131w0v1m1n1p1p1r1h1p1r0k0n1j1j1j1g2s1u1o201x1k1h241w0n1e1m1h2c1x251m251n1m1k1t1v2p1o1m1i0v130v1q1u0l1i1r1l1r1l0y1k1l0o0o1e0m2h1l1n1r1r111e131l1h241e1k1a170n171j",
  "space-grotesk": "0p0t1d1r1p241n0s13131h1q0s180t121t181o1p1r1o1q1k1p1q0t0t1q1q1q1m2u1r1u1s1u1k1h1u1u0q1p1q1i2g1v1v1o1v1r1p1n1v1q2h1s1q1m0z120z1q1q0t1m1s1n1s1m181s1p0q0q1k0q2d1p1p1s1s131g1a1p1j271n1p1g1a0p1a1q",
  "syne": "0o0u152j1k2n260n0y0y1e1k0n1d0r1c22131q1s1z1w1x1s1v1y0u0r1h1n1i1r2z27262g2g25222j2h0w1w291x322i2k262k2b1x202g253m26222a151c151n2d1f20221x221w191v1y0r0r1t0r351x1y2022141k171x1r2r1u1s1q1c0w1c0v",
  "unbounded": "0p0v1c2d283j2k0q12121h1q0t110t192k1f2a2b2d282d222g2d0w0w1q1q1q1x2w2m2f2l2k27242o2l0x282e243e2o2o282o2c2b292f2k3r2d2j281619161q1c102a29232a211m28250u0u210u3b262629291i211n2523351y241w1a0v1a1q",
  "instrument-serif": "0h0o111r161n1m0n0y0y181h0m170l0q1a0p14111312141017140l0m1h1h1h0w1u1a1c1c1h19151g1j0p0p1e151u1i1i1b1i1f151a1i1a1t1j1c170w0q0w17120z14180y1a0z0t141b0m0l190m1y1b1518180w0v0q19131o12140z0w0p0w1h",
  "fraunces": "0m0w111u1o26240i10101q1k0s150r1e1v1b1q1k1r1n1q1h1q1q0r0t1g1k1g1h2k221z1y281u1p252d151f271r2l25281y28231p1y23202y211x1s0z1e0z1c1d0p1k1p1g1q1h131m1s0w0w1q0w2o1s1o1q1p1c1d131r1k2b1j1l1d140s141s",
  "playfair": "0o0r0w1r1i222e0k0u0u1d1m0q1d0q111p111d1a1e171h161h1g0r0t1p1s1p1b2g1s1s1x221q1m1z250z0y1v1o2h1z241o241u1j1s1w1s2l1t1o1o0u110u1h1o0t1e1l1d1n1e0y1i1n0u0s1k0t2h1o1j1n1l19190z1n1d261g1f1b0v0n0v1t",
  "cormorant": "0n0q0t1h161l1z0f0v0v19140m0w0k0z1c0x141319151a171d1a0k0n151b150y211z1m1w1y1j1g20240y0x1t1i2d21251j251x1f1s1y1u2k1t1q1o0r0z0r13140l161f161f150u191e0r0q1d0q251g1d1f1e110y0y1e181w1817140t0h0s18",
  "jetbrains-mono": "1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o",
  "ibm-plex-mono": "1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o1o",
};

export interface TextStyle {
  font: string;
  size: number;
  /** Letter-spacing in em. */
  tracking?: number;
  upper?: boolean;
}

function charWidth(ch: string, table: string): number {
  let code = ch.charCodeAt(0);
  if (code >= 127) code = (ch.normalize("NFD")[0] ?? ch).charCodeAt(0);
  if (code >= 32 && code < 127) return parseInt(table.slice((code - 32) * 2, (code - 32) * 2 + 2), 36) / 100;
  if (/[·•–’‘]/.test(ch)) return 0.35;
  // CJK, Hangul, kana and emoji take a full em; other scripts are close to a wide Latin letter.
  return code >= 0x2e80 ? 1.02 : 0.68;
}

export function textWidth(text: string, st: TextStyle): number {
  const table = WIDTHS[st.font] ?? WIDTHS.inter;
  let em = 0;
  for (const ch of st.upper ? text.toUpperCase() : text) em += charWidth(ch, table) + (st.tracking ?? 0);
  return em * st.size * 1.015;
}

/** Break opportunities: spaces, and after the punctuation inside emails and web addresses. */
export function breakParts(text: string): string[] {
  return text.match(/[^\s@./_-]*[@./_-]+|\S+\s*|\s+/g) ?? [text];
}

/** Number of lines `text` takes in a column `width` wide; Infinity when one unbreakable part is too wide. */
export function lineCount(text: string, st: TextStyle, width: number): number {
  let lines = 1;
  let cur = "";
  for (const part of breakParts(text)) {
    if (textWidth(part.trimEnd(), st) > width) return Infinity;
    if (cur && textWidth((cur + part).trimEnd(), st) > width) {
      lines++;
      cur = part.trimStart();
    } else cur += part;
  }
  return lines;
}

/** Largest size (≤ max, ≥ min) at which `text` fits `width` on one line, else null. */
function oneLineSize(text: string, st: TextStyle, width: number, min: number): number | null {
  const w = textWidth(text, st);
  if (w <= width) return st.size;
  const size = (st.size * width) / w;
  return size >= min ? size : null;
}

/* ------------------------------ content ------------------------------ */

export const stripUrl = (u: string) => u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");

/** Contact lines, most useful first (`content.lead` before all). The same URL as website and social link is shown once. */
export function contactLines(content: CardSpec["content"]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (line: string | undefined, key = line) => {
    const k = (key ?? "").trim().toLowerCase();
    if (!line?.trim() || !k || seen.has(k)) return;
    seen.add(k);
    out.push(line.trim());
  };
  const own = { email: content.email, phone: content.phone, website: content.website && stripUrl(content.website) };
  if (content.lead) add(own[content.lead]);
  add(own.email);
  add(own.phone);
  add(own.website);
  add(content.address);
  for (const s of content.socials ?? []) if (s.url) add(s.label || stripUrl(s.url), stripUrl(s.url));
  return out;
}

/** Lines the person must see on the front; social links are welcome extras. */
export const essentialLines = (content: CardSpec["content"]) => contactLines({ ...content, socials: [] }).length;

/* ------------------------------ initials ------------------------------ */

const HONORIFICS = new Set("dr dra drs prof professor mr mrs ms miss mx sir dame rev reverend hon herr frau monsieur madame mme mlle maitre dott dottssa dottore avv avvocato ing dipl dipling sig signor signora sra srta senor senora doctor doktor shri smt pandit ustad sheikh capt captain col lt sgt maj".split(" "));
/** Also names or words on their own, so they count as titles only with a full stop. */
const DOTTED = new Set("m me sr sra don er adv st arq lic mag ir ca fr".split(" "));
const SUFFIXES = new Set("jr sr ii iii iv phd md mba esq cpa dds dmd llm msc bsc ma ba rn cfa pe ra aia".split(" "));
/** Pairs that read as a word, a title or something worse. */
const READS_AS_WORD = new Set("IN IT IS IF ON OR AT AS SO US UP TO DO BE ME MY WE BY HE NO OK HI GO BS SS SA KZ NS VD FU FK HJ PP DR MR MS TB BO PU KO ED OF AM AN HA HO LA LO MA PA OH OW OX AD AH AY YE YO AX EX EH ASS SEX CUM TIT GAY FAT DIE BAD SAD MAD FAG KKK STD WTF WC PMS PIG RAT".split(" "));
/** Initials the world already knows as somebody else's mark. */
const FAMOUS = new Set("LV YSL GG CC HP LG GE GM VW BMW IBM EA NB CK DG HM UPS BP KFC JP RR DHL DKNY CNN BBC HBO NBA NFL MTV SAP AMG AMD KPMG PWC EY AT FB IG YT WWF WWE NASA FBI CIA KGB PS TNT ABC CBS NBC ESPN TCL HTC JVC AEG BASF".split(" "));

const plain = (w: string) => w.normalize("NFD").replace(/[^\p{L}]/gu, "").toLowerCase();

/** The name without titles and degrees: "Prof. Dr. Ana Ruiz, PhD" becomes ["Ana", "Ruiz"]. */
export function bareName(name: string): string[] {
  let parts = name.split(",")[0].trim().split(/\s+/).filter((w) => plain(w));
  const isTitle = (w: string) => HONORIFICS.has(plain(w)) || (w.endsWith(".") && DOTTED.has(plain(w)));
  while (parts.length > 1 && isTitle(parts[0])) parts = parts.slice(1);
  while (parts.length > 2 && SUFFIXES.has(plain(parts[parts.length - 1]))) parts = parts.slice(0, -1);
  return parts;
}

const first = (w: string) => [...w.replace(/^[^\p{L}\p{N}]+/u, "")][0]?.toUpperCase() ?? "";
const NOT_A_NAME = /^(and|und|et|y|e|of|the|de|du|von|for|&|ltd|llc|llp|inc|gmbh|pvt|co|corp|limited|plc|ag|sa|srl|bv|ab|as)\.?$/i;

const showable = (text: string) => !!text && !READS_AS_WORD.has(text) && !FAMOUS.has(text);

/**
 * Initials fit to be shown large: the person's, else the company's, else "" (then show none).
 * A firm is abbreviated with every word that counts or not at all: IMR, never IM.
 */
export function monogram(name: string, company?: string): string {
  const own = bareName(name);
  const text = own.length > 1 ? first(own[0]) + first(own[own.length - 1]) : own.length ? first(own[0]) : "";
  if (showable(text)) return text;
  // "Priya Sharma Studio" is the person again, not a firm with initials of its own.
  if (own.length > 1 && own.every((w) => (company ?? "").split(/\s+/).some((c) => plain(c) === plain(w)))) return "";
  const words = (company ?? "").split(/\s+/).filter((w) => w && !NOT_A_NAME.test(w) && first(w));
  const firm = words.map(first).join("");
  return words.length <= 3 && showable(firm) ? firm : "";
}

/* -------------------------------- logo ------------------------------- */

export const logoMark = (c: CardSpec["content"]): LogoMark | null => (c.logoUrl && c.logoMark?.url === c.logoUrl ? c.logoMark : null);

/** Width / height of the symbol in a logo, or null when the logo is lettering only. */
export function emblemRatio(m: LogoMark): number | null {
  if (m.emblem) return (m.ratio * (m.emblem[2] / m.box[2])) / (m.emblem[3] / m.box[3]);
  return m.ratio <= 1.7 && m.ratio >= 0.6 && !m.lettering ? m.ratio : null;
}

/** A wordmark needs this width before its letters can be read. */
export const MIN_WORDMARK_MM = 18;
/** Height of the small lettering inside a logo below which it is only a smudge. */
const MIN_LETTERING_MM = 2.4;
/** From this width/height ratio on a logo is a line of lettering rather than a symbol. */
export const isWordmark = (ratio: number) => ratio > 2.1;

/** Narrowest width at which every part of the logo can be read. */
export function minLogoWidth(ratio: number, lettering?: number): number {
  const fine = lettering ? Math.min(30, (MIN_LETTERING_MM * ratio) / lettering) : 0;
  return Math.max(fine, isWordmark(ratio) ? MIN_WORDMARK_MM : 5 * Math.max(1, ratio));
}

export interface Box { w: number; h: number }

/** Size a logo by visual weight: wide marks get width, compact ones height. Null when it cannot be read in that space. */
export function logoBox(ratio: number, area: number, maxW: number, maxH: number, lettering?: number): Box | null {
  // Compact marks look big for their area; lettering about 2-3 times as wide as high often stacks fine print.
  const least = minLogoWidth(ratio, lettering);
  const wanted = Math.max(least, Math.sqrt(area * ratio * (ratio < 1.5 ? 0.75 : isWordmark(ratio) && ratio < 3.2 ? 1.4 : 1)));
  const w = Math.min(wanted, maxW, maxH * (lettering ? 1.35 : 1) * ratio);
  return w < least - 0.1 ? null : { w, h: w / ratio };
}

/* -------------------------------- plan ------------------------------- */

export type Tier = "tiny" | "compact" | "regular";
export interface Rect { x: number; y: number; w: number; h: number }

export interface FrontPlan {
  /** The part of the card all of this is for (see `textArea`). */
  area: CardGeometry;
  /** The card's own, or a centred one where that has no room. */
  layout: string;
  tier: Tier;
  /** Type scale relative to a 54 mm card. */
  s: number;
  padX: number;
  padY: number;
  landscape: boolean;
  /** Font sizes in mm. */
  name: number;
  roleSize: number;
  contactSize: number;
  headerSize: number;
  /** The contact that leads, set larger than the rest (a plumber's phone number), or null. */
  lead: { text: string; size: number } | null;
  /** The name's own lines where the layout sets them (headline). */
  nameLines: string[] | null;
  /** One entry per line: "Title · Company", or title and company on their own lines when long. */
  role: string[];
  /** Company set as a wordmark (cards without a logo image). */
  wordmark: string | null;
  /** Visible size of the logo image, or null when there is none. */
  logo: Box | null;
  /** The logo is shown as its symbol alone, because its small lettering could not be read here. */
  emblem: boolean;
  /** Large mark: the logo or initials that a monogram, split, sidebar or badge layout is built on. */
  hero: "logo" | "initials" | "motif" | null;
  initials: string;
  /** Size of the hero initials in mm. */
  heroSize: number;
  /** Diameter of the ring in the badge layout. */
  badge: number;
  contacts: string[];
  /** Contact column width in mm where the layout shares a row (stacked, compact classic, ledger, headline). */
  contactWidth: number;
  /** Width of the text column (figure, band). */
  column: number;
  /** The sidebar's mark stands halfway up the strip instead of at its top. */
  markMid: boolean;
  /** Text running up the sidebar strip. */
  vertical: string | null;
  /** Colour band height (band), strip width (sidebar) or panel width/height (split) in mm. */
  panel: number;
  /** The company in letters as wide as the card, cut by its lower edge (marquee). */
  word: { text: string; size: number } | null;
  showTagline: boolean;
  /** Empty part of the card a graphic may fill, in mm from the top left; null when there is none. */
  free: Rect | null;
  /** An email or web address had to be broken over two lines. */
  broken: boolean;
  /** The name does not stand out enough from the contact lines or the logo. */
  weak: boolean;
  /** Everything essential is on the card at a readable size. */
  fits: boolean;
}

/** Layouts that only exist for cards with measured text. */
const NEW_LAYOUTS = new Set(["band", "frame", "ledger", "headline", "figure", "marquee"]);
/** Cards made since gradients carry their own colours (an empty list means "the palette's"); older ones are drawn as they always were. */
export const isMeasured = (spec: CardSpec) => spec.background.colors !== undefined || NEW_LAYOUTS.has(spec.layout);

const CIRCLE_SAFE = new Set(["centered", "badge", "frame"]);
/** Clear space around the text, in mm. */
const CLEAR = 3.4;
/** Least space for a graphic: smaller ones look like a leftover. */
const MIN_FREE: Box = { w: 25, h: 28 };

/** Size of the name in em, for a card with contact lines. About three times the contact size where there is room. */
const NAME_EM: Record<string, number> = { split: 2.35, sidebar: 2.3, monogram: 2.05, centered: 2.8, frame: 2.8, corner: 2.1, stacked: 3.8, band: 3, ledger: 3, badge: 2.1, figure: 2.9, classic: 2.7, marquee: 3.2 };
/** A stacked name with no drawing beside it is the design itself. */
const SOLO_STACKED_EM = 4.7;
/** Share of the font size by which the marquee's letters run off the lower edge (a third of a capital: less looks like a trimming fault), and what stays visible above it. */
export const MARQUEE = { cut: 0.26, shown: 0.48 };
/** The same when the name is all there is. */
const BARE_NAME_EM: Record<string, number> = { split: 2.9, centered: 3.6, frame: 3.4, stacked: 4.2, band: 3.6, ledger: 3.8, figure: 3.4, classic: 3.2, monogram: 2.5 };
const SMALL_NAME_EM: Record<string, number> = { centered: 1.9, frame: 1.9, stacked: 2.6, band: 2.5, ledger: 2.3, badge: 1.6, classic: 1.75, split: 2.2, figure: 2.1, monogram: 1.55, sidebar: 1.75, corner: 1.6 };

/** Type scale and the space around the words on a card of this size, in mm. */
function scaleOf(W: number, H: number): { tier: Tier; s: number; padX: number; padY: number } {
  const min = Math.min(W, H);
  const tier: Tier = min <= 30 ? "tiny" : min <= 42 ? "compact" : "regular";
  const s = Math.max(0.6, Math.min(1.08, min / 54));
  return { tier, s, padX: 5.6 * s, padY: (tier === "tiny" ? 4 : 5.2) * s };
}

/** How far words stay from a custom outline, in mm. */
const OUTLINE_MM = 3;
/** Layouts with words nearer to the edge than their margins, most of them on a colour panel. */
const TIGHT = new Set(["split", "sidebar", "band", "marquee"]);

/**
 * The part of the card its front is laid out in. An outline of any shape has no margin that suits all
 * four sides, so a custom shape is treated as a smaller plain card: one whose words fill the largest
 * box inside the outline. Every other card is its own area. Asking again for an area gives the same one.
 */
export function textArea(geo: CardGeometry, layout: string): CardGeometry {
  if (geo.shape !== "custom" || geo.card) return geo;
  const box = safeBox(outlineOf(geo.path), geo.wMm, geo.hMm, OUTLINE_MM);
  // An outline may run out of the card, which ends at its own edge all the same.
  const x0 = Math.max(OUTLINE_MM, box.x), y0 = Math.max(OUTLINE_MM, box.y);
  const w = Math.min(geo.wMm - OUTLINE_MM, box.x + box.w) - x0, h = Math.min(geo.hMm - OUTLINE_MM, box.y + box.h) - y0;
  let W = w, H = h;
  // The margins depend on the size and the size on the margins: a few rounds settle it.
  if (!TIGHT.has(layout)) for (let i = 0; i < 8; i++) { const pad = scaleOf(W, H); W = w + pad.padX * 2; H = h + pad.padY * 2; }
  const pad = scaleOf(W, H), outer = { x: (W - w) / 2, y: (H - h) / 2 };
  const rest = TIGHT.has(layout) ? { padX: 0, padY: 0 } : { padX: outer.x - pad.padX, padY: outer.y - pad.padY };
  return { ...geo, wMm: W, hMm: H, W: W * 10, H: H * 10, portrait: H > W, ...rest, card: { geo, x: x0 - outer.x, y: y0 - outer.y } };
}

export function planFront(spec: CardSpec, geometry?: CardGeometry): FrontPlan {
  const geo = textArea(geometry ?? cardGeometry(spec), spec.layout);
  const c = spec.content;
  const typo = getTypography(spec.typography);
  const layout: string = geo.shape === "circle" && !CIRCLE_SAFE.has(spec.layout) ? "centered" : spec.layout;
  const W = geo.wMm, H = geo.hMm;
  const { tier, s, ...pad } = scaleOf(W, H);
  // Upright cards are narrow but tall: there is room for larger type.
  const em = BASE * s * (geo.portrait && tier === "regular" && geo.shape !== "circle" ? 1.14 : 1);
  const landscape = W >= H * 1.15;
  const padX = pad.padX + geo.padX + (layout === "frame" ? 1.8 : 0);
  const padY = pad.padY + geo.padY + (layout === "frame" ? 1.6 : 0);
  const halo = spec.background.effect === "halo";
  const mark = logoMark(c);
  const ratio = mark?.ratio ?? 2;
  const lettering = mark?.lettering;
  // Beside its own symbol drawn large, a small logo is a repetition: the company is then set in type.
  const giant = spec.motif === "logo" && layout !== "split" && !!mark && !!emblemRatio(mark);
  const hasLogo = !!c.logoUrl && !(giant && c.company) && layout !== "marquee";

  let lines = contactLines(c);
  const essentials = essentialLines(c);
  const bare = lines.length === 0 && !c.title;

  // Column the name block lives in, and the height it may use.
  const fullW = W - padX * 2;
  let colW = fullW;
  let colH = H - padY * 2;
  let panel = 0;
  const badge = tier === "tiny" ? 9 : tier === "compact" ? 12 : geo.shape === "circle" ? 11.5 * s : landscape ? 15 * s : 23 * s;
  const wideName = spec.typography === "futurist" || spec.typography === "avant";
  const nameEm = ((tier === "regular" ? (bare ? BARE_NAME_EM[layout] : 0) || (layout === "stacked" && !spec.motif ? SOLO_STACKED_EM : NAME_EM[layout]) : SMALL_NAME_EM[layout]) ?? 2.4) * (wideName ? 0.86 : 1);
  if (layout === "split") {
    panel = landscape ? W * 0.36 : H * 0.32;
    if (landscape) colW = W * 0.64 - 5.5 * s - padX;
    else colH = H * 0.68 - padY * 1.6;
  } else if (layout === "sidebar") {
    panel = 10.5 * s + (geo.shape === "pill" && !geo.portrait ? geo.padX * 0.8 : 0);
    colW = W - panel - 5 * s - padX;
  } else if (layout === "monogram") {
    if (landscape) colW = W * 0.56 - padX;
    else colH -= H * 0.36;
  } else if (layout === "figure") {
    if (landscape) colW = W * 0.56 - padX;
    else colH = H * 0.54 - padY;
  } else if (layout === "badge" && tier !== "regular" && landscape) {
    // The disc stands beside the text.
    colW -= badge + 4 * s;
  }
  // A long name makes room for the drawing above the band, down to two lines; the band itself keeps the full width.
  else if (layout === "band" && spec.motif && landscape && tier === "regular") colW = Math.min(colW, W - padX - CLEAR - MIN_FREE.w * s - 0.1);
  // Compact classic sets name and contacts side by side.
  const sideBySide = layout === "classic" && tier !== "regular" && landscape;
  if (sideBySide) colW = colW * 0.52;
  if (geo.shape === "circle") colW = Math.min(colW, W * 0.72);
  let word: FrontPlan["word"] = null;
  if (layout === "marquee" && c.company && tier === "regular" && geo.shape === "rect") {
    const size = Math.min((W - padX * 1.7) / textWidth(c.company, { font: typo.display, size: 1, tracking: -0.03 }), H * 0.5);
    // Smaller letters would be a cut-off line of text, not a statement; and nobody needs their own name twice.
    const twice = bareName(c.name).some((n) => plain(n).length > 2 && c.company!.split(/\s+/).some((q) => plain(q) === plain(n)));
    if (size >= 13 && !twice) word = { text: c.company, size };
    colH = H - padY - size * MARQUEE.shown - CLEAR;
  }

  /* contacts: their widths decide how the ledger shares its row */
  const contactStyle: TextStyle = { font: typo.body, size: Math.max(MIN_TEXT_MM, 1.05 * em) };
  const least = { ...contactStyle, size: MIN_TEXT_MM };
  let vertical: string | null = null;
  // The ends of these cards curve or step in: only the middle of the strip is wide enough for the mark.
  const markMid = layout === "sidebar" && (geo.shape === "pill" || geo.shape === "notched");
  if (layout === "sidebar" && tier !== "tiny" && !markMid) {
    const site = c.website ? stripUrl(c.website) : "";
    if (site && c.lead !== "website" && textWidth(site, { ...least, tracking: 0.02 }) < (H - padY * 1.6) * 0.62) {
      vertical = site;
      lines = lines.filter((l) => l.toLowerCase() !== site.toLowerCase());
    }
  }
  const widestAtLeast = Math.max(0, ...lines.map((l) => textWidth(l, least)));
  // Columns of the ledger start on a half, or further left when the longest line needs more.
  const ledgerRow = layout === "ledger" && landscape && lines.length > 0;
  const ledgerW = colW * ([0.5, 0.58, 0.66].find((k) => widestAtLeast <= colW * k) ?? 0.66);

  /* mark: a logo image, large initials, or the company set as a wordmark */
  const ini = monogram(c.name, c.company);
  let logo: Box | null = null;
  let hero: FrontPlan["hero"] = null;
  let heroSize = 0;
  let markFits = true;
  let emblem = false;
  const symbolRatio = mark ? emblemRatio(mark) : null;
  /** The whole logo where all of it can be read, else its symbol (the company is then set in type). */
  const fitMark = (area: number, maxW: number, maxH: number, compactOnly = false): Box | null => {
    const whole = !compactOnly || ratio <= 1.7 ? logoBox(ratio, area, maxW, maxH, lettering) : null;
    if (whole || !mark?.emblem || !symbolRatio) return whole;
    const alone = logoBox(symbolRatio, area * 0.8, maxW, maxH);
    emblem = !!alone;
    return alone;
  };
  /** "corner" has no place for a small logo, nor have some layouts on the smallest cards: the company is then said in the text. */
  const roomForLogo = layout !== "corner" && !(tier === "tiny" && (layout === "centered" || layout === "stacked" || (layout === "classic" && landscape)));
  let squeezed = false;
  /** A logo in a space where it cannot be read at its proper size: as large as goes in, or null where even that is a smudge. */
  const squeeze = (maxW: number, maxH: number): Box | null => {
    // Its proportions are not known before it is measured: the picture then finds its own size in the whole space.
    const r = mark ? ratio : maxW / maxH, w = Math.min(maxW, maxH * r);
    if (w / r < MIN_LETTERING_MM && (hero ? ini : c.company)) return null;
    squeezed = true;
    return { w, h: w / r };
  };
  const compact = ratio <= 1.7;
  const wideFace = { font: typo.display, size: 1, tracking: -0.03 };
  const iniEm = Math.max(0.6, textWidth(ini || "M", wideFace));
  if (layout === "split") {
    const maxW = landscape ? panel - 6 * s - geo.padX * 0.7 : fullW * 0.7;
    if (hasLogo) { hero = "logo"; logo = mark?.boxed ? logoBox(ratio, 1200, landscape ? panel : fullW, landscape ? H : panel) : fitMark(300 * s * s, maxW, landscape ? 24 * s : panel - 6 * s) ?? squeeze(maxW, landscape ? 24 * s : panel - 6 * s); }
    if (!logo && spec.motif && spec.motif !== "logo") hero = "motif";
    else if (!logo && ini) { hero = "initials"; heroSize = Math.min(landscape ? H * 0.36 : Math.min(panel * 0.6, (panel - 6 * s) / 1.3), maxW / iniEm); }
  } else if (layout === "sidebar") {
    if (hasLogo) { hero = "logo"; logo = fitMark(60 * s * s, panel - 3 * s, 8 * s, true) ?? squeeze(panel - 3 * s, 8 * s); }
    if (!logo && ini) { hero = "initials"; heroSize = Math.max(MIN_ROLE_MM, Math.min(4.2 * s, (panel - 3.4 * s) / iniEm)); }
  } else if (layout === "badge") {
    if (hasLogo && !c.avatarUrl) { hero = "logo"; logo = fitMark(80 * s * s, 11 * s, 11 * s, true) ?? squeeze(11 * s, 11 * s); }
    if (!logo && ini) { hero = "initials"; heroSize = Math.min(badge * 0.42, (badge * 0.62) / iniEm); }
    else if (!logo) markFits = !!c.avatarUrl;
  } else if (layout === "monogram") {
    // At least 5 mm from the trim, and never wider than the space the text leaves.
    const room = landscape ? W - padX - colW - 3 * s - 5.2 : W - 11;
    const tall = landscape ? H * 0.56 : H * 0.27;
    // Whoever has a logo is not known by their initials.
    if (hasLogo) { hero = "logo"; logo = (mark?.mono || mark?.flat ? fitMark(900 * s * s, room, tall * 0.95, true) : null) ?? squeeze(room, tall * 0.95); }
    if (!logo && ini) { hero = "initials"; heroSize = Math.min(tall / 0.74, room / iniEm); }
  } else if (hasLogo && !halo) {
    const maxW = layout === "stacked" ? fullW * 0.44 : sideBySide ? colW : Math.min(colW, 34 * s);
    const maxH = (compact || (symbolRatio && lettering) ? 11 : 8) * s;
    logo = fitMark((tier === "regular" ? 115 : 80) * s * s, maxW, maxH) ?? squeeze(maxW, maxH);
    markFits = !!logo;
    if (!roomForLogo) { logo = null; emblem = false; }
  }
  if (["split", "sidebar", "monogram"].includes(layout)) markFits = !!hero && (hero !== "logo" || !!logo);
  if (layout === "badge" && hero === "logo") markFits = !!logo;
  if (layout === "marquee") markFits = !!word;
  // Shown all the same when somebody picks it, but never a design to propose.
  if (hasLogo && (squeezed || (["split", "sidebar", "badge", "monogram"].includes(layout) && hero === "initials" && !c.avatarUrl))) markFits = false;

  // Header: a logo image, else the company as a wordmark, never both and never repeated in the role.
  const headed = ["centered", "stacked", "monogram", "classic", "band", "frame", "ledger", "headline", "figure"].includes(layout) && tier !== "tiny" && !(layout === "monogram" && (!landscape || hasLogo)) && !(layout === "centered" && tier !== "regular" && !hasLogo);
  const wordmark = headed && !(hasLogo && (logo || layout === "monogram")) && !halo && c.company ? c.company : null;
  const headerSize = Math.max(MIN_TEXT_MM, em * 1.06);

  /* name */
  const nameStyle: TextStyle = { font: typo.display, size: Math.max(MIN_NAME_MM, nameEm * em), tracking: typo.displayTracking };
  let nameLines = 1;
  let own: string[] | null = null;
  // Beside the name's two lines there is a column for the details only on wide cards.
  const footRow = layout === "headline" && landscape;
  if (layout === "headline") {
    // Two balanced lines, as large as width and height allow.
    const words = c.name.trim().split(/\s+/);
    let cut = 1;
    const w = (list: string[]) => textWidth(list.join(" "), { ...nameStyle, size: 1 });
    for (let i = 1; i < words.length; i++) if (Math.max(w(words.slice(0, i)), w(words.slice(i))) < Math.max(w(words.slice(0, cut)), w(words.slice(cut)))) cut = i;
    own = words.length > 1 && Math.min(words.slice(0, cut).join(" ").length, words.slice(cut).join(" ").length) > 2 ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [words.join(" ")];
    nameLines = own.length;
    nameStyle.size = Math.min((colH * (lines.length || c.title ? (footRow ? 0.56 : 0.42) : 0.86)) / nameLines, colW / Math.max(...own.map((l) => w([l]))), 15 * s);
  } else {
    const minOneLine = Math.max(MIN_NAME_MM, nameStyle.size * (["stacked", "band", "ledger", "centered", "frame", "classic"].includes(layout) || bare ? 0.6 : 0.72));
    // Shrunk to one line a long name would hardly be larger than the address: two larger lines instead.
    const one = oneLineSize(c.name, nameStyle, colW, Math.max(minOneLine, lines.length ? Math.min(nameStyle.size, MIN_TEXT_MM * 1.81) : 0));
    if (one !== null) nameStyle.size = one;
    else {
      // Two (or more) lines at the largest size whose words all fit.
      while (nameStyle.size > MIN_NAME_MM && lineCount(c.name, nameStyle, colW) > 2) nameStyle.size = Math.max(MIN_NAME_MM, nameStyle.size * 0.95);
      nameLines = lineCount(c.name, nameStyle, colW);
    }
  }

  /* role */
  // A logo made of lettering, or with the name under its symbol, already says the company's name.
  const spoken = !!word || !!logo && !squeezed && !emblem && (isWordmark(ratio) || !!lettering);
  const company = wordmark || spoken || !c.company ? "" : c.company;
  const roleStyle: TextStyle = { font: typo.body, size: Math.max(MIN_ROLE_MM, 1.04 * em * (typo.uppercaseLabels ? 0.92 : 1)), tracking: typo.uppercaseLabels ? 0.14 : 0.02, upper: typo.uppercaseLabels };
  // On the narrow area of a custom shape the contacts leave the details less than that.
  const roleW = footRow ? (geo.card && lines.length ? Math.min(colW * 0.42, colW * 0.45 - 0.5 - 3 * s) : colW * 0.42) : ledgerRow ? colW - ledgerW - 4 * s : colW;
  const joined = [c.title, company].filter(Boolean).join(" · ");
  let role = joined ? [joined] : [];
  if (joined) {
    const fit1 = oneLineSize(joined, roleStyle, roleW, Math.max(MIN_ROLE_MM, roleStyle.size * 0.9));
    if (fit1 !== null) roleStyle.size = fit1;
    else if (c.title && company) role = [c.title, company];
    if (role.length > 1 || fit1 === null) {
      const widest = Math.max(...role.map((r) => textWidth(r, roleStyle)));
      if (widest > roleW) roleStyle.size = Math.max(MIN_ROLE_MM, (roleStyle.size * roleW) / widest);
    }
  }
  const roleLines = role.reduce((a, r) => a + lineCount(r, roleStyle, roleW), 0);

  /* contacts */
  const essential = essentials - (vertical ? 1 : 0);
  const shared = layout === "stacked" || sideBySide;
  const inline = layout === "centered" || layout === "frame" || layout === "band";
  const contactW = sideBySide ? fullW - colW - 4 : ledgerRow ? ledgerW : footRow ? (role.length || wordmark || logo ? colW * 0.55 : colW) : layout === "stacked" && !geo.portrait && (wordmark || logo || halo) ? colW * 0.56 : layout === "band" ? fullW : colW;
  const widestLine = Math.max(0, ...lines.map((l) => textWidth(l, contactStyle)));
  if (widestLine > contactW) {
    // Shrink to the readable minimum first; what is still too wide wraps after @ . - or a space.
    contactStyle.size = Math.max(MIN_TEXT_MM, (contactStyle.size * contactW) / widestLine);
  }
  // Only a phone number is short enough to be set large in every layout.
  const leadText = c.lead === "phone" && c.phone?.trim() ? c.phone.trim() : null;
  const leadStyle: TextStyle = { ...contactStyle, size: contactStyle.size * 1.6 };
  if (leadText) leadStyle.size = Math.max(contactStyle.size, Math.min(leadStyle.size, nameStyle.size * 0.8, (leadStyle.size * contactW) / (textWidth(leadText, leadStyle) * 1.06)));
  const styleOf = (l: string) => (l === leadText ? leadStyle : contactStyle);
  const wide = (l: string) => textWidth(l, styleOf(l)) * (l === leadText ? 1.06 : 1);
  const wrapsTo = (l: string) => lineCount(l, styleOf(l), contactW);
  const lineH = contactStyle.size * 1.25;
  const heightOf = (l: string) => wrapsTo(l) * styleOf(l).size * 1.25;
  const gap = contactStyle.size * 0.32;

  const nameH = nameLines * nameStyle.size * 1.04;
  const roleH = roleLines ? roleLines * roleStyle.size * 1.25 + 0.5 * em : 0;
  const markW = layout === "stacked" && wordmark && !geo.portrait ? colW - Math.min(contactW, Math.max(0, ...lines.map(wide))) - 3 * s : colW;
  const wordLines = wordmark ? lineCount(wordmark, { font: typo.body, size: headerSize, tracking: 0.05 }, markW - headerSize * 1.4) : 0;
  // These draw the ring of a halo card on the smallest cards too.
  const ringed = tier === "tiny" && ["band", "frame", "ledger", "headline", "figure"].includes(layout);
  const headH = logo && !hero ? logo.h : hasLogo && halo && (headed || ringed) ? 7 * s : wordmark ? wordLines * headerSize * 1.25 : 0;

  // Rows of contact lines set side by side; a leading number has a row of its own.
  const rowsHeight = (list: string[]) => {
    let rows = 0;
    let rowW = 0;
    let tall = 0;
    for (const l of list) {
      if (l === leadText) { tall = heightOf(l) + contactStyle.size * 0.25; continue; }
      const w = Math.min(contactW, wide(l));
      if (rowW && rowW + contactStyle.size * 1.1 + w <= contactW) rowW += contactStyle.size * 1.1 + w;
      else { rows += wrapsTo(l); rowW = w; }
    }
    return tall + (rows ? rows * lineH + (rows - 1) * contactStyle.size * 0.25 : 0);
  };

  let room: number;
  switch (layout) {
    case "stacked": room = colH - nameH - roleH - Math.max(3.6 * s, geo.portrait ? 5 : 0) - (geo.portrait && headH ? headH + 5 * s : 0); break;
    case "centered": room = colH - nameH - roleH - (headH ? headH + 1.1 * em : 0) - (tier === "tiny" ? 0.6 * em : 2.1 * em); break;
    case "frame": room = colH - nameH - roleH - (headH ? headH + 1.6 * em : 0) - 1.6 * em; break;
    case "band": room = colH + padY - nameH - roleH - (headH ? headH + 2.4 * s : 0) - 3 * s - 5.4 * s; break;
    case "ledger": room = colH - (headH ? headH + 4 * s : 0) - nameH - 4.4 * s - (ledgerRow ? 0 : roleH); break;
    case "headline": room = colH - nameH - 4 * s - (footRow ? 0 : roleH + (headH ? headH + 2 * s : 0)); break;
    case "split": room = colH + (landscape ? padY * 0.4 : 0) - nameH - roleH - 1.2 * em; break;
    case "badge": room = tier !== "regular" && landscape ? colH - nameH - roleH - 0.8 * em : colH - badge - 2.6 * s - nameH - roleH - 0.8 * em; break;
    case "monogram": room = colH - nameH - roleH - (headH ? headH + 2 * s : 0) - em; break;
    case "figure": room = colH - nameH - roleH - (headH ? headH + 4 * s : 0) - 3 * s; break;
    case "classic": room = shared ? colH : colH - headH - (headH ? 4.2 * s : 0) - nameH - roleH - 3 * s; break;
    default: room = colH - nameH - roleH - 3 * s;
  }

  // In the small room some outlines leave, words in the middle go furthest.
  if (geo.card && layout !== "centered" && (room < (ledgerRow ? roleH : footRow ? headH + roleH : 0) || nameLines > 2)) return planFront({ ...spec, layout: "centered" }, geo.card.geo);

  // Take lines while they fit. Some layouts set them side by side, so those count rows.
  const contacts: string[] = [];
  let used = 0;
  const cap = layout === "corner" ? 2 : 6;
  for (const l of lines) {
    const next = inline ? rowsHeight([...contacts, l]) : used + heightOf(l) + (used ? gap : 0);
    if (contacts.length >= cap || next > room + 0.2) break;
    used = next;
    contacts.push(l);
  }
  // Social links fill up to three lines, no more: a wall of URLs is not a business card.
  if (contacts.length > Math.max(3, essential)) contacts.length = Math.max(3, essential);
  if (inline) used = rowsHeight(contacts);
  if (layout === "band") panel = Math.max(H * (contacts.length ? 0.27 : 0.16), used + 5.4 * s) + geo.padY * 0.6;

  const taglineRoom = room - used;
  const taglineStyle: TextStyle = { ...contactStyle, tracking: 0 };
  const beside = layout === "classic" && landscape;
  const taglineW = beside ? colW * 0.44 : colW;
  const widestContact = Math.max(0, ...contacts.map(wide));
  const showTagline =
    !!c.tagline && tier === "regular" && ["classic", "sidebar", "centered", "stacked", "frame", "band"].includes(layout) &&
    (beside ? widestContact < colW * 0.5 : taglineRoom > 0.8 * em + lineCount(c.tagline, taglineStyle, taglineW) * lineH) &&
    lineCount(c.tagline, taglineStyle, taglineW) <= 3;
  // Broken addresses are a last resort (see `broken`), broken phone numbers are none.
  const mayWrap = (l: string) => (l === c.address ? 3 : l === c.phone ? 1 : 2);
  const broken = contacts.some((l) => l !== c.address && wrapsTo(l) > 1);
  const fits =
    markFits && room >= 0 && contacts.length >= essential && nameLines <= 2 && nameStyle.size >= MIN_NAME_MM && roleLines <= 3 &&
    (layout !== "headline" || (nameStyle.size > 5.4 * s && used <= room && (!footRow || headH + roleH <= room))) &&
    (!ledgerRow || roleH <= room) &&
    contacts.every((l) => wrapsTo(l) <= mayWrap(l)) &&
    (!shared || !wordmark || wordLines <= 2) && Number.isFinite(roleLines) && Number.isFinite(wordLines);

  /* empty space */
  const nameW = Math.min(colW, textWidth(c.name, nameStyle));
  const roleReach = Math.max(0, ...role.map((r) => Math.min(roleW, textWidth(r, roleStyle))));
  const headW = logo ? logo.w : wordmark ? Math.min(markW, textWidth(wordmark, { font: typo.body, size: headerSize, tracking: 0.05 }) + headerSize * 1.6) : 0;
  let free: Rect | null = null;
  // Cut corners and bites would clip a drawing that was not made for them.
  const plainEdge = geo.shape === "rect";
  if (layout === "split") free = landscape ? { x: 0, y: 0, w: panel, h: H } : { x: 0, y: 0, w: W, h: panel };
  else if (layout === "figure") {
    const w = W - padX - colW - CLEAR;
    free = landscape ? { x: spec.motifSide === "left" ? 0 : W - w, y: 0, w, h: H } : { x: 0, y: 0, w: W, h: H - padY - colH - CLEAR };
  } else if (layout === "classic" && !sideBySide && !showTagline && landscape) {
    const x = padX + Math.max(nameW, roleReach, headW, widestContact) + CLEAR;
    free = { x, y: 0, w: W - x, h: H };
  } else if (layout === "stacked" && landscape && tier === "regular") {
    const x = padX + Math.max(nameW, roleReach, showTagline ? textWidth(c.tagline!, taglineStyle) : 0) + CLEAR;
    const y = headed && (logo || wordmark) ? padY + used + CLEAR : 0;
    const left = y ? 0 : padX + widestContact + CLEAR;
    free = { x: Math.max(x, left), y, w: W - Math.max(x, left), h: H - y };
  } else if (layout === "band" && landscape) {
    const x = padX + Math.max(nameW, roleReach, headW, showTagline ? textWidth(c.tagline!, taglineStyle) : 0) + CLEAR;
    free = { x, y: 0, w: W - x, h: H - panel };
  }
  // Beside a short name the drawing keeps to its half: the name must stay the larger statement.
  if (free && landscape && ["classic", "stacked", "band"].includes(layout) && free.x < W * 0.5) free = { ...free, x: W * 0.5, w: W * 0.5 };
  if (free && layout !== "split" && (!plainEdge || free.w < MIN_FREE.w * s || free.h < MIN_FREE.h * s)) free = null;

  if (spec.motif === "logo" && !giant && layout !== "split") free = null;
  // The large symbol has no room after all: the logo stands in its usual place instead.
  if (giant && !free) return { ...planFront({ ...spec, motif: undefined }, geometry), free: null };

  // Lettering counts by its height, a symbol by its bulk.
  const loud = !!logo && !hero && logo.h > nameStyle.size * (spoken ? 1.9 : 2.7);

  return {
    area: geo, layout, tier, s, padX, padY, landscape,
    name: nameStyle.size, roleSize: roleStyle.size, contactSize: contactStyle.size, headerSize,
    lead: leadText && contacts.includes(leadText) ? { text: leadText, size: leadStyle.size } : null,
    nameLines: own, role, wordmark, logo, emblem, hero, initials: ini, heroSize, markMid, badge,
    contacts, contactWidth: contactW, column: colW, vertical, panel, word, showTagline, free, broken,
    weak: loud || (contacts.length > 0 && nameStyle.size < contactStyle.size * 1.8),
    fits: fits && (layout !== "figure" || !!free),
  };
}
