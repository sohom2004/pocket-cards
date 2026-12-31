/**
 * Did the person or their website really write this? A model's words are not to be trusted (it also
 * reads the website), so every fact it hands back is looked up in the corpus: all of the person's
 * input and the site's text.
 */
import { profileLink } from "./socials";

/** One spelling for every way to type the same letters: full-width, accents apart from their letter, Turkish İ and ı. */
const fold = (t: string) => t.normalize("NFKC").toLowerCase().replace(/i\u0307|ı/g, "i").replace(/\s+/g, " ").trim();

/** The text the lookups below work on. "www." goes, as people leave it out or put it in at will. */
export const corpusOf = (parts: string[]) => fold(parts.join(" | ")).replace(/(?<![\p{L}\p{N}.])www\./gu, "");

const IN_WORD = /[\p{L}\p{N}@_%+-]/u;
const LETTER = /[\p{L}\p{N}]/u;

/** Is exactly this text there, not merely as a part of a longer word, number or address? */
export function said(text: string, corpus: string): boolean {
  const t = fold(text), address = /^\S+\.\S+$/.test(t);
  if (!t) return false;
  for (let i = corpus.indexOf(t); i >= 0; i = corpus.indexOf(t, i + 1)) {
    const end = i + t.length, before = corpus[i - 1] ?? " ", after = corpus[end] ?? " ", more = LETTER.test(corpus[end + 1] ?? " ");
    if (IN_WORD.test(before) || IN_WORD.test(after)) continue;
    if (before === "." && LETTER.test(corpus[i - 2] ?? " ")) continue;
    // "acme.co" is not what "acme.co.uk" says, nor "acme.test/a" what "acme.test/a/b" does.
    if (address && more && (after === "." || (after === "/" && t.includes("/")))) continue;
    return true;
  }
  return false;
}

/** An address without protocol, "www." and a slash at its end. */
export const bareUrl = (url: string) => url.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");

/** Other ways to write a network's name. */
const ALIASES: Record<string, string> = { instagram: "instagram|insta|ig", facebook: "facebook|fb", x: "x|twitter", linkedin: "linked-?in", youtube: "youtube|yt", tiktok: "tik-?tok" };

/** Is this profile there: as a link, as "instagram: name", or as "@name" where the network is named too? */
export function saidProfile(url: string, corpus: string): boolean {
  const link = profileLink(url);
  // A model may pick up any link on the page; only the person can put a post or a video on a card.
  if (!link) return false;
  if (said(bareUrl(url), corpus)) return true;
  const handle = fold(bareUrl(link.url).split("/").pop()!.replace(/^@/, ""));
  if (handle.length < 3 || fold(bareUrl(url)) !== fold(bareUrl(link.url))) return false;
  const network = `(?<![\\p{L}\\p{N}.])(?:${ALIASES[link.platform] ?? link.platform})`;
  const name = handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}_-]|\\.[\\p{L}\\p{N}])";
  if (new RegExp(`${network}\\s*[:=]\\s*@?${name}`, "u").test(corpus)) return true;
  return new RegExp(`${network}(?![\\p{L}\\p{N}.])`, "u").test(corpus) && new RegExp(`(?<![\\p{L}\\p{N}._-])@${name}`, "u").test(corpus);
}

