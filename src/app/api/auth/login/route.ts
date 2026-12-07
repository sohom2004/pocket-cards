import { login, LoginSchema } from "@/lib/server/auth";
import { HttpError, ok, parseJson, route } from "@/lib/server/http";
import { assertUnderFailureLimit, clientIp, rateLimit, recordFailure } from "@/lib/server/ratelimit";

const WINDOW = 15 * 60_000;

export const POST = route(async (request: Request) => {
  const ip = clientIp(request);
  rateLimit(`login:ip:${ip}`, 60, WINDOW); // any attempt: caps password-hashing work per address
  const body = await parseJson(request, LoginSchema);
  // Only wrong passwords count, and per account *from this address*: a stranger can't lock
  // you out of your own account by failing on purpose.
  const failKeys = [`login:fail:ip:${ip}`, `login:fail:${body.email}:${ip}`];
  assertUnderFailureLimit(failKeys[0], 30);
  assertUnderFailureLimit(failKeys[1], 10);
  try {
    return ok(await login(body));
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) for (const k of failKeys) recordFailure(k, WINDOW);
    throw e;
  }
});
