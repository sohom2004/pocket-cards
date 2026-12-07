/**
 * Small in-memory fixed-window rate limiter for auth and AI endpoints (one server process).
 * Swap for Redis or similar when running more than one instance.
 */
import { HttpError } from "./http";

interface Bucket { count: number; resetAt: number }
const MAX_KEYS = 50_000;
const g = globalThis as typeof globalThis & { __pcRate?: Map<string, Bucket> };
const buckets = (g.__pcRate ??= new Map());

const limited = () => new HttpError(429, "rate_limited", "Too many attempts. Wait a few minutes and try again.");

function prune(now: number) {
  if (buckets.size < MAX_KEYS) return;
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  // Still full (a flood of distinct keys): drop the oldest entries rather than grow forever.
  if (buckets.size >= MAX_KEYS) {
    let n = buckets.size - MAX_KEYS / 2;
    for (const k of buckets.keys()) {
      if (n-- <= 0) break;
      buckets.delete(k);
    }
  }
}

function hit(key: string, windowMs: number): Bucket {
  const now = Date.now();
  prune(now);
  let b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  return b;
}

/** Counts this call; throws 429 once `key` is used more than `limit` times within `windowMs`. */
export function rateLimit(key: string, limit: number, windowMs: number): void {
  if (hit(key, windowMs).count > limit) throw limited();
}

/** Throws 429 if `key` already has `limit` recorded failures in its window. Doesn't count. */
export function assertUnderFailureLimit(key: string, limit: number): void {
  const b = buckets.get(key);
  if (b && b.resetAt > Date.now() && b.count >= limit) throw limited();
}

/** Records one failure (e.g. a wrong password) against `key`. */
export function recordFailure(key: string, windowMs: number): void {
  hit(key, windowMs);
}

/**
 * Client IP. Proxies (Render, ngrok) append the address they saw to X-Forwarded-For, so the
 * right-most entry is the one a client can't forge; anything to its left is client-supplied.
 * TRUSTED_PROXY_HOPS (default 1) says how many proxies sit in front of the app.
 */
export function clientIp(request: Request): string {
  const hops = Math.max(1, Number(process.env.TRUSTED_PROXY_HOPS) || 1);
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    const ip = parts[Math.max(0, parts.length - hops)];
    if (ip) return ip;
  }
  return request.headers.get("x-real-ip")?.trim() || "local";
}
