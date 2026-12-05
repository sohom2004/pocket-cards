import type { NextRequest } from "next/server";
import { publishDesign } from "@/lib/server/gallery";
import { ok, parseJson, route } from "@/lib/server/http";
import { listPublishedDesigns } from "@/lib/server/queries";
import { PublishSchema } from "@/lib/server/schemas";
import { requireUser } from "@/lib/server/session";

export const GET = route(async (request: NextRequest) => {
  const sp = request.nextUrl.searchParams;
  return ok(await listPublishedDesigns({ q: sp.get("q") ?? undefined, tag: sp.get("tag") ?? undefined }));
});

export const POST = route(async (request: Request) => {
  const user = await requireUser();
  const body = await parseJson(request, PublishSchema);
  return ok(await publishDesign(user.id, body), { status: 201 });
});
