/**
 * Small CSS engine for reading a page's look without a browser: parses stylesheets (nesting,
 * @media for a desktop light-mode visitor, @layer, @property), matches selectors against the
 * tree from dom.ts and resolves custom properties. Linear parsing; matching is paid from a Budget.
 *
 * Contents (line):
 *     50  Selectors
 *    166  Parser and cascade: Styles
 */
import { Budget } from "./budget";
import type { El } from "./dom";
import { splitTop } from "./css-color";

export interface Sheet {
  css: string;
  /** Third-party library or framework file: it styles the page but says nothing about the brand. */
  lib?: boolean;
}

interface Attr { name: string; op: string; value: string }
interface Pseudo { name: string; args?: Complex[]; nth?: [number, number] }
interface Compound {
  /** Relation to the compound on the left. */
  comb: "" | " " | ">" | "+" | "~";
  tag?: string;
  id?: string;
  classes: string[];
  attrs: Attr[];
  pseudos: Pseudo[];
}
interface Complex { parts: Compound[]; pseudoEl?: string; spec: number }

export interface Rule {
  sel: Complex;
  decls: Array<[prop: string, value: string, important: boolean]>;
  layer: number;
  order: number;
  lib: boolean;
}

const VIEW = { w: 1280, h: 800 };
const MAX_RULES = 60_000;
const MAX_CSS = 6_000_000;
const MAX_SELECTOR = 700;
/** Applying one declaration costs far more time and memory than one selector test. */
const DECLARATION = 15;
const NESTED = 1;
const MAX_LOOKUPS = 300_000;

/* ------------------------------- Selectors ------------------------------- */

const IDENT = /(?:\\[0-9a-f]{1,6}\s?|\\[^\n]|[\w-]|[^\x00-\x7f])+/iy;
const unescape = (s: string) =>
  s.includes("\\") ? s.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, h?: string, c?: string) => (h ? String.fromCodePoint(Math.min(parseInt(h, 16) || 0xfffd, 0x10ffff)) : (c ?? ""))) : s;

function matchParen(s: string, i: number): number {
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") i++;
    else if (c === '"' || c === "'") {
      const e = s.indexOf(c, i + 1);
      if (e === -1) return s.length;
      i = e;
    } else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return i;
  }
  return s.length;
}

function parseNth(t: string): [number, number] | undefined {
  const s = t.replace(/\s+/g, "").toLowerCase();
  if (s === "odd") return [2, 1];
  if (s === "even") return [2, 0];
  if (/^[+-]?\d+$/.test(s)) return [0, parseInt(s, 10)];
  const m = s.match(/^([+-]?\d*)n([+-]\d+)?$/);
  if (!m) return undefined;
  return [m[1] === "" || m[1] === "+" ? 1 : m[1] === "-" ? -1 : parseInt(m[1], 10), m[2] ? parseInt(m[2], 10) : 0];
}

