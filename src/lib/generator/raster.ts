/**
 * The one place that opens a raster picture from outside (a website's, or one somebody uploads): it lets only
 * PNG, JPEG, WebP and AVIF through, by their first bytes, limits the memory a picture may take, and opens one at a time.
 * An SVG never gets here: `sharp` would draw it inside the server, for as long as the drawing likes; svg-pixels.ts
 * does that in a process that can be stopped.
 *
 * `shrinkPicture` is what every picture goes through before it is stored.
 *
 * `sharp` is what Next.js itself uses for images; it arrives as an optional dependency of `next`, so it is loaded on demand.
 */
import type { Sharp, SharpConstructor } from "sharp";
import { currentRequest } from "./svg-pixels";
import { done, newQueue, turn, type Queue } from "./turns";

export type RasterKind = "png" | "jpeg" | "webp" | "avif";

/** The file exists, but no picture can be made of it. Asking again would not help. The message is for the person who sent it. */
export class UnusablePicture extends Error {
  constructor(message: string, readonly code: "picture_unreadable" | "picture_too_large" = "picture_unreadable") { super(message); }
}

/** Too many pictures are waiting. The same one can go through a moment later. */
export class PicturesBusy extends Error {
  constructor() { super("The server is working on many pictures at the moment. Please try again in a minute."); }
}

const MEGA = 1_000_000;
/**
 * Pixels accepted. A JPEG as cameras write it is made smaller while it is read: 50 megapixels take 20 MB. An AVIF is
 * unpacked in full, about 19 bytes for a pixel. Freed memory partly stays with the process, so the limits count even
 * though pictures are opened one after the other: 30 of the worst in a row level off at 550 MB.
 */
const MAX_PIXELS = { jpeg: 52 * MEGA, png: 30 * MEGA, webp: 26 * MEGA, avif: 9 * MEGA } satisfies Record<RasterKind, number>;
/** Files that do not bring the finished picture from top to bottom (interlaced PNG, progressive JPEG) are kept in memory as a whole. */
const MAX_IN_PASSES = { jpeg: 16 * MEGA, png: 12 * MEGA };
const SECONDS = 5;
/** One read of a website opens up to six at the same time. One picture takes at most a second or so. */
const LIMITS = { waiting: 60, perUser: 12, ms: 8000 };

const text = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

/** What a file is by its first bytes; null when it is none of the four. */
export function rasterKind(b: Uint8Array): RasterKind | null {
  if (text(b, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (text(b, 0, 4) === "RIFF" && text(b, 8, 12) === "WEBP") return "webp";
  // The first box: its length (a small number, so no text file starts like this), "ftyp", the main brand, a version, more brands.
  const size = b[0] === 0 && b[1] === 0 ? b[2] * 256 + b[3] : 0;
  if (size >= 16 && b.length >= size && text(b, 4, 8) === "ftyp") {
    for (let i = 8; i + 4 <= Math.min(size, 128); i += i === 8 ? 8 : 4) if (/^avi[fs]$/.test(text(b, i, i + 4))) return "avif";
  }
  return null;
}

/** Moving PNGs say so in a block before the picture data. */
function movingPng(b: Buffer): boolean {
  for (let i = 8, n = 0; i + 8 <= b.length && n < 200; i += b.readUInt32BE(i) + 12, n++) {
    const name = b.toString("latin1", i + 4, i + 8);
    if (name === "acTL") return true;
    if (name === "IDAT") return false;
  }
  return false;
}

/**
 * Is this a JPEG that is read in strips from top to bottom? Its frame has to be a plain one, and the first scan has
 * to bring all colours of that frame: with a scan for each colour the whole picture is unpacked before the first
 * line is out. Whatever is not understood on the way there counts as no.
 */
function inStrips(b: Buffer): boolean {
  let colours = 0;
  for (let i = 2, n = 0; i + 10 <= b.length && b[i] === 0xff && n < 500; n++) {
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; } // filling
    // Marks without a length: what follows would be read from another place than the decoder reads it.
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd9)) return false;
    const frame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (frame && (colours || marker > 0xc1)) return false;
    if (frame) colours = b[i + 9];
    if (marker === 0xda) return colours > 0 && b[i + 4] === colours;
    i += 2 + b.readUInt16BE(i + 2);
  }
  return false;
}

const SCAN = Buffer.from([0xff, 0xda]), END = Buffer.from([0xff, 0xd9]);
/** Part of the height that has to be there for a picture without its end to count as whole. */
const NEARLY = 0.95;

/**
 * Some apps leave the end mark off a JPEG, or lose the last few bytes. With the mark put back, the file is taken when
 * all but the last rows are read without a fault. A progressive one shows every loss in the whole picture, so it
 * may lack the mark alone. Anything else stays as it was sent, and is refused as cut off.
 */
async function withEnd(data: Buffer, open: SharpConstructor, size: { width: number; height: number; max: number }): Promise<Buffer> {
  if (data.lastIndexOf(END) > data.lastIndexOf(SCAN)) return data;
  const ended = Buffer.concat([data, END]);
  const top = { left: 0, top: 0, width: size.width, height: Math.ceil(size.height * NEARLY) };
  const whole = await open(ended, { limitInputPixels: size.max, failOn: "warning", sequentialRead: true }).extract(top).resize(16).timeout({ seconds: SECONDS }).toBuffer().then(() => true, () => false);
  return whole ? ended : data;
}

