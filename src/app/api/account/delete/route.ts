import { accountForCredentials, assertPassword, deleteAccount, DeleteAccountSchema } from "@/lib/server/account";
import { badRequest, HttpError, ok, parseJson, route } from "@/lib/server/http";
import { assertUnderFailureLimit, clientIp, rateLimit, recordFailure } from "@/lib/server/ratelimit";
import { destroySession, getCurrentUserRecord } from "@/lib/server/session";

const WINDOW = 15 * 60_000;

/**
 * Delete an account for good. Signed in: send the password again. Not signed in (the public
 * "delete my account" page): send email and password.
 */
export const POST = route(async (request: Request) => {
  const ip = clientIp(request);
  rateLimit(`delete:ip:${ip}`, 30, WINDOW);
  const body = await parseJson(request, DeleteAccountSchema);
  const current = await getCurrentUserRecord();
  if (!current && !body.email) throw badRequest("invalid_body", "email: required when not signed in");
  const failKey = `delete:fail:${current?.email ?? body.email}:${ip}`;
  assertUnderFailureLimit(`delete:fail:ip:${ip}`, 30);
  assertUnderFailureLimit(failKey, 10);
  let userId: string;
  try {
    if (current) {
      await assertPassword(current, body.password);
      userId = current.id;
    } else {
      userId = (await accountForCredentials(body.email!, body.password)).id;
    }
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) {
      recordFailure(`delete:fail:ip:${ip}`, WINDOW);
      recordFailure(failKey, WINDOW);
    }
    throw e;
  }
  await destroySession();
  await deleteAccount(userId);
  return ok(null);
});
