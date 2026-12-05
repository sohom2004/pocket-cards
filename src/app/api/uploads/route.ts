import { badRequest, ok, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { MAX_UPLOAD_BYTES, saveUpload } from "@/lib/server/uploads";

export const POST = route(async (request: Request) => {
  const user = await requireUser();
  const len = Number(request.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES + 64 * 1024) throw badRequest("file_too_large", "Max 4 MB");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest("invalid_form", "Expected multipart/form-data with a `file` field");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("file_required");
  return ok(await saveUpload(user.id, file), { status: 201 });
});