function parseComplex(text: string, depth = 0): Complex | null {
  const s = text.trim();
  if (!s || s.length > MAX_SELECTOR || depth > 3) return null;
  const parts: Compound[] = [];
  const blank = (comb: Compound["comb"]): Compound => ({ comb, classes: [], attrs: [], pseudos: [] });
  let cur = blank("");
  let empty = true;
  let pseudoEl: string | undefined;
  let spec = 0;
  let i = 0;
  const ident = () => {
    IDENT.lastIndex = i;
    const m = IDENT.exec(s);
    if (!m) return null;
    i = IDENT.lastIndex;
    return unescape(m[0]);
  };
  while (i < s.length) {
    const c = s[i];
    if (/[\s>+~]/.test(c)) {
      let comb: Compound["comb"] = " ";
      while (i < s.length && /[\s>+~]/.test(s[i])) {
        if (!/\s/.test(s[i])) comb = s[i] as Compound["comb"];
        i++;
      }
      if (empty && parts.length === 0) { cur.comb = ""; continue; }
      if (empty) return null;
      parts.push(cur);
      cur = blank(comb);
      empty = true;
      if (parts.length > 12) return null;
      continue;
    }
    if (pseudoEl) return null; // nothing useful follows a pseudo-element
    empty = false;
    if (c === "*") { i++; continue; }
    if (c === "." || c === "#") {
      i++;
      const n = ident();
      if (!n) return null;
      if (c === ".") { cur.classes.push(n); spec += 1000; } else { cur.id = n; spec += 1_000_000; }
      continue;
    }
    if (c === "[") {
      const e = s.indexOf("]", i);
      if (e === -1) return null;
      const m = s.slice(i + 1, e).match(/^\s*([\w:\\-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))\s*(?:[is]\s*)?)?$/i);
      if (!m) return null;
      cur.attrs.push({ name: unescape(m[1]).toLowerCase(), op: m[2] ?? "", value: m[3] ?? m[4] ?? m[5] ?? "" });
      spec += 1000;
      i = e + 1;
      continue;
    }
    if (c === ":") {
      const double = s[i + 1] === ":";
      i += double ? 2 : 1;
      const name = ident()?.toLowerCase();
      if (!name) return null;
      let arg: string | undefined;
      if (s[i] === "(") {
        const e = matchParen(s, i);
        arg = s.slice(i + 1, e);
        i = e + 1;
      }
      if (double || /^(before|after|first-line|first-letter)$/.test(name)) { pseudoEl = name; continue; }
      if (name === "is" || name === "where" || name === "not" || name === "matches" || name === "-webkit-any") {
        const args = splitTop(arg ?? "", ",").slice(0, 30).map((a) => parseComplex(a, depth + 1)).filter((x): x is Complex => !!x && !x.pseudoEl);
        cur.pseudos.push({ name: name === "not" ? "not" : "is", args });
        if (name !== "where") spec += Math.max(0, ...args.map((a) => a.spec));
      } else {
        cur.pseudos.push({ name, nth: name.startsWith("nth") ? parseNth(arg ?? "") : undefined });
        spec += 1000;
      }
      continue;
    }
    const t = ident();
    if (!t) return null;
    cur.tag = t.toLowerCase();
    spec += 1;
  }
  if (empty) return null;
  parts.push(cur);
  return { parts, pseudoEl, spec };
}

/* --------------------------------- Parser -------------------------------- */

