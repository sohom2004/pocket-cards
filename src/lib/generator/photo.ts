/** Is a stored picture light or dark? It decides between dark and white words on it. */
import { pictureTone } from "../client/color";
import { readUpload } from "../server/uploads";
import type { PictureTone } from "../types";
import { readPixels } from "./pixels";

/** For a stored picture (/api/files/...); undefined when it cannot be read. */
export async function storedPictureTone(url: string): Promise<PictureTone | undefined> {
  try {
    const id = url.match(/^\/api\/files\/([A-Za-z0-9_-]+)$/)?.[1];
    const file = id ? await readUpload(id) : null;
    const pixels = file && (await readPixels(file.data, 64));
    if (!pixels) throw new Error("no picture");
    return pictureTone(pixels.data);
  } catch (e) {
    console.warn(`[generate] brightness of the photo ${url.slice(0, 80)} is not known, the card keeps its own colours: ${(e as Error).message}`);
    return undefined;
  }
}
