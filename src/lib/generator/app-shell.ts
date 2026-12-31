/**
 * Pages that a browser fills in: the HTML is an empty box (`<div id="root"></div>`) and the page itself is
 * written in the app's script. This reads that script as text and writes down the HTML its first screen
 * stands for, so the rest of the reader can treat it like any other page. Nothing from the site is run.
 *
 * It understands what React's compiler makes of JSX: `jsx("h1",{className:"big",children:"Hello"})`,
 * components by name, and the few kinds of expression that class names are put together with. What it
 * cannot work out is left out (js-names.ts decides what a name stands for, js-scan.ts finds the brackets); a condition it cannot answer counts as "no", which is how a page starts.
 *
 * Contents (line):
 *     29  Finding the script
 *     99  Bundle: values, elements
 *    585  Putting it into the page
 */
import { Budget } from "./budget";
import { absolutise, attr, openTags, splitBlocks } from "./context";
import { appTheme } from "./initial-theme";
import { bound, JsNames } from "./js-names";
import { isWord, JsScan, type Span } from "./js-scan";
import { isForeign } from "./motion";

/** Fetches a script; null when there is none to be had. */
type Load = (url: string) => Promise<string | null>;

const MAX_LAZY = 2;
const MAX_OUT = 400_000;
const MAX_DEPTH = 60;

/* ------------------------------ Finding the script ------------------------------ */

/** Where the content of the page's empty box goes (`<div id="root">|</div>`); -1 when it has none. One look at each tag. */
function emptyBox(html: string): number {
  const starts = /<(div|main|section)\b/gi;
  for (let m = starts.exec(html); m; m = starts.exec(html)) {
    const length = html.slice(m.index, m.index + 1000).indexOf(">") + 1;
    if (!length || !/^[\w-]+$/.test(attr(html.slice(m.index, m.index + length), "id") ?? "")) continue;
    let end = m.index + length;
    while (/\s/.test(html[end] ?? "")) end++;
    if (html.slice(end, end + m[1].length + 3).toLowerCase() === `</${m[1].toLowerCase()}>`) return end;
    starts.lastIndex = m.index + length;
  }
  return -1;
}

const bodyOf = (html: string) => Math.max(0, html.search(/<body\b/i));

/** Next to nothing to read in the page, an empty box to fill and a script to fill it. */
export function isAppShell(html: string): boolean {
  const body = html.slice(bodyOf(html));
  if (body.length > 200_000 || /<h[12]\b/i.test(body) || emptyBox(body) < 0 || !openTags(html, "script").some((t) => attr(t, "src"))) return false;
  const text = splitBlocks(body, ["script", "style", "noscript", "svg"]).rest.replace(/<[^<>]{0,2000}>/g, " ").replace(/\s+/g, " ");
  return text.length < 200;
}

/** The app's own entry scripts, the likeliest first. */
function entryScripts(html: string, page: URL): string[] {
  const all = openTags(html, "script").filter((t) => !/\snomodule\b/i.test(t)).map((t) => absolutise(attr(t, "src"), page)).filter((u): u is string => !!u && !isForeign(u, page));
  const rank = (u: string) => (/(^|\/)(index|main|app|bundle)[\w.-]*\.js/i.test(u) ? 0 : /vendor|runtime|chunk/i.test(u) ? 2 : 1);
  return [...new Set(all)].sort((a, b) => rank(a) - rank(b)).slice(0, 2);
}

/** What reading an app's scripts may cost. */
export const APP_WORK = 8_000_000;
export const APP_MS = 500;

/** Reads one script: the page it draws, or with `part` the one it hands to another script. */
export type ReadScript = (js: string, part: boolean) => string | Promise<string>;

export const readScript = (js: string, part: boolean, budget: Budget): string => budget.run(() => {
  const app = new Bundle(js, budget);
  return part ? app.exported() : app.page();
});

/**
 * The page with its first screen written into it, or the page as it was. `load` may reject: the caller then knows
 * that something is missing. `read` says where the scripts are read (app-worker.ts: in a thread that can be stopped).
 */
