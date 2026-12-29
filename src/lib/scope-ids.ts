/**
 * Ids are shared by the whole page, and cards by different people stand on it together. Every id in a
 * drawing and everything that points at one gets the drawing's own prefix, so it only ever finds its own
 * parts: a name that is not in the drawing leads nowhere.
 */

const TAG = /<[a-z](?:"[^"<]*"|'[^'<]*'|[^<>"'])*>/gi;
const ATTRIBUTE = /([^\s=<>"'/]+)(\s*=\s*)("[^"]*"|'[^']*')/g;
/** A reference in a paint, a mask or a style, with the quotes that may stand around it. */
const URL_REF = /(url\(\s*(?:["']|&quot;|&apos;|&#39;)?\s*#)/gi;
const ARIA_IDS = /^aria-(?:labelledby|describedby|details|controls|owns|flowto|errormessage|activedescendant)$/;

/** `markup` is sanitised SVG; `prefix` starts with a letter and is unique on the page. */
export function scopeIds(markup: string, prefix: string): string {
  return markup.replace(TAG, (tag) => tag.replace(ATTRIBUTE, (_, name: string, equals: string, quoted: string) => {
    const quote = quoted[0], value = quoted.slice(1, -1), key = name.toLowerCase();
    const scoped = key === "id" ? prefix + value.trim()
      : key === "href" || key === "xlink:href" ? value.replace(/^\s*#/, `#${prefix}`)
      : ARIA_IDS.test(key) ? value.trim().split(/\s+/).map((id) => prefix + id).join(" ")
      : value.replace(URL_REF, `$1${prefix}`);
    return `${name}${equals}${quote}${scoped}${quote}`;
  }));
}