function maxPixels(b: Buffer, kind: RasterKind): number {
  if (kind === "jpeg") return inStrips(b) ? MAX_PIXELS.jpeg : MAX_IN_PASSES.jpeg;
  if (kind === "png") return b[28] === 0 ? MAX_PIXELS.png : MAX_IN_PASSES.png;
  return MAX_PIXELS[kind];
}

/** Kept outside the module: Next.js may load it once per route, and the memory is shared by all of them. */
const g = globalThis as typeof globalThis & { __pcRaster?: Queue };
const queue = (g.__pcRaster ??= newQueue());

interface Opened { image: Sharp; kind: RasterKind; width: number; height: number }

/**
 * Opens a picture and hands it to `job` when it is this user's turn (the user of `drawingFor`). Rejects with
 * UnusablePicture when it is none, too large or cut off, and with PicturesBusy when too many are waiting.
 */
export async function withRaster<T>(data: Buffer, job: (picture: Opened) => Promise<T>): Promise<T> {
  const kind = rasterKind(data);
  if (!kind) throw new UnusablePicture("This file is not a PNG, JPG or WebP picture.");
  const request = currentRequest();
  if (!(await turn(queue, request?.who ?? "", LIMITS))) {
    if (request) request.missed = "not tried";
    console.warn("[pictures] too many pictures are waiting; one was not opened");
    throw new PicturesBusy();
  }
  try {
    const sharp = (await import("sharp")).default;
    sharp.cache(false); // it would hold on to the last pictures
    const max = maxPixels(data, kind);
    // The size is compared here, to say what is wrong; sharp's own limit stands behind it.
    const { width, height } = await sharp(data, { limitInputPixels: false }).metadata().catch(() => { throw new UnusablePicture("This picture could not be read. The file may be damaged."); });
    if (width * height > max) throw new UnusablePicture(`This picture is too large (${width} × ${height}). Please make it smaller, for example 2000 pixels wide.`, "picture_too_large");
    // Small faults are read over, as a browser does. A file that ends too early would leave half a picture on the card.
    const file = kind === "jpeg" ? await withEnd(data, sharp, { width, height, max }) : data;
    return await job({ image: sharp(file, { limitInputPixels: max, failOn: "truncated" }), kind, width, height });
  } finally {
    done(queue);
  }
}

/* ------------------------------ Making it smaller ------------------------------ */

/** What a picture is for; "any" when nobody said. */
export type PictureUse = "logo" | "photo" | "any";

/** Longest side in pixels. A card is printed at 1050 × 600 (3.5 × 2 in at 300 dpi), so a photo keeps half as much again. */
const LONGEST = { photo: 1600, logo: 1024 };
/** Lettering and flat colours stay exact, unless that takes a much larger file. */
const EXACT_BYTES = 300 * 1024;
/** A new file has to be this much smaller to be worth replacing the original. */
const GAIN = { share: 0.9, bytes: 4 * 1024 };

/**
 * The picture as it is stored: no larger than a card needs, upright, and without the notes a camera leaves in the
 * file (place, owner). A file that is small already is kept as it is, and so is a moving picture.
 */
export async function shrinkPicture(data: Buffer, use: PictureUse): Promise<Buffer> {
  return withRaster(data, async ({ image, kind, width, height }) => {
    const { pages = 1, hasAlpha, orientation = 1, exif, xmp, iptc } = await image.metadata();
    if ((kind === "webp" && pages > 1) || (kind === "png" && movingPng(data))) return data;
    const sharp = (await import("sharp")).default;
    try {
      const longest = use === "logo" ? LONGEST.logo : LONGEST.photo;
      // Read to the end in any case: a file that was cut off is refused here, not found out on the card.
      const { data: px, info } = await image.autoOrient().resize(longest, longest, { fit: "inside", withoutEnlargement: true }).toColourspace("srgb").timeout({ seconds: SECONDS }).raw().toBuffer({ resolveWithObject: true });
      const raw = () => sharp(px, { raw: { width: info.width, height: info.height, channels: info.channels } });
      // Nobody said what it is: a picture with see-through parts is a logo or a drawing.
      const mark = use === "logo" || (use === "any" && hasAlpha && !(await raw().stats()).isOpaque);
      const most = mark ? LONGEST.logo : LONGEST.photo;
      const longer = Math.max(width, height) / most;
      const clean = kind !== "avif" && orientation === 1 && !exif && !xmp && !iptc;
      if (clean && longer <= 1 && kind === "webp") return data; // coded once is enough
      const small = () => raw().resize(most, most, { fit: "inside", withoutEnlargement: true }).timeout({ seconds: SECONDS });
      // A photo in a PNG takes a byte and more for each pixel; without loss it stays that large.
      const exact = kind === "png" && data.length < width * height * 0.5 ? await small().webp({ lossless: true }).toBuffer() : null;
      const out = exact && exact.length <= EXACT_BYTES ? exact : await small().webp({ quality: mark ? 90 : 82, alphaQuality: 100 }).toBuffer();
      const gained = out.length < data.length * GAIN.share && data.length - out.length >= GAIN.bytes;
      // A flat drawing can take less as a large file than as a small one with softened edges.
      return clean && (longer <= 1 ? !gained : longer <= 2 && out.length >= data.length) ? data : out;
    } catch (e) {
      throw new UnusablePicture(`This picture could not be read (${(e as Error).message.split("\n")[0].slice(0, 60)}).`);
    }
  });
}
