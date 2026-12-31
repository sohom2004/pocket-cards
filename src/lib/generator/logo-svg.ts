/**
 * Makes an SVG logo stand on its own, so it looks on the card as it does on the site.
 *
 * On its page a drawing leans on things around it: gradients and symbols defined in another <svg>,
 * colours from stylesheets, custom properties and currentColor. All of that is written into the
 * drawing here. The result is markup for the SVG sanitiser, which restores the case of the names.
 */
import type { Styles } from "./css";
import { hexOf, over, parseCssColor, urlIn, type Rgba } from "./css-color";
import { findClose, readTag, walk, type El } from "./dom";

export interface SvgContext {
  /** Styles that reach the drawing: the page's for an inline SVG, its own <style> for a file. */
  styles: Styles;
  /** The inline SVG's place in the page. */
  el?: El;
  /** The page, to look up parts defined elsewhere in it. */
  root?: El;
  /** Stands for currentColor, and for a colour that cannot be worked out. */
  ink: string;
  /** Colour behind the logo: half-transparent text colours are flattened onto it. */
  base: Rgba;
}
export interface LiftedSvg {
  svg: string;
  /** Parts the drawing needs that could not be carried over. */
  lost: string[];
}

const COLOURS = ["fill", "stroke", "stop-color"];
const OTHERS = [
  "fill-opacity", "stroke-opacity", "stop-opacity", "opacity", "fill-rule", "clip-rule", "stroke-width", "stroke-linecap", "stroke-linejoin",
  "stroke-dasharray", "stroke-miterlimit", "display", "visibility", "clip-path", "mask",
  "font-family", "font-size", "font-weight", "font-style", "letter-spacing", "text-anchor",
];
const BAKED = new Set([...COLOURS, ...OTHERS]);
const REFS = new Set(["clip-path", "mask"]);
const SHAPE = /<(?:path|rect|circle|ellipse|line|polyline|polygon|text|use)\b/gi;
const MAX_REFS = 40;
const MAX_TAGS = 20_000;
const MAX_DEPTH = 200;
/** Characters written for one drawing: a stylesheet can give every shape a value far longer than the shape. */
const MAX_WRITTEN = 1_000_000;

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

/** The text of the drawing's own <style> elements. */
export function ownStyle(svg: string): string {
  let css = "";
  for (let at = svg.search(/<style\b/i); at !== -1; ) {
    const open = svg.indexOf(">", at);
    const close = open === -1 ? -1 : svg.indexOf("</style", open);
    if (close === -1) break;
    css += svg.slice(open + 1, close).replace(/<!\[CDATA\[|\]\]>/g, "") + "\n";
    at = svg.indexOf("<style", close);
  }
  return css;
}