export async function fillAppShell(html: string, page: URL, load: Load, budget = new Budget(APP_WORK, APP_MS), read: ReadScript = (js, part) => readScript(js, part, budget)): Promise<string> {
  for (const url of entryScripts(html, page)) {
    const js = await load(url);
    if (!js) continue;
    let out = await read(js, false);
    // Pages of an app often come in files of their own.
    const lazy = [...new Set([...out.matchAll(/<!--part:([^>]{1,300})-->/g)].map((m) => m[1]))];
    if (!hasHeadline(out)) for (const part of lazy.slice(0, MAX_LAZY)) {
      const at = absolutise(part, new URL(url));
      const code = at && new URL(at).host === new URL(url).host ? await load(at) : null;
      if (!code) continue;
      const shown = await read(code, true);
      out = out.replace(`<!--part:${part}-->`, () => shown);
    }
    if (/<[a-z]/i.test(out)) return place(html, out.slice(0, MAX_OUT), appTheme(js));
  }
  return html;
}

const hasHeadline = (out: string) => /<h[12]\b/.test(out);

/* ----------------------------------- Bundle ----------------------------------- */

/** An expression together with the names it can see. */
interface Bound extends Span { env: Env }
interface Env {
  /** Values handed in as props, by the name they have here. */
  vars: Map<string, Bound>;
  /** The name that stands for all props together (or for the rest of them). */
  all?: { name: string; props: Map<string, Bound> };
  /** The function around, where local names are looked up. */
  body?: Span;
}
interface Fn { params: Span; body: Span; arrow: boolean }

