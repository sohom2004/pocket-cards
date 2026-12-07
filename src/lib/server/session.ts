/**
 * Session cookie handling. getCurrentUser() is safe to call from Server Components;
 * createSession()/destroySession() only from Route Handlers / Server Functions.
 */
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import type { PublicUser } from "../types";
import { mutate, nowIso, readDb, type UserRecord } from "./db";
import { unauthorized } from "./http";
import { toPublicUser } from "./users";

export const SESSION_COOKIE = "pc_session";
const SESSION_DAYS = 30;
const MAX_AGE = SESSION_DAYS * 24 * 60 * 60;
const MAX_SESSIONS = 20;

const hashToken = (t: string) => createHash("sha256").update(t).digest("base64url");

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  await mutate((db) => {
    // Opportunistically purge expired sessions.
    db.sessions = db.sessions.filter((s) => Date.parse(s.expiresAt) > now);
    db.sessions.push({
      tokenHash: hashToken(token),
      userId,
      createdAt: nowIso(),
      expiresAt: new Date(now + MAX_AGE * 1000).toISOString(),
    });
    // Keep at most the newest MAX_SESSIONS per user so repeated logins can't grow the store.
    const mine = db.sessions.filter((s) => s.userId === userId);
    if (mine.length > MAX_SESSIONS) {
      const drop = new Set(mine.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, mine.length - MAX_SESSIONS));
      db.sessions = db.sessions.filter((s) => !drop.has(s));
    }
  });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const th = hashToken(token);
    await mutate((db) => {
      db.sessions = db.sessions.filter((s) => s.tokenHash !== th);
    });
  }
  jar.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
}

/** Full user record (incl. secrets) for the current request, or null. Server-only. */
export async function getCurrentUserRecord(): Promise<UserRecord | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  const db = await readDb();
  const th = hashToken(token);
  const session = db.sessions.find((s) => s.tokenHash === th);
  if (!session || Date.parse(session.expiresAt) <= Date.now()) return null;
  return db.users.find((u) => u.id === session.userId) ?? null;
}

/** The signed-in user, or null. Usable from Server Components. */
export async function getCurrentUser(): Promise<PublicUser | null> {
  const u = await getCurrentUserRecord();
  return u ? toPublicUser(u) : null;
}

/** For route handlers: the signed-in user record, or throws 401. */
export async function requireUser(): Promise<UserRecord> {
  const u = await getCurrentUserRecord();
  if (!u) throw unauthorized();
  return u;
}
