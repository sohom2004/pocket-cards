/**
 * Email + password auth (scrypt). Session handling lives in ./session.ts.
 */
import { z } from "zod";
import type { PublicUser } from "../types";
import { mutate, nowIso, readDb } from "./db";
import { conflict, HttpError } from "./http";
import { newId } from "./ids";
import { dummyHash, hashPassword, verifyPassword } from "./password";
import { createSession, destroySession } from "./session";
import { HANDLE_RE, toPublicUser, uniqueHandle } from "./users";

export { getCurrentUser, requireUser, getCurrentUserRecord } from "./session";

export const SignupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8, "at least 8 characters").max(200),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(HANDLE_RE, "3-24 chars: a-z, 0-9, hyphen")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
  password: z.string().min(1).max(200),
});

export async function signup(input: z.infer<typeof SignupSchema>): Promise<PublicUser> {
  const passwordHash = await hashPassword(input.password);
  const user = await mutate((db) => {
    if (db.users.some((u) => u.email === input.email)) throw conflict("email_taken");
    const taken = new Set(db.users.map((u) => u.handle));
    let handle: string;
    if (input.handle) {
      if (taken.has(input.handle)) throw conflict("handle_taken");
      handle = input.handle;
    } else {
      handle = uniqueHandle(input.name || input.email.split("@")[0], taken);
    }
    const rec = {
      id: newId(),
      name: input.name,
      handle,
      email: input.email,
      premium: false,
      holders: 1,
      createdAt: nowIso(),
      passwordHash,
    };
    db.users.push(rec);
    db.holders[rec.id] = [];
    return rec;
  });
  await createSession(user.id);
  return toPublicUser(user);
}

export async function login(input: z.infer<typeof LoginSchema>): Promise<PublicUser> {
  const db = await readDb();
  const user = db.users.find((u) => u.email === input.email);
  const ok = await verifyPassword(input.password, user?.passwordHash ?? (await dummyHash()));
  if (!user || !ok) throw new HttpError(401, "invalid_credentials");
  await createSession(user.id);
  return toPublicUser(user);
}

export async function logout(): Promise<void> {
  await destroySession();
}
