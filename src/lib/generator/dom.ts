/**
 * Small tolerant HTML reader: just enough of a tree to know which CSS rules apply to the first
 * screen of a page. One linear pass, bounded in size and depth, never executes anything.
 */
import { decodeEntities } from "./sanitize";

export interface El {
  tag: string;
  attrs: Record<string, string>;
  classes: string[];
  parent: El | null;
  children: El[];
  /** Visible characters directly inside this element. */
  textLength: number;
  /** Raw markup, for <svg> only (its contents are not turned into elements). */
  svg?: string;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "noscript", "textarea", "title", "iframe", "svg", "math"]);
const CLOSES_P = new Set(["address", "article", "aside", "blockquote", "div", "dl", "fieldset", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "ul"]);
const MAX_ELEMENTS = 9000;
const MAX_DEPTH = 200;
const MAX_HTML = 2_000_000;

const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13);

/** Reads a start tag at `i` (just after "<"). Returns the position after ">". */
export function readTag(html: string, i: number, maxValue = 20_000): { tag: string; attrs: Record<string, string>; end: number; selfClose: boolean } {
  const n = html.length;
  let j = i;
  while (j < n && !isSpace(html.charCodeAt(j)) && html[j] !== ">" && html[j] !== "/") j++;
  const tag = html.slice(i, Math.min(j, i + 60)).toLowerCase();
  const attrs: Record<string, string> = Object.create(null);
  let count = 0;
  let selfClose = false;
  while (j < n) {
    while (j < n && (isSpace(html.charCodeAt(j)) || html[j] === "/")) {
      selfClose = html[j] === "/";
      j++;
    }
    if (j >= n || html[j] === ">") break;
    selfClose = false;
    const s = j;
    while (j < n && !isSpace(html.charCodeAt(j)) && html[j] !== "=" && html[j] !== ">" && html[j] !== "/") j++;
    if (j === s) { j++; continue; }
    const name = html.slice(s, Math.min(j, s + 80)).toLowerCase();
    let k = j;
    while (k < n && isSpace(html.charCodeAt(k))) k++;
    let value = "";
    if (html[k] === "=") {
      k++;
      while (k < n && isSpace(html.charCodeAt(k))) k++;
      const q = html[k];
      if (q === '"' || q === "'") {
        const e = html.indexOf(q, k + 1);
        const stop = e === -1 ? n : e;
        value = html.slice(k + 1, stop);
        j = Math.min(n, stop + 1);
      } else {
        const v = k;
        while (k < n && !isSpace(html.charCodeAt(k)) && html[k] !== ">") k++;
        value = html.slice(v, k);
        j = k;
      }
    }
    if (count++ < 60 && !(name in attrs)) attrs[name] = value.length > maxValue ? value.slice(0, maxValue) : decodeEntities(value);
  }
  return { tag, attrs, end: Math.min(n, j + 1), selfClose };
}

/** Position of "</name" from `from`, case-insensitively, or -1. */
export function findClose(html: string, name: string, from: number): number {
  for (let i = html.indexOf("</", from); i !== -1; i = html.indexOf("</", i + 2)) {
    if (html.slice(i + 2, i + 2 + name.length).toLowerCase() === name) return i;
  }
  return -1;
}

/** Position of the "</svg" that ends the drawing whose first one is at `close`: a drawing may hold others. */
function outerSvgClose(html: string, from: number, close: number): number {
  let open = html.indexOf("<svg", from);
  while (open !== -1 && open < close) {
    close = findClose(html, "svg", close + 5);
    if (close === -1) return -1;
    open = html.indexOf("<svg", open + 4);
  }
  return close;
}

