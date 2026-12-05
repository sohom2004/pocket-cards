import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { notFound, route } from "@/lib/server/http";
import { getUploadMeta, uploadPath } from "@/lib/server/uploads";

export const GET = route(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const meta = await getUploadMeta(id);
  if (!meta) throw notFound();
  const file = uploadPath(meta);
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    throw notFound();
  }
  const body = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream<Uint8Array>;
  const headers: Record<string, string> = {
    "content-type": meta.mime,
    "content-length": String(size),
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  };
  // Defence in depth for SVG opened directly in a tab.
  if (meta.mime === "image/svg+xml") headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  return new Response(body, { headers });
});
