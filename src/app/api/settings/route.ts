import { ok, parseJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { SettingsPatchSchema, toSettings, updateSettings } from "@/lib/server/settings";

export const GET = route(async () => ok(toSettings(await requireUser())));

export const PATCH = route(async (request: Request) => {
  const user = await requireUser();
  const body = await parseJson(request, SettingsPatchSchema);
  return ok(await updateSettings(user.id, body));
});