export function parseHtml(source: string): El {
  const html = source.slice(0, MAX_HTML);
  const root: El = { tag: "#document", attrs: {}, classes: [], parent: null, children: [], textLength: 0 };
  let cur = root;
  let depth = 0;
  let count = 0;
  let i = 0;
  let nested = true; // look for drawings inside drawings, until the markup turns out not to close them
  const missing = new Set<string>(); // raw elements with no closing tag left: don't rescan for them
  const pop = () => { cur = cur.parent ?? root; depth = Math.max(0, depth - 1); };
  const text = (a: number, b: number) => {
    let n = 0;
    for (let k = a; k < b && n < 200; k++) if (!isSpace(html.charCodeAt(k))) n++;
    cur.textLength += n;
  };

  while (i < html.length && count < MAX_ELEMENTS) {
    const lt = html.indexOf("<", i);
    if (lt === -1) break;
    if (lt > i) text(i, lt);
    const next = html[lt + 1] ?? "";
    if (next === "!" || next === "?") {
      const comment = html.startsWith("<!--", lt);
      const e = html.indexOf(comment ? "-->" : ">", lt + 2);
      if (e === -1) break;
      i = e + (comment ? 3 : 1);
      continue;
    }
    if (next === "/") {
      const e = html.indexOf(">", lt);
      if (e === -1) break;
      const name = html.slice(lt + 2, Math.min(e, lt + 62)).trim().toLowerCase();
      let up: El | null = cur;
      let steps = 0;
      while (up && up.tag !== name) { up = up.parent; steps++; }
      if (up && up !== root) for (let k = 0; k <= steps; k++) pop();
      i = e + 1;
      continue;
    }
    if (!/[a-z]/i.test(next)) { i = lt + 1; continue; }

    const t = readTag(html, lt + 1);
    i = t.end;
    if (CLOSES_P.has(t.tag) && cur.tag === "p") pop();
    if ((t.tag === "li" || t.tag === "option") && cur.tag === t.tag) pop();
    if (t.tag === "html" || t.tag === "body") {
      const known = root.children.find((c) => c.tag === "html");
      const existing = t.tag === "html" ? known : known?.children.find((c) => c.tag === "body");
      if (existing) continue;
      if (t.tag === "body" && known) { cur = known; depth = 1; }
    }
    const el: El = {
      tag: t.tag, attrs: t.attrs, parent: cur, children: [], textLength: 0,
      classes: t.attrs.class ? t.attrs.class.split(/\s+/).filter(Boolean).slice(0, 120) : [],
    };
    count++;
    cur.children.push(el);
    if (RAW.has(t.tag) && !(t.selfClose && t.tag === "svg")) {
      let close = missing.has(t.tag) ? -1 : findClose(html, t.tag, i);
      if (close === -1) { missing.add(t.tag); close = i; }
      if (t.tag === "svg" && close !== i && nested) {
        const outer = outerSvgClose(html, i, close);
        if (outer === -1) nested = false;
        else close = outer;
      }
      if (t.tag === "svg" && close !== i) el.svg = html.slice(lt, html.indexOf(">", close) + 1 || close);
      const e = close > i || html.startsWith("</", close) ? html.indexOf(">", close) : i - 1;
      i = e === -1 ? html.length : e + 1;
      continue;
    }
    if (VOID.has(t.tag) || depth >= MAX_DEPTH) continue;
    cur = el;
    depth++;
  }
  addRootElement(root);
  placeStreamed(root);
  return root;
}

/** <html> may be left out of a page, but it is always there for the browser, and :root styles need it. */
function addRootElement(root: El): void {
  if (root.children.some((c) => c.tag === "html")) return;
  const html: El = { tag: "html", attrs: {}, classes: [], parent: root, children: root.children, textLength: 0 };
  for (const c of html.children) c.parent = html;
  root.children = [html];
}

/** Streamed React pages send late sections as hidden <div id="S:1">, to replace <template id="B:1">. */
function placeStreamed(root: El): void {
  const slots = new Map<string, El>();
  const late: El[] = [];
  walk(root, (el) => {
    const id = el.attrs.id;
    if (el.tag === "template" && id?.startsWith("B:")) slots.set(id.slice(2), el);
    else if (id?.startsWith("S:") && "hidden" in el.attrs) late.push(el);
  });
  for (const el of late) {
    const slot = slots.get(el.attrs.id.slice(2));
    if (!slot?.parent || contains(el, slot)) continue;
    const siblings = slot.parent.children;
    const at = siblings.indexOf(slot);
    if (at === -1) continue;
    for (const c of el.children) c.parent = slot.parent;
    siblings.splice(at, 1, ...el.children);
    el.children = [];
  }
}

/** Document order. Return false from `fn` to skip an element's children. */
export function walk(el: El, fn: (el: El) => boolean | void): void {
  const stack = [el];
  while (stack.length) {
    const e = stack.pop()!;
    if (fn(e) === false) continue;
    for (let i = e.children.length - 1; i >= 0; i--) stack.push(e.children[i]);
  }
}

export const contains = (outer: El, el: El | null): boolean => {
  for (let p = el; p; p = p.parent) if (p === outer) return true;
  return false;
};

export const label = (el: El) => `${el.attrs.class ?? ""} ${el.attrs.id ?? ""}`;

/** Tests an element's class and id, once per element: the same ancestors are asked about for everything they hold. */
export function labelled(re: RegExp): (el: El) => boolean {
  const known = new WeakMap<El, boolean>();
  return (el) => {
    let hit = known.get(el);
    if (hit === undefined) known.set(el, (hit = re.test(label(el))));
    return hit;
  };
}

export const closest = (el: El, test: (e: El) => boolean): El | null => {
  for (let p: El | null = el; p; p = p.parent) if (test(p)) return p;
  return null;
};

/** Visible characters in the whole subtree. */
export function textIn(el: El): number {
  let n = 0;
  walk(el, (e) => { n += e.textLength; });
  return n;
}
