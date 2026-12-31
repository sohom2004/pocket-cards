/**
 * Image uploads: validation by magic bytes, SVG sanitisation, pictures made as small as a card needs (raster.ts),
 * storage in data/uploads.
 */
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { PicturesBusy, rasterKind, shrinkPicture, UnusablePicture, type PictureUse } from "../generator/raster";
import { looksMalicious, sanitizeSvg, decodeEntities } from "../generator/sanitize";
import { drawingFor } from "../generator/svg-pixels";
import { readBox } from "../generator/svg-numbers";
import { mutate, nowIso, readDb, uploadsDir } from "./db";
import { MAX_UPLOAD_BYTES } from "../picture-limits";
import { badRequest, HttpError } from "./http";
import { newId } from "./ids";
import { getObject, putObject, supabaseConfig } from "./supabase";

export const UPLOAD_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

type Kind = { mime: string; ext: string };

const RASTER = { png: { mime: "image/png", ext: "png" }, jpeg: { mime: "image/jpeg", ext: "jpg" }, webp: { mime: "image/webp", ext: "webp" }, avif: null } as const;

export function sniffImage(b: Uint8Array): Kind | null {
  const raster = rasterKind(b);
  if (raster) return RASTER[raster];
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
  try {
    const data = Buffer.from(await file.arrayBuffer());
    return await drawingFor({ who: ownerId }, () => saveImageBuffer(ownerId, data, file.name));
  } catch (e) {
    if (e instanceof PicturesBusy) throw new HttpError(503, "pictures_busy", e.message);
    throw e instanceof UnusablePicture ? badRequest(e.code, e.message) : e;
  }
}

/** Owner of what is read from websites. Everyone shares those files, so the same picture is stored once. */
export const SHARED = "system";

/** Validate (magic bytes), sanitise SVG, shrink a raster picture for its `use` and store it. For user uploads and pictures of websites. */
export async function saveImageBuffer(ownerId: string, input: Buffer, name?: string, use: PictureUse = "any"): Promise<{ id: string; url: string }> {
  if (input.length > MAX_UPLOAD_BYTES) throw badRequest("file_too_large", "Max 4 MB");
  if (input.length === 0) throw badRequest("empty_file");
  const given = sniffImage(input);
  if (!given) throw badRequest("unsupported_type", "PNG, JPG, WebP or SVG only");
  const data = given.ext === "svg" ? Buffer.from(sanitizeUploadedSvg(input.toString("utf8")), "utf8") : await shrinkPicture(input, use);
  const kind = given.ext === "svg" ? given : sniffImage(data)!;
  // The same site under another address (?x=1, ?x=2) brings the same pictures.
  const hash = ownerId === SHARED ? createHash("sha256").update(data).digest("hex") : undefined;
  const same = hash ? (await readDb()).uploads.find((u) => u.hash === hash && u.ownerId === SHARED) : undefined;
  if (same && (await readUpload(same.id))) return { id: same.id, url: `/api/files/${same.id}` };
  // The record is there but its file is lost: written again under its id, it also comes back on the cards that show it.
  const id = same?.id ?? newId();
  const cfg = supabaseConfig();
  if (cfg) await putObject(cfg, `${id}.${kind.ext}`, data, kind.mime);
  else {
    await fs.mkdir(uploadsDir(), { recursive: true });
    await fs.writeFile(path.join(uploadsDir(), `${id}.${kind.ext}`), data);
  }
  if (!same) await mutate((db) => {
    db.uploads.push({
      id,
      ownerId,
      mime: kind.mime,
      ext: kind.ext,
      size: data.length,
      originalName: name ? name.slice(0, 200) : undefined,
      createdAt: nowIso(),
      ...(hash ? { hash } : {}),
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