const NONE: Env = { vars: new Map() };
/** A name that is there, with nothing known about its value. */
const UNKNOWN: Bound = { a: 0, b: 0, env: NONE };
const ARROW = /^(?:[\w$]+|\([^()]*\))\s?=>/;
const PART = /import\(\s*["'`]([^"'`]{1,300}\.m?js)["'`]\s*\)/;
const SVG_CASE = /^(viewBox|preserveAspectRatio|gradientUnits|gradientTransform|patternUnits|patternTransform|stdDeviation|baseFrequency|numOctaves|clipPathUnits|maskUnits)$/;
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const VOID_TAG = /^(img|br|hr|input|source|link|meta|path|circle|rect|ellipse|line|polygon|polyline|stop|use)$/;

class Bundle {
  private readonly scan: JsScan;
  private readonly names: JsNames;
  /** How this script calls "make an element": `s.jsx`, `(0,r.jsxs)`, `T`. */
  private readonly makers = new Set<string>();
  private depth = 0;
  private size = 0;

  constructor(private readonly js: string, private readonly budget: Budget) {
    this.scan = new JsScan(js, budget);
    this.names = budget.run(() => new JsNames(this.scan, budget));
    budget.run(() => {
      if (!budget.spend(js.length >> 2)) return;
      const seen = new Map<string, number>();
      for (const m of js.matchAll(/(\(0,\s?[\w$]{1,30}\.[\w$]{1,30}\)|(?<![\w$.])[\w$]{1,30}(?:\.[\w$]{1,30})?)\("(?:div|section|span|main|h1|h2|p|a|img|ul)",\s?(?=\{|null)/g)) {
        if (!budget.spend(2)) return;
        seen.set(m[1], (seen.get(m[1]) ?? 0) + 1);
      }
      for (const [name, n] of seen) if (n > 1 || /jsx|createElement/.test(name)) this.makers.add(name);
      for (const name of [...this.makers]) if (/\.jsxs?\b/.test(name)) for (const twin of [name.replace(/\.jsxs?/, ".jsx"), name.replace(/\.jsxs?/, ".jsxs")]) this.makers.add(twin);
    });
  }

  /** What `createRoot(…).render(<App/>)` puts on the screen. */
  page(): string {
    if (!this.makers.size) return "";
    for (const m of this.js.matchAll(/\.render\(|\bhydrateRoot\(/g)) {
      if (!this.budget.spend(20)) break;
      const open = m.index + m[0].length - 1;
      const arg = this.scan.split({ a: open + 1, b: this.scan.closing(open) }).find((s) => this.makerAt(s.a));
      const out = arg ? this.render({ ...arg, env: NONE }) : "";
      if (hasHeadline(out)) return out;
      if (!out) continue;
      const home = this.home();
      return /<h[12]\b|<!--part:/.test(home) ? home : out + home;
    }
    return this.home();
  }

  /** The default export of a file that holds one page of the app. */
  exported(): string {
    const name = this.exportedName() ?? this.js.match(/export\s+default\s+(?:function\s+)?([\w$]{1,40})/)?.[1];
    return name ? this.component(name, new Map(), this.js.length) ?? "" : "";
  }

  /** `export{a as b,c as default}` */
  private exportedName(): string | undefined {
    const starts = /export\s*\{/g;
    for (let m = starts.exec(this.js); m && this.budget.spend(100); m = starts.exec(this.js)) {
      const list = this.js.slice(starts.lastIndex, starts.lastIndex + 2000).split("}", 1)[0];
      starts.lastIndex += list.length;
      const name = list.match(/(?:^|,)\s*([\w$]{1,40})\s+as\s+default\s*(?:,|$)/)?.[1];
      if (name) return name;
    }
  }

  /** The page a router shows at "/". */
  private home(): string {
    let out = "";
    for (const m of this.js.matchAll(/path:\s?["'`]\/["'`],|index:!0,/g)) {
      if (!this.budget.spend(20)) break;
      const rest = this.js.slice(m.index + m[0].length, m.index + m[0].length + 200).match(/^(?:exact:!0,)?(?:element|component|Component):/);
      if (!rest) continue;
      const a = m.index + m[0].length + rest[0].length;
      let b = a;
      this.scan.outside({ a, b: Math.min(this.js.length, a + 20_000) }, (i, c) => { b = i + 1; if (/[,}\])]/.test(c)) { b = i; return true; } });
      const name = this.js.slice(a, b);
      out += /^[\w$]+$/.test(name) ? this.component(name, new Map(), a) ?? "" : this.render({ a, b, env: NONE });
      if (/<h[12]\b|<!--part:/.test(out)) break;
    }
    return out;
  }

  /** Name of the maker called at `i`, if one is. */
  private makerAt(i: number): string | null {
    const m = this.js.slice(i, i + 70).match(/^(?:\(0,\s?[\w$]+\.[\w$]+\)|[\w$]+(?:\.[\w$]+)?)(?=\()/)?.[0];
    return m && this.makers.has(m) ? m : null;
  }

  /** Splits `test ? yes : no`, `a && b`, `a || b`, `a ?? b`. */
  private choice(s: Span): { op: "?" | "&&" | "||"; left: Span; right: Span; other?: Span } | null {
    const { js } = this;
    let q = -1, colon = -1, or = -1, and = -1, nested = 0;
    this.scan.outside(s, (i, c) => {
      if (c === "=" && js[i + 1] === ">") return true; // an arrow function: what follows is its own
      if (c === "?" && js[i + 1] === "?") { if (js[i - 1] !== "?") or = or < 0 ? i : or; }
      else if (c === "?" && js[i - 1] !== "?" && !/^\?\.(?!\d)/.test(js.slice(i, i + 3))) { if (q < 0) q = i; else nested++; }
      else if (c === ":" && q >= 0) { if (nested) nested--; else if (colon < 0) colon = i; }
      else if (c === "|" && js[i + 1] === "|" && or < 0) or = i;
      else if (c === "&" && js[i + 1] === "&" && and < 0) and = i;
    });
    if (q >= 0 && colon > q) return { op: "?", left: { a: s.a, b: q }, right: { a: q + 1, b: colon }, other: { a: colon + 1, b: s.b } };
    if (or >= 0) return { op: "||", left: { a: s.a, b: or }, right: { a: or + 2, b: s.b } };
    if (and >= 0) return { op: "&&", left: { a: s.a, b: and }, right: { a: and + 2, b: s.b } };
    return null;
  }

  /** What a name (or `props.name`) stands for here. */
  private lookup(expr: string, env: Env, at: number): Bound | null {
    const [name, key] = expr.split(/\??\./);
    if (key !== undefined) {
      if (env.all?.name === name) return env.all.props.get(key) ?? null;
      const whole = this.lookup(name, env, at);
      if (!whole || this.js[whole.a] !== "{") return null;
      return this.props(whole, whole.env).get(key) ?? null;
    }
    const handed = env.vars.get(name);
    if (handed) return handed === UNKNOWN ? null : handed;
    if (env.all?.name === name) return null; // all props together
    for (const p of this.names.places(name, at)) {
      const near = !!env.body && p > env.body.a && p < env.body.b;
      const value = this.expressionAt(p);
      if (near || /["'`{[(]/.test(this.js[value.a] ?? "") || this.makerAt(value.a)) return { ...value, env: near ? env : NONE };
    }
    return null;
  }

  private expressionAt(a: number): Span {
    let b = a;
    this.scan.outside({ a, b: Math.min(this.js.length, a + 60_000) }, (i, c) => { b = i; return /[,;)}\]]/.test(c) || ((b = i + 1), false); });
    if (/[([{]/.test(this.js[b - 1] ?? "")) b = this.scan.closing(b - 1) + 1;
    return { a, b };
  }

  /** Is it certainly true? Unknown counts as no. */
  private holds(e: Bound): boolean {
    const s = this.scan.trim(e);
    const code = this.js.slice(s.a, Math.min(s.b, s.a + 60));
    if (code === "!0" || code === "true") return true;
    if (/^!(?![=\d])/.test(code)) return this.enter(() => !this.holds({ ...s, a: s.a + 1, env: e.env })) ?? false;
    if (/^[\w$]+(\??\.[\w$]+)?$/.test(code)) {
      const v = this.enter(() => { const hit = this.lookup(code, e.env, s.a); return hit ? this.holds(hit) || this.makerAt(this.scan.trim(hit).a) !== null || this.js[hit.a] === "[" : false; });
      return v ?? false;
    }
    return !!this.text(e);
  }

  /** Guards every step into another expression: it may refer to itself, and it costs. */
  private enter<T>(fn: () => T): T | undefined {
    if (this.depth > MAX_DEPTH || this.size > MAX_OUT - 100 || !this.budget.spend(20)) return undefined;
    this.depth++;
    try { return fn(); } finally { this.depth--; }
  }

  /**
   * Counts a piece of the page before it is put there, in the length it has as HTML. False: no room for it.
   * A short script can name one long text hundreds of times, so nothing is written that was not counted.
   */
  private room(chars: number): boolean {
    if (this.size + chars > MAX_OUT) return false;
    this.size += chars;
    return true;
  }

  /** The words of several expressions, one after the other. Each may be a long text and stand for the next, so they are measured on the way. */
  private together(parts: Span[], env: Env, between = ""): string {
    let out = "";
    for (const p of parts) {
      const words = this.text({ ...p, env });
      if (!words) continue;
      out += (out && between) + words;
      if (out.length >= MAX_OUT || !this.budget.spend(words.length >> 3)) break;
    }
    return out.slice(0, MAX_OUT);
  }

  /** The words an expression stands for: class names, addresses, text. Unknown parts are left out. */
  private text(e: Bound): string | undefined {
    return this.enter(() => {
      const { js } = this;
      const { env } = e;
      const s = this.scan.trim(e);
      this.budget.spend((s.b - s.a) >> 3);
      if (s.a >= s.b) return undefined;
      const c = js[s.a];
      const ends = this.scan.afterLiteral(s.a) === s.b;
      if ((c === '"' || c === "'") && ends) return unquote(js.slice(s.a + 1, Math.min(s.b - 1, s.a + MAX_OUT)));
      if (c === "`" && ends) return this.template(s, env);
      if (ARROW.test(js.slice(s.a, Math.min(s.b, s.a + 200)))) return undefined; // a function is no words
      const pick = this.choice(s);
      if (pick) {
        if (pick.op === "?") return this.text({ ...(this.holds({ ...pick.left, env }) ? pick.right : pick.other!), env });
        if (pick.op === "&&") return this.holds({ ...pick.left, env }) ? this.text({ ...pick.right, env }) : undefined;
        return this.text({ ...pick.left, env }) || this.text({ ...pick.right, env });
      }
      const sum = this.scan.split(s, "+");
      if (sum.length > 1) return this.together(sum, env);
      if (/^-?[\d.]+(e\d+)?$/.test(js.slice(s.a, Math.min(s.b, s.a + 20)))) return js.slice(s.a, Math.min(s.b, s.a + 20));
      // The words of a list that is turned into something else are not on the page.
      if (c === "[" && !/^\.(map|flatMap)\(/.test(js.slice(this.scan.closing(s.a) + 1, this.scan.closing(s.a) + 10))) return this.together(this.scan.split({ a: s.a + 1, b: this.scan.closing(s.a) }), env, " ") || undefined;
      const code = js.slice(s.a, Math.min(s.b, s.a + 100));
      if (/^[\w$]+(\??\.[\w$]+)?$/.test(code)) {
        const hit = this.lookup(code, env, s.a);
        return hit ? this.text(hit) : undefined;
      }
      // cn("a", b && "c"), ["a", "b"].join(" ")
      const call = code.match(/^[\w$]+(?:\.[\w$]+)?\(/);
      if (call && !this.makerAt(s.a) && this.scan.closing(s.a + call[0].length - 1) === s.b - 1) return this.together(this.scan.split({ a: s.a + call[0].length, b: s.b - 1 }), env, " ") || undefined;
      return undefined;
    });
  }

  private template(s: Span, env: Env): string {
    const { js } = this;
    let out = "";
    let from = s.a + 1;
    for (let i = from; i < s.b - 1 && out.length < MAX_OUT; i++) {
      if (js[i] === "\\") i++;
      else if (js[i] === "$" && js[i + 1] === "{") {
        const end = this.scan.closing(i + 1);
        const before = out.length;
        out += unquote(js.slice(from, i)) + (this.text({ a: i + 2, b: end, env }) ?? "");
        if (!this.budget.spend((out.length - before) >> 3)) break;
        i = end;
        from = end + 1;
      }
    }
    return (out + unquote(js.slice(from, Math.min(s.b - 1, from + MAX_OUT)))).slice(0, MAX_OUT);
  }

  /** Pays for copying a list of names: every component on the way down keeps its own. */
  private copies(...lists: Array<Map<string, Bound> | undefined>): boolean {
    return this.budget.spend(lists.reduce((n, l) => n + (l?.size ?? 0), 0) * 8);
  }

  /** The entries of `{className:"a",...rest}`. */
  private props(s: Span, env: Env): Map<string, Bound> {
    const { js } = this;
    const out = new Map<string, Bound>();
    if (js[s.a] !== "{") return out;
    for (const p of this.scan.split({ a: s.a + 1, b: this.scan.closing(s.a) })) {
      const { a, b } = this.scan.trim(p);
      if (js.startsWith("...", a)) {
        const name = js.slice(a + 3, b);
        if (env.all?.name === name && this.copies(env.all.props)) for (const [k, v] of env.all.props) out.set(k, v);
        continue;
      }
      const m = js.slice(a, Math.min(b, a + 120)).match(/^(?:"([\w:.-]+)"|'([\w:.-]+)'|([\w$]+))\s*(:|$)/);
      if (m) out.set(m[1] ?? m[2] ?? m[3], { a: m[4] ? a + m[0].length : a, b, env });
    }
    return out;
  }

  /** The HTML an expression puts on the page. */
  private render(e: Bound): string {
    return this.enter(() => {
      const { js } = this;
      const { env } = e;
      const s = this.scan.trim(e);
      this.budget.spend((s.b - s.a) >> 3);
      if (s.a >= s.b) return "";
      if (this.makerAt(s.a) && this.callEnd(s.a) === s.b) return this.element(s.a, env);
      const pick = this.choice(s);
      if (pick) {
        const yes = this.holds({ ...pick.left, env });
        if (pick.op === "?") return this.render({ ...(yes ? pick.right : pick.other!), env });
        if (pick.op === "&&") return yes ? this.render({ ...pick.right, env }) : "";
        return this.render({ ...pick.left, env }) || this.render({ ...pick.right, env });
      }
      if (js[s.a] === "[" && this.scan.closing(s.a) === s.b - 1) return this.scan.split({ a: s.a + 1, b: s.b - 1 }).map((p) => this.render({ ...p, env })).join("");
      const code = js.slice(s.a, Math.min(s.b, s.a + 100));
      if (/^[\w$]+(\??\.[\w$]+)?$/.test(code)) {
        const hit = this.lookup(code, env, s.a);
        return hit ? this.render(hit) : "";
      }
      const local = code.match(/^([\w$]+)\(\)$/);
      if (local) return this.component(local[1], new Map(), s.a, env) ?? "";
      const words = this.text({ ...s, env });
      if (words !== undefined) {
        const shown = escape(words);
        return this.room(shown.length) ? shown : "";
      }
      return this.sample(s, env);
    }) ?? "";
  }

  /** `list.map(item => <li/>)`: one of them shows what they look like. What is handed to the functions on the way in is unknown. */
  private sample(s: Span, env: Env): string {
    const { js } = this;
    if (!this.copies(env.vars)) return "";
    const vars = new Map(env.vars);
    for (let i = s.a; i < s.b; i++) {
      const end = this.scan.afterLiteral(i);
      if (end > i) { i = end - 1; continue; }
      if (isWord(js.charCodeAt(i - 1)) && !(js[i] === "(" && /(?:^|[^\w$.])async$/.test(js.slice(Math.max(0, i - 6), i)))) continue;
      if (!this.budget.spend(4)) return "";
      if (this.makerAt(i)) return this.element(i, { ...env, vars });
      for (const name of bound(this.parametersAt(i))) vars.set(name, UNKNOWN);
    }
    return "";
  }

  /** What stands between the brackets of the arrow function at `i`; "" when none starts there. */
  private parametersAt(i: number): string {
    const { js } = this;
    if (js[i] !== "(") return js.slice(i, i + 60).match(/^([\w$]+)\s?=>/)?.[1] ?? "";
    const close = this.scan.closing(i);
    return /^\s?=>/.test(js.slice(close + 1, close + 4)) ? js.slice(i + 1, close) : "";
  }

  private callEnd(i: number): number {
    return this.scan.closing(this.js.indexOf("(", i + (this.js[i] === "(" ? this.scan.closing(i) - i : 0))) + 1;
  }

  private element(at: number, env: Env): string {
    const { js } = this;
    const end = this.callEnd(at);
    const maker = this.makerAt(at)!;
    const args = this.scan.split({ a: at + maker.length + 1, b: end - 1 });
    if (!args.length) return "";
    const type = this.scan.trim(args[0]);
    const props = args[1] ? this.props(this.scan.trim(args[1]), env) : new Map<string, Bound>();
    // createElement(type, props, ...children); for jsx(type, props, key) the children are among the props.
    const loose = !props.has("children") && !/jsx/.test(maker) && args.length > 2 ? args.slice(2) : [];
    const inside = () => { const c = props.get("children"); return c ? this.render(c) : loose.map((p) => this.render({ ...p, env })).join(""); };
    const code = js.slice(type.a, type.b);
    // "div", and the animated twins of plain elements: motion.div
    const tag = code.match(/^["'`]([a-z][\w-]{0,40})["'`]$/)?.[1] ?? code.match(/^[\w$]+\.(div|section|main|header|h[1-3]|p|span|img|a|button|ul|li|nav|footer|video|canvas|svg|path)$/)?.[1];
    if (!tag) {
      // A component that was handed in under a name of this one's own.
      const handed = env.vars.get(code);
      const name = handed ? js.slice(handed.a, Math.min(handed.b, handed.a + 60)) : code;
      if (/^[\w$]+$/.test(name)) {
        if (!props.has("children") && loose.length) props.set("children", { a: loose[0].a, b: loose[loose.length - 1].b, env });
        const out = this.component(name, props, handed?.a ?? type.a);
        if (out) return out;
      }
      const path = props.has("path") ? this.text(props.get("path")!) : undefined;
      if (path !== undefined && !/^\/?\*?$/.test(path)) return ""; // another page of the app
      const shown = props.get("element");
      return (shown ? this.render(shown) : "") + inside();
    }
    const attrs: string[] = [];
    for (const [k, v] of props) {
      if (k === "children" || /^on[A-Z]|^(ref|key)$/.test(k) || !/^[\w:-]{1,40}$/.test(k)) continue;
      const value = k === "style" ? this.style(v) : this.text(v) ?? (this.holds(v) ? "" : undefined);
      const name = k === "className" ? "class" : SVG_CASE.test(k) ? k : /^(srcSet|autoPlay|playsInline|tabIndex)$/.test(k) ? k.toLowerCase() : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      if (value === undefined) continue;
      const attribute = ` ${name}="${escape(value)}"`;
      if (this.room(attribute.length)) attrs.push(attribute);
    }
    if (!this.room(2 * tag.length + 5)) return "";
    const open = `<${tag}${attrs.join("")}>`;
    return VOID_TAG.test(tag) ? (tag === "img" || tag === "br" || tag === "hr" || tag === "input" || tag === "source" ? open : `${open}</${tag}>`) : `${open}${inside()}</${tag}>`;
  }

  private style(v: Bound): string | undefined {
    const s = this.scan.trim(v);
    const out: string[] = [];
    let size = 0;
    for (const [k, e] of this.props(s, v.env)) {
      const value = this.text(e);
      if ((size += value?.length ?? 0) > MAX_OUT) break;
      if (value) out.push(`${k.startsWith("--") ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${/^\d+$/.test(value) && !/opacity|index|weight|flex|height$/i.test(k) ? `${value}px` : value}`);
    }
    return out.length ? out.join(";") : undefined;
  }

  /** The page part a component returns; null when the name says nothing. */
  private component(name: string, props: Map<string, Bound>, at: number, outer?: Env): string | null {
    return this.enter(() => {
      for (const p of this.names.places(name, at)) {
        const part = /^[\w$.]{1,30}\(/.test(this.js.slice(p, p + 32)) ? this.js.slice(p, Math.min(this.scan.closing(this.js.indexOf("(", p)), p + 600)).match(PART) : null;
        if (part) return this.room(part[1].length + 12) ? `<!--part:${part[1]}-->` : null;
        const fn = this.functionAt(p);
        const shown = fn && this.returned(fn);
        if (!fn || !shown) continue;
        const out = this.render({ ...shown, env: this.bind(fn, props, outer) });
        // Short names are used again and again: one that gives only words is some helper.
        if (out.includes("<")) return out;
      }
      return null;
    }) ?? null;
  }

  /** The function written at `p`, also inside memo(…) and forwardRef(…), or the render() of a class. */
  private functionAt(p: number, depth = 0): Fn | null {
    const { js } = this;
    let i = p;
    for (let k = 0; k < 3; k++) {
      const wrap = js.slice(i, i + 60).match(/^[\w$]+(?:\.[\w$]+)?\((?=[\w$(])/);
      if (!wrap || /^function\b/.test(wrap[0])) break;
      i += wrap[0].length;
    }
    if (js.startsWith("class ", i)) {
      this.budget.spend(1000);
      const from = js.slice(i, i + 40_000).indexOf("render(){");
      if (from < 0) return null;
      const at = i + from;
      return { params: { a: at + 7, b: at + 7 }, body: { a: at + 9, b: this.scan.closing(at + 8) }, arrow: false };
    }
    const head = js.slice(i, i + 80);
    const named = head.match(/^(?:async\s+)?function\s*[\w$]*\s*(?=\()/);
    if (named || js[i] === "(") {
      const open = i + (named?.[0].length ?? 0);
      const close = this.scan.closing(open);
      const arrow = !named;
      const from = js.slice(close + 1, close + 6).match(arrow ? /^\s*=>\s*/ : /^\s*/);
      if (!from) {
        // (setUp(), function(){…}): the last of them is the value
        const last = depth < 4 ? this.scan.split({ a: open + 1, b: close }).at(-1) : undefined;
        return last ? this.functionAt(this.scan.trim(last).a, depth + 1) : null;
      }
      return this.bodyFrom({ a: open + 1, b: close }, close + 1 + from[0].length, arrow);
    }
    const single = head.match(/^([\w$]+)=>\s*/);
    return single ? this.bodyFrom({ a: i, b: i + single[1].length }, i + single[0].length, true) : null;
  }

  private bodyFrom(params: Span, a: number, arrow: boolean): Fn {
    if (this.js[a] === "{") return { params, body: { a: a + 1, b: this.scan.closing(a) }, arrow: false };
    return { params, body: this.expressionAt(a), arrow };
  }

  /** What a function gives back in the end; early ways out ("still loading") come before it. */
  private returned(fn: Fn): Span | null {
    if (fn.arrow) return fn.body;
    let last: Span | null = null;
    this.scan.outside(fn.body, (i, c) => {
      if (c === "r" && this.js.startsWith("return", i) && !isWord(this.js.charCodeAt(i - 1)) && !isWord(this.js.charCodeAt(i + 6))) {
        let b = fn.body.b;
        this.scan.outside({ a: i + 6, b }, (k, d) => { if (d === ";") { b = k; return true; } });
        // "return a=1,<div/>": the last one is what comes back.
        last = this.scan.split({ a: i + 6, b }).at(-1) ?? null;
      }
    });
    return last;
  }

  /** Gives a component's own names the values it was used with. */
  private bind(fn: Fn, props: Map<string, Bound>, outer?: Env): Env {
    const { js } = this;
    // Out of budget the parts below have no names to look up, and end at once.
    const known = this.copies(outer?.vars, props) ? outer?.vars : undefined;
    const env: Env = { vars: new Map(known), all: outer?.all, body: fn.body };
    // A name that was not handed in is not the global one of the same name.
    for (const name of bound(js.slice(fn.params.a, Math.min(fn.params.b, fn.params.a + 5000)))) env.vars.set(name, UNKNOWN);
    const [first] = this.scan.split(fn.params);
    if (!first) return env;
    const { a, b } = this.scan.trim(first);
    if (js[a] !== "{") {
      env.all = { name: js.slice(a, b), props };
      env.vars.delete(env.all.name);
      // Older output takes the props apart inside: var t=e.title
      return env;
    }
    const rest = new Map(props);
    for (const p of this.scan.split({ a: a + 1, b: this.scan.closing(a) })) {
      const s = this.scan.trim(p);
      const m = js.slice(s.a, Math.min(s.b, s.a + 100)).match(/^(?:\.\.\.([\w$]+)|(?:"([\w-]+)"|([\w$]+))(?::([\w$]+))?(=)?)/);
      if (!m) continue;
      if (m[1]) { env.all = { name: m[1], props: rest }; continue; }
      const key = m[2] ?? m[3];
      const value = props.get(key) ?? (m[5] ? { a: s.a + m[0].length, b: s.b, env: NONE } : undefined);
      rest.delete(key);
      if (value) env.vars.set(m[4] ?? key, value);
    }
    return env;
  }
}

const unquote = (s: string) => (s.includes("\\") ? s.replace(/\\(?:u\{([0-9a-f]{1,6})\}|u([0-9a-f]{4})|x([0-9a-f]{2})|([\s\S]))/gi, (_, a?: string, b?: string, c?: string, d?: string) => (d ? ({ n: "\n", t: " ", r: "" }[d] ?? d) : String.fromCodePoint(Math.min(parseInt(a ?? b ?? c!, 16) || 32, 0x10ffff)))) : s);

/* ------------------------------ Putting it into the page ------------------------------ */

function place(html: string, screen: string, theme?: string): string {
  const body = bodyOf(html);
  const at = body + emptyBox(html.slice(body));
  const filled = html.slice(0, at) + screen + html.slice(at);
  if (theme !== "dark") return filled;
  return filled.replace(/<html\b([^>]*)>/i, (_, rest: string) => {
    const classed = /\sclass\s*=\s*(["'])/i;
    return `<html${classed.test(rest) ? rest.replace(classed, (m) => `${m}dark `) : `${rest} class="dark"`}${/\sdata-theme\s*=/i.test(rest) ? "" : ' data-theme="dark"'}>`;
  });
}
