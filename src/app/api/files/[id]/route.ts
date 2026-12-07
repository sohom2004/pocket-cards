import { notFound, route } from "@/lib/server/http";
import { readUpload } from "@/lib/server/uploads";

export const GET = route(async (_request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  // Local file or Supabase Storage, whichever backend is configured.
  const file = await readUpload(id);
  if (!file) throw notFound();
  const headers: Record<string, string> = {
    "content-type": file.mime,
    "content-length": String(file.data.length),
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  };
  // Defence in depth for SVG opened directly in a tab.
  if (file.mime === "image/svg+xml") headers["content-security-policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  return new Response(new Uint8Array(file.data), { headers });
});
