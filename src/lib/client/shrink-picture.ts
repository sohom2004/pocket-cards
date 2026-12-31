/**
 * Makes a picture small enough to be sent, in the browser: a phone's photo is larger than a request may be.
 * The server (generator/raster.ts) still decides what is stored; this only spares it the size.
 */
import { MAX_UPLOAD_BYTES } from "../picture-limits";
import { loadImage } from "./color";

export type UploadUse = "logo" | "photo";

/** Longest side in pixels, the same as the server keeps (raster.ts). */
const LONGEST = { photo: 1600, logo: 1024 };
/** A file of this size is quick to send, and the server shrinks it better. */
const SMALL_BYTES = 1024 * 1024;
/** Enough for the parts of a PNG or WebP that come before its first pixels. */
const HEAD_BYTES = 256 * 1024;
/** Lettering shows the marks of compression sooner than a photo does. */
const QUALITY = { photo: 0.85, logo: 0.92 };

type Kind = "jpeg" | "png" | "webp";

/** What a file is by its first bytes, as names lie. Null for all that is left alone: drawings, moving pictures, anything unknown. */
function stillKind(b: Uint8Array): Kind | null {
  const text = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") return text(12, 4) === "VP8X" && b[20] & 2 ? null : "webp";
  if (text(1, 3) !== "PNG") return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 8 <= b.length; at += view.getUint32(at) + 12) {
    const part = text(at + 4, 4);
    if (part === "acTL") return null; // it moves
    if (part === "IDAT") break;
  }
  return "png";
}

/**
 * How the camera was held, by the note a WebP carries (1: upright, 1 to 8 as in Exif), and the same file without the
 * note. Chrome does not turn a WebP by it, other browsers may, and the copy loses it: so the turn is made here.
 */
async function withoutTurn(file: File): Promise<{ turn: number; image: Blob }> {
  const b = new Uint8Array(await file.arrayBuffer()), view = new DataView(b.buffer);
  const text = (at: number) => String.fromCharCode(...b.subarray(at, at + 4));
  for (let at = 12; at + 8 <= b.length; at += 8 + view.getUint32(at + 4, true) + (view.getUint32(at + 4, true) % 2)) {
    if (text(at) !== "EXIF") continue;
    const tiff = at + 8 + (text(at + 8) === "Exif" ? 6 : 0), little = b[tiff] === 0x49;
    const list = tiff + view.getUint32(tiff + 4, little);
    for (let i = 0, entry = list + 2; i < view.getUint16(list, little); i++, entry += 12) {
      if (view.getUint16(entry, little) !== 0x0112) continue;
      const turn = view.getUint16(entry + 8, little);
      view.setUint16(entry + 8, 1, little);
      return { turn, image: new Blob([b], { type: file.type }) };
    }
  }
  return { turn: 1, image: file };
}

/** Sets the canvas so that a picture drawn `w` × `h` stands upright on it. */
function turnCanvas(ctx: CanvasRenderingContext2D, turn: number, w: number, h: number): void {
  const to: Record<number, [number, number, number, number, number, number]> = {
    2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w],
  };
  if (to[turn]) ctx.setTransform(...to[turn]);
}

const encode = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));

/** How much of the canvas lets something through. */
function clearness(ctx: CanvasRenderingContext2D, w: number, h: number): "none" | "some" | "all" {
  const { data } = ctx.getImageData(0, 0, w, h);
  let clear = 0, empty = 0;
  for (let i = 3; i < data.length; i += 4) { if (data[i] < 255) clear++; if (!data[i]) empty++; }
  return !clear ? "none" : empty === w * h ? "all" : "some";
}

/** The picture drawn smaller and upright: the browser turns a JPEG the way its camera was held. */
async function redraw(file: File, kind: Kind, use: UploadUse): Promise<Blob | null> {
  const { turn, image } = kind === "webp" ? await withoutTurn(file) : { turn: 1, image: file };
  const url = URL.createObjectURL(image);
  const canvas = document.createElement("canvas");
  try {
    const img = await loadImage(url);
    const longest = Math.max(img.naturalWidth, img.naturalHeight), scale = Math.min(1, LONGEST[use] / longest);
    if (scale === 1 && file.size <= SMALL_BYTES) return null;
    const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
    [canvas.width, canvas.height] = turn >= 5 && turn <= 8 ? [h, w] : [w, h];
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas");
    ctx.imageSmoothingQuality = "high";
    turnCanvas(ctx, turn, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const left = clearness(ctx, canvas.width, canvas.height), clear = left !== "none";
    // A picture the browser can't decode after all, or a canvas it has no memory for, gives no error, only nothing.
    if (left === "all" || (clear && kind === "jpeg")) throw new Error("The picture was not drawn");
    if (clear) {
      const exact = await encode(canvas, "image/png");
      if (exact && exact.size <= MAX_UPLOAD_BYTES) return exact;
    }
    const webp = await encode(canvas, "image/webp", QUALITY[use]);
    // A browser that can't write WebP answers with a PNG.
    return webp?.type === "image/webp" || clear ? webp : await encode(canvas, "image/jpeg", QUALITY[use]);
  } finally {
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0; // phones have little memory for canvases, and free it late
  }
}

/** The file to send for a picture: a smaller copy, or the file itself where nothing is gained or the browser can't read it. */
export async function shrinkForUpload(file: File, use: UploadUse = "photo"): Promise<File> {
  try {
    const kind = stillKind(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
    const small = kind && (await redraw(file, kind, use));
    if (!small || small.size >= file.size) return file;
    return new File([small], `${file.name.replace(/\.[^.]*$/, "")}.${small.type.split("/")[1]}`, { type: small.type });
  } catch (e) {
    console.warn("Picture sent as it is, it could not be made smaller:", e);
    return file;
  }
}
