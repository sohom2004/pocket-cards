/**
 * Which value a name stands for at one place of a compiled script. Short names are used over and over
 * there, each in a block of its own, so a name is only taken from a block the place stands in. A name that is
 * given its value at run time (a parameter, a part taken out of an object or a list) is known as unknown, which is
 * better than the words of some other part of the app.
 */
import type { Budget } from "./budget";
import { isWord, type JsScan } from "./js-scan";

/** Places looked at on each side of the one that asks. */
const NEAR = 200;
/** The longest list of parameters, or pattern, that is read. */
const MAX_PATTERN = 1000;

type Places = Map<string, number[]>;
const add = (to: Places, name: string, at: number) => { const list = to.get(name); if (list) list.push(at); else to.set(name, [at]); };

export class JsNames {
  /** Where each name is given a value that can be read, or declared as a function. */
  private readonly valued: Places = new Map();
  /** Where it gets its value at run time. */
  private readonly unknown: Places = new Map();
  /** Declared without a value: it belongs to that block, whatever it is given later. */
  private readonly declared: Places = new Map();
  private readonly found = new Map<string, number[]>();

  constructor(private readonly scan: JsScan, private readonly budget: Budget) {
    const { js } = scan;
    if (!budget.spend(js.length >> 1)) return;
    /** `f(a="x")`: known inside f alone. */
    const defaults = new Set<number>();
    for (const m of js.matchAll(/(?<![\w$.])([\w$]{1,40})\s?=>\s?\{|\)\s?(?:=>\s?\{?|\{)/g)) {
      if (!budget.spend(2)) return;
      const body = m.index + m[0].length;
      if (m[1]) { add(this.unknown, m[1], body); continue; }
      const open = this.opener(m.index);
      if (open < 0 || (!m[0].includes("=>") && /(?:^|[^\w$.])(?:if|for|while|switch|with)\s?$/.test(js.slice(Math.max(0, open - 8), open)))) continue;
      const params = js.slice(open + 1, m.index);
      if (m[0].endsWith("{")) for (const name of bound(params)) add(this.unknown, name, body);
      if (params.includes("=")) for (const d of params.matchAll(/[\w$]\s?=(?![=>])/g)) defaults.add(open + 1 + d.index + d[0].length);
    }
    for (const m of js.matchAll(/[}\]]\s?(?:=(?![=>])|of\b)/g)) {
      if (!budget.spend(2)) return;
      const open = this.opener(m.index);
      if (open < 0) continue;
      // `list[i]=…` gives a value to a part of something, not to a name.
      if ((isWord(js.charCodeAt(open - 1)) || /[)\].]/.test(js[open - 1] ?? "")) && !/(?:^|[^\w$.])(?:const|let|var)$/.test(js.slice(Math.max(0, open - 6), open))) continue;
      for (const name of bound(js.slice(open, m.index + 1))) add(this.unknown, name, open);
    }
    for (const m of js.matchAll(/\b(?:const|let|var)\s+(?:([\w$]{1,40})\s+(?:of|in)\b|((?:[\w$]{1,40},){0,60}[\w$]{1,40})(?=[;=]))/g)) {
      if (!budget.spend(2)) return;
      if (m[1]) add(this.unknown, m[1], m.index);
      else for (const name of m[2].split(",").slice(0, js[m.index + m[0].length] === "=" ? -1 : undefined)) add(this.declared, name, m.index);
    }
    for (const m of js.matchAll(/\bfunction\s+([\w$]{1,40})\s*(?=\()|(?<![\w$.])([\w$]{1,40})\s?=(?![=>])|\bclass\s+([\w$]{1,40})(?=\s+extends\b)/g)) {
      if (!budget.spend(2)) return;
      const at = m[2] ? m.index + m[0].length : m.index;
      if (!m[2] || !defaults.has(at)) add(this.valued, m[1] ?? m[2] ?? m[3], at);
    }
  }

  /** The bracket that the one at `i` closes, a short way back; -1 when it is not there. */
  private opener(i: number): number {
    const { js } = this.scan;
    let depth = 0;
    const stop = Math.max(0, i - MAX_PATTERN);
    let k = i;
    for (; k >= stop; k--) {
      const c = js[k];
      if (c === ")" || c === "]" || c === "}") depth++;
      else if ((c === "(" || c === "[" || c === "{") && --depth === 0) break;
    }
    this.budget.spend((i - k) >> 3);
    return k >= stop ? k : -1;
  }

  /** The closest places to `at` of a list in the order of the file, each with the block it stands in. */
  private near(all: number[] | undefined, at: number, blocks: number[]): { rank: number; places: number[] } {
    let rank = Infinity;
    let places: number[] = [];
    if (!all) return { rank, places };
    let lo = 0, hi = all.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (all[mid] < at) lo = mid + 1; else hi = mid; }
    const close = all.slice(Math.max(0, lo - NEAR), lo + NEAR).sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
    for (const p of close) {
      if (!this.budget.spend(4)) return { rank: Infinity, places: [] };
      const r = blocks.indexOf(this.scan.blockEnd(p));
      if (r < 0 || r > rank) continue;
      if (r < rank) places = [];
      rank = r;
      places.push(p);
    }
    return { rank, places };
  }

  /** Where `name`, as used at `at`, gets a value that can be read, the closest first. Empty: unknown. */
  places(name: string, at: number): number[] {
    const blocks = this.scan.blocksAround(at);
    if (!blocks.length) return [];
    const key = `${name}@${blocks[0]}`;
    const known = this.found.get(key);
    if (known) return known;
    const valued = this.near(this.valued.get(name), at, blocks);
    const hidden = this.near(this.unknown.get(name), at, blocks).rank <= valued.rank || this.near(this.declared.get(name), at, blocks).rank < valued.rank;
    const places = hidden ? [] : valued.places;
    this.found.set(key, places);
    return places;
  }
}

/** The names that a list of parameters or a pattern gives a value to: `{a:b="x",...c},[d]` → b, c, d. */
export const bound = (pattern: string): string[] => [...pattern.matchAll(/(?:^|[,{[(:]|\.\.\.)\s*([\w$]{1,40})(?=\s*(?:[,}\])=]|$))/g)].map((m) => m[1]);
