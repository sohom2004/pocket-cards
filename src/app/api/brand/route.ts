import { z } from "zod";
import { siteLookOf } from "@/lib/generator";
import { analyzeBrand } from "@/lib/generator/brand";
import { websiteProblem } from "@/lib/generator/context";
import { drawingFor } from "@/lib/generator/svg-pixels";
import { badRequest, ok, parseJson, route } from "@/lib/server/http";
import { rateLimit } from "@/lib/server/ratelimit";
import { requireUser } from "@/lib/server/session";
import type { BrandReading } from "@/lib/types";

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
    const { site, profile } = await drawingFor({ who: user.id }, () => analyzeBrand(website));
    const look = siteLookOf(site);
    return ok<BrandReading>({ ...profile, ...(look ? { look } : {}) });
  } catch (e) {
    throw badRequest("website_unreadable", websiteProblem(website, e));
  }
});
