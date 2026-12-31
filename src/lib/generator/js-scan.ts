/**
 * Reading a site's compiled script as text: where strings, templates and brackets end, and which block a
 * position stands in. The site decides how long every scan is, so each one pays the Budget, and once that is
 * spent every scan ends at once ("to the end of the file"). Nothing is run.
 */
import type { Budget } from "./budget";

/** A piece of the code. */
export interface Span { a: number; b: number }

export const isWord = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;

/** Characters read between two payments, and what they cost. */
const STRETCH = 1024;
const PRICE = 128;
const PIECE = 4;
/** Templates inside templates. Each level is a call, and a site must not be able to use up the stack. */
const MAX_NESTED = 100;
/** Every so many characters a position is remembered with the block it stands in. */
const MARK = 32;
/** After these words a "/" starts a regular expression; after any other word it divides. */
const BEFORE_REGEX = /(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw|else|do|instanceof|new|await|yield)$/;

export class JsScan {
  private read = 0;
  private nested = 0;
  /** For positions that were passed: 1 + where their block ends. 0 = not known yet. */
  private ends?: Int32Array;

  constructor(readonly js: string, private readonly budget: Budget) {}

  /** Pays for one more character. False: the budget is spent. */
  private step(): boolean {
    return ++this.read % STRETCH ? !this.budget.spent : this.budget.spend(PRICE);
  }

  private startsRegex(i: number): boolean {
    const { js } = this;
    let k = i - 1;
    while (k >= 0 && i - k < 10 && (js[k] === " " || js[k] === "\n")) k--;
    if (k < 0 || /[(,=:[!&|?{};\n]/.test(js[k])) return true;
    return js[k] === ">" ? js[k - 1] === "=" : BEFORE_REGEX.test(js.slice(Math.max(0, k - 11), k + 1));
  }

  /** Position after the string, template, comment or regular expression that starts at `i`; `i` itself when none does. */
  afterLiteral(i: number): number {
    const { js } = this;
    const q = js[i];
    if (q === '"' || q === "'") {
      for (let k = i + 1; k < js.length; k++) {
        if (!this.step()) break;
        if (js[k] === "\\") k++;
        else if (js[k] === q || js[k] === "\n") return k + 1;
      }
      return js.length;
    }
    if (q === "`") {
      for (let k = i + 1; k < js.length; k++) {
        if (!this.step()) break;
        if (js[k] === "\\") k++;
        else if (js[k] === "`") return k + 1;
        else if (js[k] === "$" && js[k + 1] === "{") k = this.closing(k + 1);
      }
      return js.length;
    }
    if (q !== "/") return i;
    if (js[i + 1] === "*" || (js[i + 1] === "/" && /[\s;{}(),]|^$/.test(js[i - 1] ?? ""))) {
      const last = js[i + 1] === "*" ? "/" : "\n";
      for (let k = i + 2; k < js.length; k++) {
        if (!this.step()) break;
        if (js[k] === last && (last === "\n" || (js[k - 1] === "*" && k > i + 2))) return k + 1;
      }
      return js.length;
    }
    if (this.startsRegex(i)) {
      let set = false;
      for (let k = i + 1; k < js.length && js[k] !== "\n"; k++) {
        if (!this.step()) return js.length;
        if (js[k] === "\\") k++;
        else if (js[k] === "[") set = true;
        else if (js[k] === "]") set = false;
        else if (js[k] === "/" && !set) return k + 1;
      }
    }
    return i;
  }

  /** Position of the bracket that closes the one at `i`; the end of the file when none does. */
  closing(i: number): number {
    const { js } = this;
    if (this.nested >= MAX_NESTED) return js.length;
    this.nested++;
    try {
      let depth = 0;
      for (let k = i; k < js.length; k++) {
        if (!this.step()) return js.length;
        const c = js[k];
        if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") { if (--depth === 0) return k; }
        else if (c === '"' || c === "'" || c === "`" || c === "/") {
          const end = this.afterLiteral(k);
          if (end > k) k = end - 1;
        }
      }
      return js.length;
    } finally { this.nested--; }
  }

  /** Calls `fn` for every character outside brackets and literals; stops when it returns true. */
  outside({ a, b }: Span, fn: (i: number, c: string) => boolean | void): void {
    const { js } = this;
    for (let i = a; i < b; i++) {
      if (!this.step()) return;
      const c = js[i];
      if (c === '"' || c === "'" || c === "`" || c === "/") {
        const end = this.afterLiteral(i);
        if (end > i) { i = end - 1; continue; }
      }
      if (fn(i, c)) return;
      if (c === "(" || c === "[" || c === "{") i = this.closing(i);
    }
  }

  split(span: Span, by = ","): Span[] {
    const out: Span[] = [];
    let from = span.a;
    // Every piece is kept, and a script can be a list of a million of them.
    this.outside(span, (i, c) => { if (c === by) { out.push({ a: from, b: i }); from = i + 1; return !this.budget.spend(PIECE); } });
    if (from < span.b) out.push({ a: from, b: span.b });
    return out;
  }

  /** Without the space and the brackets around it. */
  trim({ a, b }: Span): Span {
    const { js } = this;
    for (;;) {
      while (a < b && /\s/.test(js[a]) && this.step()) a++;
      while (b > a && /\s/.test(js[b - 1]) && this.step()) b--;
      if (js[a] !== "(" || js.startsWith("(0,", a) || this.closing(a) !== b - 1) return { a, b };
      a++;
      b--;
    }
  }

  /**
   * Where the `{…}` around `p` ends: the end of the file at the top level, -1 when there was no budget to find
   * out. Blocks passed on the way are remembered, so asking for many positions reads the file about once.
   */
  blockEnd(p: number): number {
    const { js } = this;
    if (p >= js.length) return js.length;
    const ends = (this.ends ??= new Int32Array(js.length));
    if (ends[p]) return ends[p] - 1;
    const open: number[][] = [[p]];
    const close = (end: number) => { for (const m of open.pop()!) ends[m] = end + 1; };
    let marked = p;
    for (let i = p; i < js.length; i++) {
      if (!this.step()) return -1;
      if (ends[i]) {
        const end = ends[i] - 1;
        close(end);
        if (!open.length) return end;
        i = end;
        continue;
      }
      const c = js[i];
      if (c === '"' || c === "'" || c === "`" || c === "/") {
        const end = this.afterLiteral(i);
        if (end > i) { i = end - 1; continue; }
      }
      if (c === "{") open.push([]);
      else if (c === "}") {
        close(i);
        if (!open.length) return i;
      } else if (i - marked >= MARK) {
        open[open.length - 1].push(i);
        marked = i;
      }
    }
    if (this.budget.spent) return -1;
    while (open.length) close(js.length);
    return js.length;
  }

  /** Ends of all the blocks around `p`, the innermost first; empty when that could not be found out. */
  blocksAround(p: number): number[] {
    const out: number[] = [];
    for (let end = this.blockEnd(p); end >= 0 && out.length < 200; end = this.blockEnd(end + 1)) {
      out.push(end);
      if (end >= this.js.length) return out;
    }
    return [];
  }
}
