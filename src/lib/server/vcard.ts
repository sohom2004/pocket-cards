/** vCard 3.0 / 4.0 serialisation with RFC 6350 escaping and line folding. */
import type { Card } from "../types";

const esc = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");

/** Fold lines at 75 octets (UTF-8 safe), continuation lines start with a space. */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const withScheme = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);

export function buildVCard(card: Card, opts: { version?: "3.0" | "4.0"; shareUrl?: string } = {}): string {
  const v = opts.version ?? "3.0";
  const c = card.spec.content;
  const name = c.name.trim() || card.name;
  const parts = name.split(/\s+/);
  const family = parts.length > 1 ? parts[parts.length - 1] : "";
  const given = parts.length > 1 ? parts.slice(0, -1).join(" ") : parts[0];
  const lines: string[] = ["BEGIN:VCARD", `VERSION:${v}`, `N:${esc(family)};${esc(given)};;;`, `FN:${esc(name)}`];
  if (v === "4.0") lines.push("KIND:individual");
  if (c.company) lines.push(`ORG:${esc(c.company)}`);
  if (c.title) lines.push(`TITLE:${esc(c.title)}`);
  if (c.email) lines.push(v === "4.0" ? `EMAIL;TYPE=work:${esc(c.email)}` : `EMAIL;TYPE=INTERNET,WORK:${esc(c.email)}`);
  if (c.phone) {
    const tel = c.phone.replace(/[^\d+]/g, "");
    lines.push(v === "4.0" ? `TEL;VALUE=uri;TYPE="cell,voice":tel:${tel}` : `TEL;TYPE=CELL,VOICE:${esc(c.phone)}`);
  }
  if (c.website) lines.push(`URL:${esc(withScheme(c.website))}`);
  if (c.address) lines.push(`ADR;TYPE=WORK:;;${esc(c.address)};;;;`);
  for (const s of c.socials ?? []) {
    if (!s.url) continue;
    lines.push(v === "4.0" ? `SOCIALPROFILE;TYPE=${s.platform}:${esc(withScheme(s.url))}` : `X-SOCIALPROFILE;TYPE=${s.platform}:${esc(withScheme(s.url))}`);
  }
  if (opts.shareUrl) lines.push(`URL;TYPE=card:${esc(opts.shareUrl)}`);
  if (c.tagline) lines.push(`NOTE:${esc(c.tagline)}`);
  lines.push(`REV:${new Date(card.updatedAt).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "")}`);
  lines.push("END:VCARD");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function vcardFilename(card: Card): string {
  const base = (card.spec.content.name || card.name).normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  return `${base || "contact"}.vcf`;
}
