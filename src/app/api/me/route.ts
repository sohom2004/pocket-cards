import { ok, route } from "@/lib/server/http";
import { getCurrentUser } from "@/lib/server/session";

export const GET = route(async () => ok(await getCurrentUser()));