/** A phone number's digits, without the "(0)" of "+44 (0)20"; `abroad` when it states its country. */
function dial(text: string): { digits: string; abroad: boolean } {
  const t = text.trim().replace(/^\(\s*\+/, "+"), abroad = /^(\+|00)/.test(t);
  const digits = (abroad ? t.replace(/\(\s*0\s*\)/, "") : t).replace(/\D/g, "");
  return { digits: abroad && t.startsWith("00") ? digits.slice(2) : digits, abroad };
}

/** The same line: only the country code or a leading 0 may differ. */
function sameLine(a: string, b: string): boolean {
  const [x, y] = [dial(a), dial(b)].sort((p, q) => Number(p.abroad) - Number(q.abroad));
  if (Math.min(x.digits.length, y.digits.length) < 7) return false;
  // Without a plus only a long number states its country: "1987 4500" is no "+1 987 4500".
  if (x.digits === y.digits) return x.abroad === y.abroad || x.digits.length >= 10;
  const local = x.digits.replace(/^0/, "");
  // "+44 020 …" is a common slip for "+44 20 …".
  if (x.abroad) return [[x, y], [y, x]].some(([p, q]) => p.digits.length === q.digits.length + 1 && [1, 2, 3].some((k) => p.digits[k] === "0" && p.digits.slice(0, k) + p.digits.slice(k + 1) === q.digits));
  if (!y.abroad) return local === y.digits.replace(/^0/, "") || [[x, y], [y, x]].some(([p, q]) => p.digits.length === 10 && q.digits === `1${p.digits}`);
  return y.digits.endsWith(local) && /^[1-9]\d{0,2}0?$/.test(y.digits.slice(0, -local.length));
}

/** Numbers that are no telephone number, wherever they stand: prices, dates, years, opening hours. Repeats are bounded, as the text can be a whole website. */
const YEAR = "(?:19|20)\\d\\d";
const TIME = "(?:[01]?\\d|2[0-4])(?:\\.[0-5]\\d)?";
const ALONE = "(?<![\\d./+-])";
const LAST = "(?![\\d./-]{0,20}\\d)";
const MONEY = "[$€£₹¥]|\\b(?:rs|inr|usd|eur|gbp|chf)\\b\\.?";
const COINS = "[$€£₹¥]|(?:usd|eur|gbp|inr|chf|euros?|dollars?|pounds?|rupees?)\\b";
const NO_PHONE = [
  `(?:${MONEY})\\s*\\d+(?:[.,]\\d+)*`, `\\d[\\d\\s.,–-]{0,40}(?=\\s?(?:${COINS}))`,
  `${ALONE}(?:\\d{1,2}([./-])\\d{1,2}\\1(?:${YEAR}|\\d\\d)|${YEAR}([./-])\\d{1,2}\\2\\d{1,2})${LAST}`,
  `${ALONE}${YEAR}\\s*[/–-]\\s*(?:${YEAR}|\\d\\d)${LAST}`, `${ALONE}${YEAR}(?:\\s+${YEAR})+${LAST}`, `(?:since|in|est|estd|established|from|until|till|founded|open|opened|©)\\.?\\s+${YEAR}${LAST}`,
  `${ALONE}${TIME}\\s*[–-]\\s*${TIME}${LAST}`, `${ALONE}(?:[01]?\\d|2[0-4])\\.[0-5]\\d${LAST}`, "\\b24\\s*(?:/\\s*7|-?\\s*h(?:(?:ou)?rs?)?)\\b",
  "\\biban\\W{0,4}[a-z]{2}\\d{2}(?:\\s?[a-z\\d]{4}){2,7}(?:\\s?\\d{1,3}(?!\\d))?",
  // Bank cards and article numbers: 13 to 16 digits, in one piece or in a card's groups.
  "(?<![\\d+]|\\+\\s)(?!00)\\d{13,16}(?!\\d)", "(?<![\\d+(]|\\d[\\s.-])[1-9]\\d{3}(?:[ -]\\d{4}[ -]\\d{4}[ -]\\d{1,4}|[ -]\\d{6}[ -]\\d{5})(?!\\d)",
].map((x) => new RegExp(x, "gu"));
/** "Card 4111 …", but not "I need a business card 98300 11223". */
const CARD_NUMBER = /(?<!\p{L}|(?<!\p{L})(?:business|visiting|name|new|a|my|the)\s)card[\s:#]*$/u;
/** What stands right before a telephone number, and before a number of another kind. */
const CALL = /(?:(?<!\p{L})(?:tel|telephone|telefon|teléfono|téléphone|phone|mob|mobile|mobil|cell|handy|call|ring|whatsapp|text|contact|ph|dial|reach|my (?:no|nr|number))|[☎📞📱])[^\p{L}\d]*(?:(?:no|nr|number|us|me|on|at|or|office|now|is)[^\p{L}\d]*){0,3}$/u;
const OTHER_NUMBER = /(?<!\p{L})(?:fax|steuernummer|idnr|ustidnr|pan|hrb|ean|no|nr|number|reg|registration|vat|gst|gstin|abn|licen[cs]e|id|order|invoice|siret|siren|pin|pincode|zip|iban|account|ref|isbn)[^\p{L}\d]*$/u;

/**
 * This phone number as the text has it, however the model spaced it; undefined when it is not there.
 * A country code nobody wrote is not printed. Each number of the text is compared on its own.
 */
export function phoneIn(phone: string, corpus: string): string | undefined {
  const [core, extension] = phone.split(/\s*,?\s*\b(?=(?:ext|extension|x)\.?\s*\d{1,5}$)/i);
  if (!/^[+\d\s().\/–-]+$/.test(core) || (extension && !said(phone, corpus))) return undefined;
  const text = NO_PHONE.reduce((t, re) => t.replace(re, ";"), corpus), wanted = dial(core);
  let found: string | undefined;
  for (const { 0: run, index } of text.matchAll(/(?<![\p{L}\p{N}])[+(]{0,3}\d(?:[\d\s().\/–-]*\d)?/gu)) {
    const before = text.slice(Math.max(0, index - 40), index), called = CALL.test(before);
    if (!called && (OTHER_NUMBER.test(before) || CARD_NUMBER.test(before))) continue;
    const field = /(?:^|\|\s*)$/.test(before) && /^\s*(?:\||$)/.test(text.slice(index + run.length));
    // Another number may stand right beside it ("020 7946 0958 12 rooms"), so it may end at any gap, and start later where a number clearly does.
    const groups = [...run.matchAll(/[+(]{0,3}\d+\)?/g)].map((g) => ({ from: g.index, to: g.index + g[0].length })).slice(0, 12);
    for (const { from } of groups) {
      const marked = /^(?:[+(]*0|\(?\+)/.test(run.slice(from));
      if (from !== groups[0].from && !marked) continue;
      for (const { to } of groups) {
        const written = run.slice(from, to), number = dial(written);
        if (to <= from || !sameLine(core, written)) continue;
        // Without its country no number is this long.
        if (!number.abroad && number.digits.length > 12) continue;
        // A short number that nothing marks as one may count anything.
        if (!called && !field && number.digits.length < (marked ? 8 : 10)) continue;
        if (number.digits === wanted.digits && number.abroad === wanted.abroad) return phone;
        found ??= written.split("(").length === written.split(")").length ? written : written.replace(/[()]/g, "");
      }
    }
  }
  return found;
}

/* ---------------------------------- titles --------------------------------- */

const set = (words: string) => new Set(words.split(" "));
/** Said of what somebody is not, or no longer: then the title is refused wherever else it stands. */
const DENIED = set("not no nor neither never non without cannot dont isnt arent wasnt cant former formerly ex kein keine keinen nicht pas нет не");
const DENIED_PAIR = /^(?:(?:isn|aren|wasn|don|can|ain) t|used to)$/;
/** "No-nonsense plumber", "non-profit director" deny nothing. */
const HARMLESS = /^(?:non? (?:nonsense|profit|frill|frills|fus|fuss|1)|not (?:for profit|just|only))/;
/** Said of a wish, a study or a vacancy; what follows is no evidence until the sentence starts anew. */
const WISHED = set("studying study learning become becoming want wants wanted wanting hope hopes hoping wish wishing dream dreams dreaming aspire aspires plan planning looking seeking searching hire hires hiring hired recruiting recruit need needs needed was were previously once suche sucht estudio busco cherche almost nearly if apply applying soon quit quits quitting resigned");
const WISHED_PAIR = /^(?:training (?:to|as|for|in)|(?:will|would|could|might|shall) be|play(?:s|ed|ing)? (?:a|an|as)|dress(?:es|ed|ing)? (?:up|as))$/;
/** "I need a card for a yoga teacher" wishes for the card; the teacher is the person. */
const CARD_FOR = /^card(?: for an?\b| ,| as\b| with\b| in\b|$)/;
/** What follows is somebody else: "software for dentists", "ask your doctor". */
const OTHERS = set("for with to from by about like than under via against versus of my your our his her their its whose ask see call find consult visit meet help helps helping serve serves serving support supporting teach teaches train trains you für mit bei para con pour avec chez для с");
const POSSESSIVE = set("my our his her their its your");
/** "My job is …" speaks of the person after all, "my wife is …" does not. */
const OWN_WORK = set("name job role title work profession trade position occupation");
/** A rank changes the title it stands before, up to the next comma or "and". */
const RANKS = set("vice assistant deputy associate junior jr aspiring future trainee student apprentice intern acting interim retired wannabe budding amateur hobby self fake honorary sub under pro unlicensed unqualified unregistered");
/** And these change the one they follow. */
const FOLLOWS = set("s assistant trainee student intern apprentice secretary helper receptionist deputy wannabe fan wife husband son daughter supply supplies equipment wanted needed recommended approved joke jokes");
const FOLLOWS_PAIR = /^(?:in training|to be)$/;
/** "Dr. Meier, dentist, is my client": the words after the title tell whose it is. */
const isTheirs = (rest: string[]) => {
  const [verb, whose, what] = rest[0] === "," ? rest.slice(1) : rest;
  return /^(?:is|are|was|were)$/.test(verb ?? "") && POSSESSIVE.has(whose) && !OWN_WORK.has(what);
};
/** The sentence starts anew. */
const ANEW = set("i we now but currently today");

/** The only words that count as one whether they are joined or not. Any other pair could hide a different word. */
const COMPOUNDS = set("cofounder coowner codirector cochair cohost coauthor coceo copresident fullstack frontend backend freelance webdesigner webdeveloper copywriter copyeditor bookkeeper bookseller caretaker handyman housekeeper groundskeeper filmmaker dressmaker shoemaker watchmaker winemaker goldsmith silversmith blacksmith dogwalker babysitter photojournalist healthcare childcare");
const single = (w: string) => (w.length < 5 ? w : w.replace(/ies$/, "y").replace(/(ch|sh|x|ss)es$/, "$1").replace(/([^s])s$/, "$1"));

/** Lowercase words as they stand; a comma, slash or dash is ",", "&" is "and". */
function tokens(text: string): string[] {
  const list = text.match(/[\p{L}\p{M}\p{N}]+|[,&+/|–—:()]|(?<=\s)-(?=\s)/gu) ?? [], out: string[] = [];
  for (const raw of list) {
    const w = raw === "&" || raw === "+" ? "and" : /^[\p{L}\p{N}]/u.test(raw) ? raw : ",", last = out.at(-1);
    if (last && COMPOUNDS.has(single(last + w))) out[out.length - 1] = last + w;
    else if (w === "," && last === ",") continue;
    else out.push(w);
  }
  return out;
}
/** Founder & CEO, "founder and CEO" and "founder, CEO" are the same title. */
const same = (a: string, b: string) => a === b || single(a) === single(b) || ([a, b].every((x) => x === "and" || x === ","));

/** Scripts written without spaces, where words cannot be told apart: only what stands right beside the title counts. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const UNSPACED_DENIED = [/(?:不|非|没|沒|無|ไม่)[^\s]{0,6}$/u, /^(?:では|じゃ|で)(?:な|あり?ませ)/u];
const UNSPACED_OTHER = [/(?:副|元|前|准|準|助理|助手|見習い|实习|實習|想当|想當|想成为|想成為|找|招聘|招|รอง|ผู้ช่วย|อดีต|อยากเป็น|กำลังหา)$/u, /^(?:の)?(?:助理|助手|秘书|秘書|学生|學生|見習い|志望|になりたい|を目指|募集|を募集|を探|ฝึกหัด)/u];

/** Is this job title there as a phrase of its own, about the person, and nowhere denied? In doubt it is not. */
export function saidTitle(title: string, corpus: string): boolean {
  const phrase = fold(title), wanted = tokens(phrase);
  let found = false;
  if (!wanted.some((w) => w !== "," && w !== "and")) return false;
  // Sentences; the full stop of "Dr." or "Sr." ends none.
  for (const sentence of corpus.split(/[!?;|。]|(?<!(?<![\p{L}\p{N}])\p{L}{1,3})\.(?=\s|$)/u)) {
    if (UNSPACED.test(phrase)) {
      for (const clause of sentence.split(/[,、]/)) for (let i = clause.indexOf(phrase); i >= 0; i = clause.indexOf(phrase, i + 1)) {
        const before = clause.slice(0, i), after = clause.slice(i + phrase.length);
        if (UNSPACED_DENIED[0].test(before) || UNSPACED_DENIED[1].test(after)) return false;
        if (!UNSPACED_OTHER[0].test(before) && !UNSPACED_OTHER[1].test(after)) found = true;
      }
      continue;
    }
    const list = tokens(sentence);
    let denied = false, wished = false, others = false, rank = false, cardBefore = false, last = "";
    for (const [i, w] of list.entries()) {
      const next = `${w} ${list[i + 1] ?? ""}`, comma = list[i - 1] === ",";
      if (w === "but" || w === "now" || (comma && ANEW.has(w)) || (i === 0 && w === "i")) denied = wished = others = rank = false;
      if (w === "," || w === "as" || w === "am" || (w === "is" && (!POSSESSIVE.has(last) || OWN_WORK.has(list[i - 1])))) { others = false; last = ""; }
      if (w === "," || w === "and") rank = false;
      if (w === "and" && last === "of") others = false;
      if (wanted.every((x, k) => list[i + k] !== undefined && same(x, list[i + k]))) {
        const rest = list.slice(i + wanted.length, i + wanted.length + 4), after = rest[0] ?? "";
        if (denied) return false;
        if (!wished && !others && !rank && !FOLLOWS.has(after) && !FOLLOWS_PAIR.test(`${after} ${rest[1] ?? ""}`) && !isTheirs(rest)) found = true;
      }
      if ((DENIED.has(w) || DENIED_PAIR.test(next)) && !HARMLESS.test(list.slice(i, i + 3).join(" "))) denied = true;
      if (WISHED.has(w) || WISHED_PAIR.test(next)) wished = true;
      const forCard = CARD_FOR.test(list.slice(i, i + 3).join(" "));
      if (forCard) wished = others = false;
      if (OTHERS.has(w) && !(w === "for" && cardBefore)) { others = true; last = w; }
      if (RANKS.has(w)) rank = true;
      cardBefore = forCard;
    }
  }
  return found;
}
