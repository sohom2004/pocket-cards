/**
 * Image uploads: validation by magic bytes, SVG sanitisation, storage in data/uploads.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { looksMalicious, sanitizeSvg, decodeEntities } from "../generator/sanitize";
import { readBox } from "../generator/svg-numbers";
import { mutate, nowIso, readDb, uploadsDir } from "./db";
import { badRequest } from "./http";
import { newId } from "./ids";
import { getObject, putObject, supabaseConfig } from "./supabase";

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const UPLOAD_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

type Kind = { mime: string; ext: string };

export function sniffImage(buf: Uint8Array): Kind | null {
  const b = buf;
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return { mime: "image/png", ext: "png" };
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  // SVG: text whose first element is <svg (after BOM, xml decl, comments, doctype).
  const head = new TextDecoder("utf-8", { fatal: false }).decode(b.subarray(0, 2048)).replace(/^﻿/, "");
  const stripped = head.replace(/^\s*(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*|<!doctype[^>[]*>\s*)*/i, "");
  if (/^<svg[\s>]/i.test(stripped)) return { mime: "image/svg+xml", ext: "svg" };
  return null;
}

const ROOT_ATTRS = ["viewBox", "width", "height", "preserveAspectRatio", "fill"];

/** Rebuild an uploaded SVG document from sanitised parts. Throws 400 on unsafe/empty input. */
export function sanitizeUploadedSvg(text: string): string {
  if (looksMalicious(text)) throw badRequest("unsafe_svg", "SVG contains scripts, event handlers or external references");
  // Two searches: one pattern for the whole tag reads the rest of the file again at every "<svg".
  const at = text.search(/<svg\b/i);
  const start = at === -1 ? 0 : text.indexOf(">", at) + 1;
  if (!start) throw badRequest("invalid_image");
  const root = text.slice(at + 4, Math.min(start - 1, at + 10_000));
  const attrs: string[] = [];
  for (const name of ROOT_ATTRS) {
    const m = root.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
    const v = m ? decodeEntities(m[1] ?? m[2] ?? "") : "";
    // A browser might make something of a box that is not understood here, and the drawing is checked for its box.
    if (name === "viewBox" && !readBox(v)) continue;
    if (v && /^[\w\s.,%#-]+$/.test(v)) attrs.push(`${name}="${v}"`);
  }
  const given = (name: string) => attrs.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 2, -1) ?? "";
  const box = readBox(given("viewBox")) ?? readBox(`0 0 ${parseFloat(given("width"))} ${parseFloat(given("height"))}`) ?? undefined;
  const end = text.toLowerCase().lastIndexOf("</svg>");
  const inner = sanitizeSvg(text.slice(start, end > start ? end : undefined), { maxLength: 3_000_000, maxElements: 20000, box });
  if (!inner) throw badRequest("invalid_image", "SVG has no drawable content after sanitising");
  return `<svg xmlns="http://www.w3.org/2000/svg" ${attrs.join(" ")}>${inner}</svg>`;
}

export async function saveUpload(ownerId: string, file: File): Promise<{ id: string; url: string }> {
  if (file.size > MAX_UPLOAD_BYTES) throw badRequest("file_too_large", "Max 4 MB");
  if (file.size === 0) throw badRequest("empty_file");
  return saveImageBuffer(ownerId, Buffer.from(await file.arrayBuffer()), file.name);
}

/** Validate (magic bytes), sanitise SVG and store an image. Used for user uploads and downloaded site logos. */
export async function saveImageBuffer(ownerId: string, input: Buffer, name?: string): Promise<{ id: string; url: string }> {
  if (input.length > MAX_UPLOAD_BYTES) throw badRequest("file_too_large", "Max 4 MB");
  if (input.length === 0) throw badRequest("empty_file");
  let data: Buffer = input;
  const kind = sniffImage(data);
  if (!kind) throw badRequest("unsupported_type", "PNG, JPG, WebP or SVG only");
  if (kind.ext === "svg") data = Buffer.from(sanitizeUploadedSvg(data.toString("utf8")), "utf8");
  const id = newId();
  const cfg = supabaseConfig();
  if (cfg) await putObject(cfg, `${id}.${kind.ext}`, data, kind.mime);
  else {
    await fs.mkdir(uploadsDir(), { recursive: true });
    await fs.writeFile(path.join(uploadsDir(), `${id}.${kind.ext}`), data);
  }
  await mutate((db) => {
    db.uploads.push({
      id,
      ownerId,
      mime: kind.mime,
      ext: kind.ext,
      size: data.length,
      originalName: name ? name.slice(0, 200) : undefined,
      createdAt: nowIso(),
    });
  });
  return { id, url: `/api/files/${id}` };
}

export async function getUploadMeta(id: string) {
  if (!UPLOAD_ID_RE.test(id)) return null;
  const find = (db: Awaited<ReturnType<typeof readDb>>) => db.uploads.find((u) => u.id === id) ?? null;
  // Two requests can share one website read: the logo may have been saved by the other one after this one read the store.
  return find(await readDb()) ?? (supabaseConfig() ? find(await readDb({ latest: true })) : null);
}

export function uploadPath(meta: { id: string; ext: string }): string {
  return path.join(uploadsDir(), `${meta.id}.${meta.ext}`);
}

export async function readUpload(id: string): Promise<{ data: Buffer; mime: string } | null> {
  const meta = await getUploadMeta(id);
  if (!meta) return null;
  try {
    const cfg = supabaseConfig();
    const data = cfg ? await getObject(cfg, `${meta.id}.${meta.ext}`) : await fs.readFile(uploadPath(meta));
    return data ? { data, mime: meta.mime } : null;
  } catch {
    return null;
  }
}