/** Minified CSS leaves out the space in "var(--colour)var(--position)", but values put in place of var() never run together. */
const joined = (a: string, b: string) => (/[\w#%.)"']$/.test(a.slice(-1)) && /^[\w#%."'-]/.test(b) ? `${a} ${b}` : a + b);

const len = (v: string) => (/(r?em)$/.test(v) ? parseFloat(v) * 16 : parseFloat(v));

/** Does a media / container query hold for a desktop visitor in light mode? Unknown features: no. */
export function mediaMatches(query: string): boolean {
  return splitTop(query.slice(0, 2000).toLowerCase(), ",").some((q) => {
    const negated = /^\s*not\b/.test(q);
    let ok = !/(^|\s)(print|speech|tty|tv)\b/.test(q);
    for (const m of q.matchAll(/\(([^()]{1,120})\)/g)) {
      const t = m[1].trim();
      const kv = t.match(/^(min-|max-)?(?:device-)?(width|height|inline-size)\s*:\s*([\d.]+(?:px|r?em)?)$/);
      const range = t.match(/^(width|height|inline-size)\s*([<>]=?)\s*([\d.]+(?:px|r?em)?)$/);
      const flipped = t.match(/^([\d.]+(?:px|r?em)?)\s*([<>]=?)\s*(width|height|inline-size)(?:\s*([<>]=?)\s*([\d.]+(?:px|r?em)?))?$/);
      const size = (d: string) => (d === "height" ? VIEW.h : VIEW.w);
      const cmp = (a: number, op: string, b: number) => (op === "<" ? a < b : op === "<=" ? a <= b : op === ">" ? a > b : a >= b);
      let r: boolean;
      if (kv) r = kv[1] === "min-" ? size(kv[2]) >= len(kv[3]) : kv[1] === "max-" ? size(kv[2]) <= len(kv[3]) : size(kv[2]) === len(kv[3]);
      else if (range) r = cmp(size(range[1]), range[2], len(range[3]));
      else if (flipped) r = cmp(len(flipped[1]), flipped[2], size(flipped[3])) && (!flipped[4] || cmp(size(flipped[3]), flipped[4], len(flipped[5])));
      else r = /prefers-color-scheme\s*:\s*light|no-preference|hover\s*:\s*hover|pointer\s*:\s*fine|orientation\s*:\s*landscape|scripting\s*:\s*enabled|forced-colors\s*:\s*none|color-gamut\s*:\s*srgb|^color$|prefers-reduced-transparency\s*:\s*no/.test(t);
      if (/not\s*$/.test(q.slice(Math.max(0, m.index - 6), m.index)) && !negated) r = !r;
      ok &&= r;
    }
    return negated ? !ok : ok;
  });
}

export class Styles {
  readonly rules: Rule[] = [];
  /** @property initial values. */
  readonly initial = new Map<string, string>();
  /** Families the page really ships (@font-face), lower-case. */
  readonly faces = new Set<string>();
  private readonly byKey = new Map<string, Rule[]>();
  private readonly layers = new Map<string, number>();
  private lookups = 0;
  private readonly styleCache = new Map<El, Map<string, Map<string, string>>>();
  private readonly varCache = new Map<El, Record<string, string>>();

  constructor(sheets: Sheet[], readonly budget = new Budget()) {
    let room = MAX_CSS;
    for (const s of sheets) {
      if (room <= 0) break;
      const css = s.css.slice(0, room);
      room -= css.length;
      this.parse(css, !!s.lib);
    }
  }

  private layerIndex(name: string): number {
    let i = this.layers.get(name);
    if (i === undefined) this.layers.set(name, (i = this.layers.size));
    return i;
  }

  /** One pass over the text; `ctx` holds the enclosing blocks. */
  private parse(css: string, lib: boolean): void {
    interface Ctx { kind: "group" | "rule" | "face" | "property" | "skip"; sels: string[]; decls: Rule["decls"]; layer: number; name?: string }
    const TOP: Ctx = { kind: "group", sels: [], decls: [], layer: Infinity };
    const stack: Ctx[] = [TOP];
    let cur = TOP;
    let buf = "";
    let from = 0; // start of the pending run of text in css
    const n = css.length;
    let urlsClose = true; // no use looking for the end of url( again once there is none
    const flush = (to: number) => { if (to > from && buf.length < 60_000) buf += css.slice(from, to); };

    const decl = () => {
      const text = buf.trim();
      buf = "";
      if (!text) return;
      if (text[0] === "@") {
        const m = text.match(/^@layer\s+([^{]{1,2000})$/i);
        if (m) for (const l of m[1].split(",")) this.layerIndex(l.trim());
        return;
      }
      if (cur.kind === "group" || cur.kind === "skip") return;
      const c = text.indexOf(":");
      if (c < 1) return;
      let prop = text.slice(0, c).trim();
      if (!prop.startsWith("--")) prop = prop.toLowerCase();
      let value = text.slice(c + 1).trim();
      const important = /!\s*important$/i.test(value.slice(-14));
      if (important) value = value.replace(/!\s*important$/i, "").trim();
      this.budget.spend(1 + (value.length >> 6));
      if (value.length <= 20_000 && cur.decls.length < 4000) cur.decls.push([prop, value, important]);
    };
    const emit = (c: Ctx) => {
      if (!c.decls.length) return;
      if (c.kind === "face") {
        const f = c.decls.find(([p]) => p === "font-family")?.[1];
        if (f) this.faces.add(f.replace(/^['"]|['"]$/g, "").toLowerCase());
      } else if (c.kind === "property") {
        const v = c.decls.find(([p]) => p === "initial-value")?.[1];
        if (v && c.name) this.initial.set(c.name, v);
      } else if (c.kind === "rule") {
        for (const text of c.sels) this.add(text, c.decls, c.layer, lib);
      }
    };
    const open = () => {
      const head = buf.trim();
      buf = "";
      this.budget.spend(4 + (head.length >> 3));
      let next: Ctx;
      const at = head[0] === "@" ? (head.match(/^@([\w-]+)\s*([\s\S]*)$/)?.slice(1) ?? ["", ""]) : null;
      if (cur.kind === "skip" || stack.length > 24) next = { ...cur, kind: "skip", decls: [] };
      else if (at) {
        const name = at[0].toLowerCase();
        const keep = (ok: boolean): Ctx => (ok ? { kind: cur.kind === "rule" ? "rule" : "group", sels: cur.sels, decls: [], layer: cur.layer } : { ...cur, kind: "skip", decls: [] });
        if (name === "media" || name === "container") next = keep(mediaMatches(at[1]));
        else if (name === "supports") next = keep(!/\bnot\b/i.test(at[1]));
        else if (name === "layer") next = { ...keep(true), layer: this.layerIndex(at[1].trim() || `anonymous ${this.layers.size}`) };
        else if (name === "font-face") next = { kind: "face", sels: [], decls: [], layer: 0 };
        else if (name === "property") next = { kind: "property", sels: [], decls: [], layer: 0, name: at[1].trim() };
        else if (name === "scope" || name === "starting-style") next = keep(name === "scope");
        else next = { ...cur, kind: "skip", decls: [] };
      } else {
        const own = splitTop(head.slice(0, 20_000), ",").slice(0, 400);
        let sels = own;
        if (cur.kind === "rule") {
          sels = [];
          for (const o of own) for (const p of cur.sels) {
            if (sels.length >= 60) break;
            const parent = cur.sels.length > 1 || /[\s>+~]/.test(p) ? `:is(${p})` : p;
            const uses = o.length > MAX_SELECTOR ? 0 : o.split("&").length - 1;
            // Measured before it is built: each level of "&&&" multiplies the length of the one above.
            const length = uses ? o.length + uses * (parent.length - 1) : p.length + 1 + o.length;
            if (!this.budget.spend(2 + (length >> 5))) break;
            if (length <= MAX_SELECTOR) sels.push(uses ? o.replaceAll("&", parent) : `${p} ${o}`);
          }
        }
        next = { kind: "rule", sels, decls: [], layer: cur.layer };
      }
      stack.push(next);
      cur = next;
    };

    for (let i = 0; i < n && this.rules.length < MAX_RULES && !this.budget.spent; i++) {
      const c = css.charCodeAt(i);
      if (c === 92) i++; // backslash
      else if (c === 47 && css.charCodeAt(i + 1) === 42) {
        flush(i);
        const e = css.indexOf("*/", i + 2);
        i = e === -1 ? n : e + 1;
        from = i + 1;
      } else if (c === 34 || c === 39) {
        const q = c;
        let k = i + 1;
        while (k < n && css.charCodeAt(k) !== q && css.charCodeAt(k) !== 10) k += css.charCodeAt(k) === 92 ? 2 : 1;
        i = k;
      } else if (c === 40 && /url$/i.test(css.slice(Math.max(0, i - 3), i)) && !/^\s*["']/.test(css.slice(i + 1, i + 6))) {
        const e = urlsClose ? css.indexOf(")", i) : -1; // unquoted url(): may hold ; and //
        if (e !== -1) i = e;
        else urlsClose = false;
      } else if (c === 59) { flush(i); from = i + 1; decl(); }
      else if (c === 123) { flush(i); from = i + 1; open(); }
      else if (c === 125) {
        flush(i);
        from = i + 1;
        decl();
        if (stack.length > 1) {
          emit(stack.pop()!);
          cur = stack[stack.length - 1];
        }
      }
    }
    // A stylesheet cut off by the size cap still counts up to where it stops.
    while (stack.length > 1) emit(stack.pop()!);
  }

  private add(text: string, decls: Rule["decls"], layer: number, lib: boolean): void {
    if (!this.budget.spend(10 + Math.min(text.length, MAX_SELECTOR))) return;
    const sel = parseComplex(text);
    if (!sel || (sel.pseudoEl && !/^(before|after)$/.test(sel.pseudoEl))) return;
    const rule: Rule = { sel, decls, layer, order: this.rules.length, lib };
    this.rules.push(rule);
    const last = sel.parts[sel.parts.length - 1];
    const key = last.id ? `#${last.id}` : last.classes.length ? `.${last.classes[last.classes.length - 1]}` : (last.tag ?? "*");
    const list = this.byKey.get(key);
    if (list) list.push(rule);
    else this.byKey.set(key, [rule]);
  }

  /* -------------------------------- Matching ------------------------------- */

  private compound(c: Compound, el: El): boolean {
    if (!this.budget.spend(1)) return false;
    if (c.tag && c.tag !== el.tag) return false;
    if (c.id && c.id !== el.attrs.id) return false;
    if (c.classes.length) {
      if (el.classes.length > 8) this.budget.spend((c.classes.length * el.classes.length) >> 4);
      for (const k of c.classes) if (!el.classes.includes(k)) return false;
    }
    for (const a of c.attrs) {
      const v = el.attrs[a.name];
      if (v === undefined) return false;
      const w = a.value;
      this.budget.spend(v.length >> (a.op === "~=" ? 2 : 6));
      if (a.op === "=" ? v !== w : a.op === "~=" ? !v.split(/\s+/).includes(w) : a.op === "|=" ? v !== w && !v.startsWith(`${w}-`) : a.op === "^=" ? !w || !v.startsWith(w) : a.op === "$=" ? !w || !v.endsWith(w) : a.op === "*=" ? !w || !v.includes(w) : false) return false;
    }
    for (const p of c.pseudos) if (!this.pseudo(p, el)) return false;
    return true;
  }

  private pseudo(p: Pseudo, el: El): boolean {
    // Selectors inside selectors cost several times what a plain comparison does.
    if (p.args && !this.budget.spend(NESTED * p.args.length)) return false;
    if (p.name === "is") return p.args!.some((a) => this.matches(a, el));
    if (p.name === "not") return !p.args!.some((a) => this.matches(a, el));
    if (p.name === "root") return el.tag === "html";
    if (p.name === "link" || p.name === "any-link") return el.tag === "a" && "href" in el.attrs;
    if (p.name === "enabled") return !("disabled" in el.attrs);
    const sib = el.parent?.children ?? [el];
    if (sib.length > 400 || !this.budget.spend(sib.length >> 2)) return false;
    const type = p.name.endsWith("-of-type");
    const same = type ? sib.filter((s) => s.tag === el.tag) : sib;
    const at = same.indexOf(el) + 1;
    if (p.name.startsWith("first-")) return at === 1;
    if (p.name.startsWith("last-")) return at === same.length;
    if (p.name.startsWith("only-")) return same.length === 1;
    if (p.nth) {
      const pos = p.name.startsWith("nth-last") ? same.length - at + 1 : at;
      const [a, b] = p.nth;
      return a === 0 ? pos === b : (pos - b) / a >= 0 && (pos - b) % a === 0;
    }
    return false; // :hover, :focus, :has() and friends: not the resting state
  }

  private matches(sel: Complex, el: El, i = sel.parts.length - 1): boolean {
    if (this.budget.spent) return false;
    if (!this.compound(sel.parts[i], el)) return false;
    if (i === 0) return true;
    const comb = sel.parts[i].comb;
    if (comb === ">") return !!el.parent && this.matches(sel, el.parent, i - 1);
    if (comb === " ") {
      for (let p = el.parent; p; p = p.parent) if (this.matches(sel, p, i - 1)) return true;
      return false;
    }
    const sib = el.parent?.children;
    this.budget.spend((sib?.length ?? 0) >> 6);
    const at = sib?.indexOf(el) ?? 0;
    if (!sib || at < 1) return false;
    if (comb === "+") return this.matches(sel, sib[at - 1], i - 1);
    for (let k = at - 1; k >= 0 && k > at - 60; k--) if (this.matches(sel, sib[k], i - 1)) return true;
    return false;
  }

  /** Rules for an element (or its ::before / ::after), weakest first. */
  private rulesFor(el: El, pseudo: string): Rule[] {
    const out: Rule[] = [];
    const take = (key: string) => {
      const list = this.byKey.get(key);
      if (!list || !this.budget.spend(list.length >> 3)) return;
      for (const r of list) if ((r.sel.pseudoEl ?? "") === pseudo && this.matches(r.sel, el)) out.push(r);
    };
    take("*");
    take(el.tag);
    if (el.attrs.id) take(`#${el.attrs.id}`);
    for (const c of new Set(el.classes)) take(`.${c}`);
    return out.sort((a, b) => (a.layer === b.layer ? a.sel.spec - b.sel.spec || a.order - b.order : a.layer < b.layer ? -1 : 1));
  }

  /** Winning declarations written for this element itself (nothing inherited, var() unresolved). */
  declared(el: El, pseudo = ""): Map<string, string> {
    let per = this.styleCache.get(el);
    if (!per) this.styleCache.set(el, (per = new Map()));
    const hit = per.get(pseudo);
    if (hit) return hit;
    const out = new Map<string, string>();
    const set = (prop: string, value: string) => {
      if (prop === "background") for (const k of ["background-color", "background-image", "background-size", "background-position"]) out.delete(k);
      if (prop === "font") out.delete("font-family");
      out.delete(prop); // keep insertion order = cascade order
      out.set(prop, value);
    };
    // Old-style HTML colours are the weakest declarations.
    if (!pseudo && el.attrs.bgcolor) set("background-color", el.attrs.bgcolor);
    if (!pseudo && (el.tag === "body" ? el.attrs.text : el.tag === "font" ? el.attrs.color : "")) set("color", el.attrs.text ?? el.attrs.color);
    const rules = this.rulesFor(el, pseudo).filter((r) => this.budget.spend(r.decls.length * DECLARATION));
    for (const r of rules) for (const [p, v, imp] of r.decls) if (!imp) set(p, v);
    if (!pseudo && el.attrs.style && this.budget.spend(el.attrs.style.length >> 1)) {
      for (const d of splitTop(el.attrs.style, ";")) {
        const c = d.indexOf(":");
        if (c > 0) set(d.slice(0, c).trim().startsWith("--") ? d.slice(0, c).trim() : d.slice(0, c).trim().toLowerCase(), d.slice(c + 1).replace(/!\s*important\s*$/i, "").trim());
      }
    }
    for (const r of rules) for (const [p, v, imp] of r.decls) if (imp) set(p, v);
    per.set(pseudo, out);
    return out;
  }

  /** Custom properties visible to an element. */
  vars(el: El, pseudo = ""): Record<string, string> {
    if (!pseudo) {
      const hit = this.varCache.get(el);
      if (hit) return hit;
    }
    const above = pseudo ? this.vars(el) : el.parent ? this.vars(el.parent) : (Object.create(null) as Record<string, string>);
    const own: Array<[string, string]> = [];
    for (const [k, v] of this.declared(el, pseudo)) if (k.startsWith("--")) own.push([k, v]);
    let scope = above;
    if (own.length) {
      scope = Object.create(above) as Record<string, string>;
      for (const [k, v] of own) scope[k] = v === "initial" ? "" : v === "inherit" || v === "unset" ? (above[k] ?? "") : v;
      for (const [k, v] of own) if (v.includes("var(")) scope[k] = this.resolve(v, scope);
    }
    if (!pseudo) this.varCache.set(el, scope);
    return scope;
  }

  /** Replace var() references. Output length and depth are capped (custom properties can nest exponentially). */
  resolve(value: string, scope: Record<string, string>, depth = 0): string {
    if (!value.includes("var(")) return value;
    if (depth > 12 || this.lookups++ > MAX_LOOKUPS || !this.budget.spend(2 + (value.length >> 2))) return "";
    let out = "";
    let i = 0;
    while (i < value.length && out.length < 12_000) {
      const at = value.indexOf("var(", i);
      if (at === -1) { out = joined(out, value.slice(i)); break; }
      out = joined(out, value.slice(i, at));
      const end = matchParen(value, at + 3);
      const inner = value.slice(at + 4, end);
      const comma = inner.indexOf(",");
      const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
      const raw = scope[name] || this.initial.get(name);
      const next = raw || (comma === -1 ? "" : inner.slice(comma + 1).trim());
      out = joined(out, this.resolve(next, scope, depth + 1));
      i = end + 1;
    }
    // "--b:var(--a)var(--a)" doubles at each step, and every element keeps what its own variables come to.
    if (out.length > 500) this.budget.spend(out.length >> 2);
    return out.slice(0, 12_000);
  }

  /** Resolved value of a property declared on this element, or undefined. */
  get(el: El, prop: string, pseudo = ""): string | undefined {
    const v = this.declared(el, pseudo).get(prop);
    // Callers read the value character by character, several times.
    if (v !== undefined && v.length > 200 && !this.budget.spend(v.length >> 1)) return undefined;
    return v === undefined ? undefined : this.resolve(v, this.vars(el, pseudo)).trim() || undefined;
  }

  /** Like get(), but looks up the tree for inherited properties (color, font-family). */
  inherited(el: El, prop: string): string | undefined {
    for (let p: El | null = el; p; p = p.parent) {
      const v = this.get(p, prop);
      if (v && !/^(inherit|unset|initial|revert|revert-layer|currentcolor)$/i.test(v)) return v;
    }
    return undefined;
  }
}