/** Did the sanitiser have to drop a part of the drawing? */
export function lostInCleaning(before: string, after: string): boolean {
  return [SHAPE, /\sd="/gi, /url\(#/gi].some((re) => count(after, re) < count(before, re));
}

export function liftSvg(source: string, ctx: SvgContext): LiftedSvg {
  const { styles, ink } = ctx;
  const lost = new Set<string>();
  /** Ids get new, plain names: generated ones ("_R_1_", ":r3:") are not accepted by the sanitiser. */
  const names = new Map<string, string>();
  const defined = new Set<string>();
  const wanted = new Set<string>();
  const rename = (id: string) => {
    if (!names.has(id)) names.set(id, `p${names.size}`);
    return names.get(id)!;
  };
  const refer = (id: string) => {
    wanted.add(id);
    return rename(id);
  };
  let painted = false;
  let symbolBox: string | undefined;
  let tags = 0;
  let written = 0;

  const main = rewrite(source, ctx.el?.parent ?? null, ink);
  let defs = "";
  let looked = 0;
  for (const id of wanted) { // grows while parts are brought in
    if (defined.has(id)) continue;
    const home = looked++ < MAX_REFS ? definedIn(id) : undefined;
    // A borrowed part takes its currentColor from the place that uses it, not from where it is written.
    if (home) defs += rewrite(home.svg!, home.parent, ink, id).inner;
    if (!defined.has(id)) lost.add(`#${id}`);
  }

  const attrs = main.attrs;
  let box = attrs.viewbox;
  if (!box && symbolBox && !(parseFloat(attrs.width) && parseFloat(attrs.height))) {
    const [, , w, h] = symbolBox.trim().split(/[\s,]+/);
    box = `0 0 ${w} ${h}`;
  }
  const size = ["width", "height", "preserveaspectratio"].flatMap((k) => (attrs[k] ? [` ${k}="${escapeAttr(attrs[k])}"`] : [])).join("");
  // Only the root's size survives the sanitiser, so what it says about painting moves to a group inside.
  let group = main.paint;
  // Nothing in the drawing has a colour: the page gave it one in a way that was not seen.
  if (!painted && ctx.el) group = `${group.replace(/ fill="[^"]*"/, "")} fill="${ink}"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"${box ? ` viewBox="${escapeAttr(box)}"` : ""}${size}>${defs ? `<defs>${defs}</defs>` : ""}<g${group}>${main.inner}</g></svg>`;
  return { svg, lost: [...lost] };

  /** The <svg> of the page that holds an element with this id. */
  function definedIn(id: string): El | undefined {
    let home: El | undefined;
    if (ctx.root) walk(ctx.root, (el) => {
      if (!home && el.svg && (el.svg.includes(`id="${id}"`) || el.svg.includes(`id='${id}'`))) home = el;
      return !home;
    });
    return home;
  }

  /** Writes out a drawing with its styling resolved; with `only`, just the element of that id. */
  function rewrite(text: string, above: El | null, hostInk: string, only?: string): { attrs: Record<string, string>; paint: string; inner: string } {
    const root = { attrs: {} as Record<string, string>, paint: "" };
    let inner = "";
    let cur: El | null = above;
    let top: El | null = null;
    let inside: El | null = null; // the element asked for by `only`, while it is open
    const emit = (s: string) => {
      if (only && !inside) return;
      if ((written += s.length) > MAX_WRITTEN) lost.add("too long");
      else inner += s;
    };
    let depth = 0;
    let i = 0;
    while (i < text.length) {
      const lt = text.indexOf("<", i);
      if (lt === -1) break;
      if (lt > i && top) emit(text.slice(i, lt));
      if (text[lt + 1] === "!" || text[lt + 1] === "?") {
        const end = text.startsWith("<!--", lt) ? text.indexOf("-->", lt) + 2 : text.indexOf(">", lt);
        if (end < lt + 1) break;
        i = end + 1;
        continue;
      }
      if (text[lt + 1] === "/") {
        const end = text.indexOf(">", lt);
        if (end === -1) break;
        i = end + 1;
        const name = text.slice(lt + 2, end).trim().toLowerCase();
        let open: El | null = cur;
        while (open && open !== above && open.tag !== name) open = open.parent;
        if (!open || open === above) continue;
        if (open === top) break;
        emit(`</${outTag(name)}>`);
        if (open === inside) return { ...root, inner };
        while (cur !== open.parent) { cur = cur!.parent; depth--; }
        continue;
      }
      if (++tags > MAX_TAGS || depth > MAX_DEPTH || !styles.budget.spend(10)) { lost.add("too many elements"); break; }
      const t = readTag(text, lt + 1, Infinity);
      styles.budget.spend((t.end - i) >> 3);
      i = t.end;
      if (/^(style|title|desc|metadata)$/.test(t.tag)) {
        const close = t.selfClose ? i : findClose(text, t.tag, i);
        if (close === -1) break;
        i = t.selfClose ? i : text.indexOf(">", close) + 1 || text.length;
        continue;
      }
      const el: El = { tag: t.tag, attrs: t.attrs, classes: (t.attrs.class ?? "").split(/\s+/).filter(Boolean).slice(0, 120), parent: cur, children: [], textLength: 0 };
      if (!top) {
        // The page's own element stands for the root, so rules that look at its neighbours match.
        top = !only && ctx.el ? ctx.el : el;
        cur = top;
        root.attrs = t.attrs;
        root.paint = paintOf(top, top, hostInk, true);
        if (t.selfClose) break;
        continue;
      }
      cur?.children.push(el);
      if (only && !inside && t.attrs.id === only) inside = el;
      // Pictures, HTML and nested drawings do not get through the sanitiser in one piece.
      if ((!only || inside) && /^(image|foreignobject|svg)$/.test(t.tag)) lost.add(`<${t.tag}>`);
      if (!only || inside) emit(`<${outTag(t.tag)}${attrsOf(el, top, hostInk)}${t.selfClose ? "/>" : ">"}`);
      if (!t.selfClose) { cur = el; depth++; }
      else if (el === inside) return { ...root, inner };
    }
    // Close what the markup left open.
    for (let e = cur; e && e !== top && e !== above && (!only || inside); e = e.parent) {
      emit(`</${outTag(e.tag)}>`);
      if (e === inside) break;
    }
    // The page's element is shared with other readers of the tree: leave it as it was.
    if (top && top === ctx.el) top.children = [];
    return { ...root, inner };
  }

  function attrsOf(el: El, top: El, hostInk: string): string {
    let out = "";
    for (const [k, v] of Object.entries(el.attrs)) {
      if (k === "id") { defined.add(v); out += ` id="${rename(v)}"`; continue; }
      if (k === "href" || k === "xlink:href") {
        if (el.attrs.href && k !== "href") continue; // the old spelling next to the new one
        if (v.startsWith("#") && v.length > 1) out += ` href="#${refer(v.slice(1))}"`;
        else if (el.tag === "use") lost.add("<use> of another file");
        continue;
      }
      if (k === "class" || k === "style" || BAKED.has(k)) continue;
      out += ` ${k}="${escapeAttr(v)}"`;
    }
    if (el.tag === "symbol") symbolBox ??= el.attrs.viewbox;
    return out + paintOf(el, top, hostInk);
  }

  /** Everything that decides how an element is painted, from stylesheets, style="" and attributes, as attributes. */
  function paintOf(el: El, top: El, hostInk: string, isRoot = false): string {
    let out = "";
    const declared = styles.declared(el);
    for (const prop of BAKED) {
      const written = declared.get(prop) ?? el.attrs[prop] ?? (isRoot && COLOURS.includes(prop) && el.parent ? styles.inherited(el.parent, prop) : undefined);
      if (!written) continue;
      const v = styles.resolve(written, styles.vars(el)).trim();
      // Faded out by a stylesheet: the start of an entrance animation, not how the logo looks.
      if (prop === "opacity" && declared.has(prop) && parseFloat(v) === 0) continue;
      const value = COLOURS.includes(prop) || REFS.has(prop) ? paintValue(v, el, top, hostInk, COLOURS.includes(prop)) : /^(inherit|unset|initial|revert)?$/i.test(v) ? undefined : v;
      if (value === undefined) continue;
      if ((prop === "fill" || prop === "stroke") && value !== "none") painted = true;
      out += ` ${prop}="${escapeAttr(value)}"`;
    }
    const blend = styles.get(el, "mix-blend-mode");
    styles.budget.spend(out.length >> 3);
    return blend && /^[a-z-]+$/i.test(blend) ? `${out} style="mix-blend-mode:${blend}"` : out;
  }

  function paintValue(v: string, el: El, top: El, hostInk: string, colour: boolean): string | undefined {
    if (/^(inherit|unset|initial|revert)$/i.test(v)) return undefined;
    if (/^none$/i.test(v)) return "none";
    if (/^url\(/i.test(v)) {
      const address = urlIn(v);
      const id = address?.slice(address.indexOf("#") + 1, address.includes("#") ? undefined : 0);
      if (id) return `url(#${refer(id)})`;
      lost.add(v.slice(0, 60));
      return "none";
    }
    if (!colour) return v;
    if (/^currentcolor$/i.test(v)) return inkAt(el, top, hostInk);
    const c = parseCssColor(v);
    if (!c) return hostInk;
    return c.a >= 1 ? hexOf(c) : c.a <= 0 ? "none" : `rgba(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)},${Math.round(c.a * 1000) / 1000})`;
  }

  /** currentColor inside the drawing: a `color` set on the way up to its root, else the logo's ink. */
  function inkAt(el: El, top: El, hostInk: string): string {
    for (let e: El | null = el; e && e !== top; e = e.parent) {
      const c = parseCssColor(styles.get(e, "color") ?? e.attrs.color);
      if (c) return hexOf(over(c, ctx.base));
    }
    return hostInk;
  }
}

/** The sanitiser drops links with all they hold; as a group the drawing inside stays. */
const outTag = (tag: string) => (tag === "a" ? "g" : tag);
