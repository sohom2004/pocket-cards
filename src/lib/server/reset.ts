/**
 * Forgot-password flow.
 * - A request always answers the same way, whether or not the email has an account.
 * - The emailed token is single-use, expires in 30 minutes and is stored only as a hash.
 * - Resetting signs the account out everywhere, then signs this browser in.
 */
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { PublicUser } from "../types";
import { mutate, nowIso } from "./db";
import { HttpError } from "./http";
import { sendMail } from "./mail";
import { hashPassword } from "./password";
import { createSession } from "./session";
import { toPublicUser } from "./users";

const TTL_MS = 30 * 60 * 1000;
const hashToken = (t: string) => createHash("sha256").update(t).digest("base64url");

export const ForgotSchema = z.object({
  email: z.string().trim().toLowerCase().max(254),
});

export const ResetSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8, "at least 8 characters").max(200),
});

/**
 * The base URL put in emailed links. Must come from config in production: deriving it from
 * the request's Host header would let anyone send a victim a reset link to their own site.
 */
export function resetLinkOrigin(requestOrigin: string): string | null {
  const configured = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL)?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return process.env.NODE_ENV === "production" ? null : requestOrigin;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function requestPasswordReset(email: string, origin: string | null): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const user = await mutate((db) => {
    db.passwordResets = db.passwordResets.filter((r) => Date.parse(r.expiresAt) > now);
    const u = db.users.find((x) => x.email === email);
    if (!u) return null;
    // Only the newest link works.
    db.passwordResets = db.passwordResets.filter((r) => r.userId !== u.id);
    db.passwordResets.push({ tokenHash: hashToken(token), userId: u.id, createdAt: nowIso(), expiresAt: new Date(now + TTL_MS).toISOString() });
    return { name: u.name, email: u.email };
  });
  if (!user) return;
  if (!origin) {
    console.error("[reset] APP_URL is not set, so no reset link can be emailed in production.");
    return;
  }
  const link = `${origin}/reset?token=${encodeURIComponent(token)}`;
  const first = user.name.split(" ")[0] || "there";
  await sendMail({
    to: user.email,
    subject: "Reset your Pocket Cards password",
    text: `Hi ${first},\n\nUse this link to choose a new password. It works once and expires in 30 minutes:\n${link}\n\nIf you didn't ask for this, you can ignore this email. Your password won't change.`,
    html: `<p>Hi ${escapeHtml(first)},</p><p>Use this link to choose a new password. It works once and expires in 30 minutes.</p><p><a href="${escapeHtml(link)}">Reset your password</a></p><p>If you didn't ask for this, you can ignore this email. Your password won't change.</p>`,
  });
}

export async function resetPassword(token: string, password: string): Promise<PublicUser> {
  const th = hashToken(token);
  const passwordHash = await hashPassword(password);
  const now = Date.now();
  const user = await mutate((db) => {
    const rec = db.passwordResets.find((r) => r.tokenHash === th);
    if (!rec || Date.parse(rec.expiresAt) <= now) throw new HttpError(400, "invalid_reset_token");
    const u = db.users.find((x) => x.id === rec.userId);
    if (!u) throw new HttpError(400, "invalid_reset_token");
    u.passwordHash = passwordHash;
    db.passwordResets = db.passwordResets.filter((r) => r.userId !== u.id);
    // Whoever knew the old password is signed out.
    db.sessions = db.sessions.filter((s) => s.userId !== u.id);
    return u;
  });
  await createSession(user.id);
  return toPublicUser(user);
}
