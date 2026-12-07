import { z } from "zod";
import { analyzeBrand } from "@/lib/generator/brand";
import { badRequest, ok, parseJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/ratelimit";
import { requireUser } from "@/lib/server/session";

const BrandRequestSchema = z.object({ website: z.string().trim().min(3).max(2000) });

/**
 * Analyse a company website: logo (downloaded and stored), colour roles, fonts, light/dark, corners.
 * Signed-in only, since it stores a logo file. Cached per URL, so a following /api/generate reuses it.
 */
export const POST = route(async (request: Request) => {
  const user = await requireUser();
  rateLimit(`brand:user:${user.id}`, 30, 60 * 60_000);
  const { website } = await parseJson(request, BrandRequestSchema);
  try {
    const { profile } = await analyzeBrand(website, user.id);
    return ok(profile);
  } catch (e) {
    throw badRequest("website_unreadable", (e as Error).message);
  }
});
