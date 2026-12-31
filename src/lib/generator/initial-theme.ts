/**
 * Many sites set "dark" or "light" on <html> from a small inline script before the first paint.
 * The scripts are read as text, never run: the theme that a first-time visitor with a light system
 * gets is put on <html>, where the CSS looks for it.
 */
import type { El } from "./dom";

interface Theme { on: string[]; value: string }

/** next-themes since 0.3: `(…)("class","theme","system",null,["light","dark"],…)`. */
function nextThemes(html: string): Theme | null {
  const m = html.match(/\}\)\(("[a-z-]{2,30}"|\[[^\]]{0,80}\]),"[^"]{0,60}","([\w-]{0,30})",(null|"[\w-]{0,30}"),\[[^\]]{0,300}\],(null|\{[^{}]{0,300}\})/);
  if (!m) return null;
  const wanted = m[3] !== "null" ? m[3].slice(1, -1) : m[2];
  const theme = !wanted || wanted === "system" ? "light" : wanted;
  let value = theme;
  try {
    const map = JSON.parse(m[4]) as Record<string, unknown> | null;
    if (typeof map?.[theme] === "string") value = map[theme] as string;
  } catch { /* keep the plain name */ }
  return { on: m[1].match(/[a-z-]{2,30}/g) ?? [], value };
}

/** next-themes before 0.3: `if('system'===e||(!e&&false)){…}else{c.add('dark')}`; the flag says whether the system decides. */
function olderNextThemes(html: string): Theme | null {
  const m = html.match(/\|\|\(!e&&(true|false)\)\)\{/);
  if (!m) return null;
  const code = html.slice(m.index, m.index! + 1200);
  const named = html.slice(Math.max(0, m.index! - 300), m.index).match(/n='(data-[\w-]{1,40})'/);
  const set = [...code.matchAll(/else\{(?:c\.add\('([\w-]{1,40})'\)|d\[s\]\(n,\s?'([\w-]{1,40})'\))/g)].map((x) => x[1] ?? x[2]);
  const value = m[1] === "true" ? set.find((v) => /light/.test(v)) ?? "light" : set.at(-1);
  return value ? { on: [named?.[1] ?? "class"], value } : null;
}

/** @nuxtjs/color-mode: `getStorageValue("localStorage","nuxt-color-mode")||"dark"`. */
function nuxtColorMode(html: string): Theme | null {
  const m = html.match(/"nuxt-color-mode"\)\|\|"([\w-]{1,30})"/);
  if (!m) return null;
  const theme = m[1] === "system" ? "light" : m[1];
  return { on: ["class"], value: `${theme} ${theme}-mode` };
}

/** Hand-written: `let theme = 'dark'; … setAttribute('data-theme', theme)`. */
function handWritten(html: string): Theme | null {
  // Two searches: one pattern for both reads on for 1500 characters at every "documentElement".
  for (const set of html.matchAll(/\.setAttribute\(\s{0,20}["'](data-[\w-]{1,40})["']\s{0,20},\s{0,20}(\w{1,30})\s{0,20}\)/g)) {
    const before = html.slice(Math.max(0, set.index - 1500), set.index);
    const root = before.lastIndexOf("documentElement");
    if (root < 0) continue;
    const start = html.slice(Math.max(0, set.index - before.length + root - 200), set.index + set[0].length).match(new RegExp(`\\b(?:let|var)\\s+${set[2]}\\s*=\\s*["'](dark|light)["']`));
    return start ? { on: [set[1]], value: start[1] } : null;
  }
  return null;
}

/** What a client-rendered app hands to its theme provider, `defaultTheme:"dark"`, else what that falls back to: `defaultTheme:t="dark"`. */
export const appTheme = (js: string): string | undefined => (js.match(/\bdefaultTheme:\s?["'`](\w{1,20})["'`]/) ?? js.match(/\bdefaultTheme:[\w$]{1,30}=["'`](\w{1,20})["'`]/))?.[1];

export function applyInitialTheme(root: El, html: string): void {
  const el = root.children.find((c) => c.tag === "html");
  const theme = nextThemes(html) ?? olderNextThemes(html) ?? nuxtColorMode(html) ?? handWritten(html);
  if (!theme || !el) return;
  for (const a of theme.on) {
    if (a === "class") el.classes.push(...theme.value.split(/\s+/).filter((c) => c && !el.classes.includes(c)));
    else if (a.startsWith("data-")) el.attrs[a] = theme.value;
  }
}
