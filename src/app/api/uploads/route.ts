import { badRequest, HttpError, ok, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { MAX_UPLOAD_BYTES, saveUpload } from "@/lib/server/uploads";

export const POST = route(async (request: Request) => {
  const user = await requireUser();
  // Browsers always declare the size of a form upload; without it the body could be any size.
  const declared = request.headers.get("content-length");
  if (!declared) throw new HttpError(411, "length_required");
  if (Number(declared) > MAX_UPLOAD_BYTES + 64 * 1024) throw new HttpError(413, "file_too_large", "Max 4 MB");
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
