/**
 * Route-handler helpers: ApiResult envelopes, error mapping, body validation, origin.
 */
import { unstable_rethrow } from "next/navigation";
import { ZodError, type ZodType } from "zod";
import type { ApiResult } from "../types";
import { withRequestReads } from "./db";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code);
    this.name = "HttpError";
  }
}

export const unauthorized = () => new HttpError(401, "unauthorized");
export const forbidden = (code = "forbidden") => new HttpError(403, code);
export const notFound = (code = "not_found") => new HttpError(404, code);
export const badRequest = (code: string, detail?: string) => new HttpError(400, code, detail);
export const conflict = (code: string, detail?: string) => new HttpError(409, code, detail);

const NO_STORE = { "cache-control": "no-store" };

export function ok<T>(data: T, init: ResponseInit = {}): Response {
  const body: ApiResult<T> = { ok: true, data };
  return Response.json(body, { ...init, headers: { ...NO_STORE, ...(init.headers as Record<string, string> | undefined) } });
}

/** Error envelope. `message` is an optional human-readable extra (not part of the typed contract). */
export function fail(status: number, error: string, message?: string): Response {
  const body: ApiResult<never> & { message?: string } = message ? { ok: false, error, message } : { ok: false, error };
  return Response.json(body, { status, headers: NO_STORE });
}

function zodMessage(e: ZodError): string {
  return e.issues
    .slice(0, 5)
    .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
    .join("; ");
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Blocks state-changing requests made by other websites (CSRF). Browsers mark every request
 * with Sec-Fetch-Site; when it's missing (older browsers), a mismatched Origin is refused.
 * Non-browser clients (curl, a future mobile app) send neither and are allowed.
 */
function assertSameSite(request: Request): void {
  if (SAFE_METHODS.has(request.method)) return;
  const site = request.headers.get("sec-fetch-site");
  if (site) {
    if (site !== "same-origin" && site !== "none") throw forbidden("cross_site_request");
    return;
  }
  const origin = request.headers.get("origin");
  if (origin && origin !== "null") {
    let host = "";
    try { host = new URL(origin).host; } catch { /* unparsable: refuse below */ }
    const allowed = [request.headers.get("x-forwarded-host"), request.headers.get("host")].filter(Boolean).map((h) => h!.split(",")[0].trim());
    if (!host || !allowed.includes(host)) throw forbidden("cross_site_request");
  } else if (origin === "null") {
    throw forbidden("cross_site_request");
  }
}

/** Wrap a handler: maps HttpError / ZodError / unknown errors to ApiResult responses. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      if (args[0] instanceof Request) assertSameSite(args[0]);
      return await withRequestReads(() => fn(...args));
    } catch (e) {
      if (e instanceof HttpError) return fail(e.status, e.code, e.detail);
      if (e instanceof ZodError) return fail(400, "invalid_body", zodMessage(e));
      // Let Next.js internal control-flow errors (redirect/notFound/prerender bailouts) propagate.
      unstable_rethrow(e);
      if (typeof (e as { digest?: unknown })?.digest === "string") throw e;
      if ((e as Error)?.name === "PremiumRequiredError") return fail(403, "premium_required");
      console.error("[api] unhandled error", e);
      return fail(500, "internal_error");
    }
  };
}

/** Largest JSON body accepted (card specs with custom artwork are the biggest, well under this). */
export const MAX_JSON_BYTES = 512 * 1024;

/** Reads a request body as text, refusing more than `max` bytes even when no length is declared. */
export async function readBodyText(request: Request, max: number): Promise<string> {
  const declared = Number(request.headers.get("content-length"));
  if (declared > max) throw new HttpError(413, "body_too_large");
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, "body_too_large");
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** Parse + validate a JSON body. Throws HttpError(400/413/415). */
export async function parseJson<T>(request: Request, schema: ZodType<T>): Promise<T> {
  // A real JSON content type can't be sent by a plain cross-site HTML form.
  const type = request.headers.get("content-type") ?? "";
  if (request.headers.get("content-length") !== "0" && !type.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "unsupported_media_type", "Send JSON with Content-Type: application/json");
  }
  let raw: unknown;
  let text: string;
  try {
    text = await readBodyText(request, MAX_JSON_BYTES);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw badRequest("invalid_json");
  }
  try {
    raw = text ? JSON.parse(text) : {};
  } catch {
    throw badRequest("invalid_json");
  }
  const res = schema.safeParse(raw);
  if (!res.success) throw badRequest("invalid_body", zodMessage(res.error));
  return res.data;
}

/** Public origin for share links: NEXT_PUBLIC_APP_URL, else forwarded / host headers. */
export function getOrigin(request: Request): string {
  const env = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  const h = request.headers;
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  let proto = (h.get("x-forwarded-proto") ?? "").split(",")[0].trim();
  if (!proto) {
    try {
      proto = new URL(request.url).protocol.replace(":", "");
    } catch {
      proto = "http";
    }
  }
  if (!host) {
    try {
      return new URL(request.url).origin;
    } catch {
      return "http://localhost:3000";
    }
  }
  return `${proto}://${host}`;
}

export const shareUrl = (origin: string, slug: string) => `${origin}/c/${slug}`;
