import type { PublicUser } from "../types";
import type { UserRecord } from "./db";

export function toPublicUser(u: UserRecord): PublicUser {
  return { id: u.id, name: u.name, handle: u.handle, email: u.email, premium: u.premium, holders: u.holders, createdAt: u.createdAt };
}

export const HANDLE_RE = /^[a-z0-9](?:[a-z0-9-]{1,22}[a-z0-9])$/;

export function slugifyHandle(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24)
    .replace(/-+$/g, "");
}

/** Unique handle derived from `base` (name or email local part). */
export function uniqueHandle(base: string, taken: Set<string>): string {
  let h = slugifyHandle(base);
  if (h.length < 3) h = `${h || "card"}-${Math.random().toString(36).slice(2, 6)}`.replace(/^-/, "");
  if (!taken.has(h)) return h;
  for (let i = 2; i < 1000; i++) {
    const suffix = `-${i}`;
    const cand = `${h.slice(0, 24 - suffix.length).replace(/-+$/, "")}${suffix}`;
    if (!taken.has(cand)) return cand;
  }
  return `${h.slice(0, 17)}-${Math.random().toString(36).slice(2, 8)}`;
}
