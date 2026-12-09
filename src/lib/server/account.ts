/**
 * Account deletion. Removes the user and everything that belongs to them: sessions, reset
 * links, cards (and those cards from other people's holders), their own holder, the designs
 * they published and the images they uploaded. Nothing is kept or deactivated.
 */
import { promises as fs } from "node:fs";
import { z } from "zod";
import { mutate, readDb, type UploadRecord, type UserRecord } from "./db";
import { HttpError } from "./http";
import { dummyHash, verifyPassword } from "./password";
import { deleteObject, supabaseConfig } from "./supabase";
import { uploadPath } from "./uploads";

export const DeleteAccountSchema = z.object({
  /** Needed when not signed in (the web page for deleting an account without the app). */
  email: z.string().trim().toLowerCase().max(200).optional(),
  password: z.string().min(1).max(200),
});

/** The account these credentials belong to, or 401. Same response for a wrong email or password. */
export async function accountForCredentials(email: string, password: string): Promise<UserRecord> {
  const db = await readDb();
  const user = db.users.find((u) => u.email === email);
  const ok = await verifyPassword(password, user?.passwordHash ?? (await dummyHash()));
  if (!user || !ok) throw new HttpError(401, "invalid_credentials");
  return user;
}

export async function assertPassword(user: UserRecord, password: string): Promise<void> {
  if (!(await verifyPassword(password, user.passwordHash))) throw new HttpError(401, "invalid_credentials");
}

export async function deleteAccount(userId: string): Promise<void> {
  const uploads: UploadRecord[] = await mutate((db) => {
    const mine = new Set(db.cards.filter((c) => c.ownerId === userId).map((c) => c.id));
    db.users = db.users.filter((u) => u.id !== userId);
    db.sessions = db.sessions.filter((s) => s.userId !== userId);
    db.passwordResets = db.passwordResets.filter((r) => r.userId !== userId);
    db.cards = db.cards.filter((c) => c.ownerId !== userId);
    delete db.holders[userId];
    for (const uid of Object.keys(db.holders)) db.holders[uid] = db.holders[uid].filter((e) => !mine.has(e.cardId));
    db.publishedDesigns = db.publishedDesigns.filter((d) => d.authorId !== userId);
    for (const r of db.reports) if (r.reporterId === userId) delete r.reporterId;
    const gone = db.uploads.filter((u) => u.ownerId === userId);
    db.uploads = db.uploads.filter((u) => u.ownerId !== userId);
    return gone;
  });
  // The records are gone; now the image files. A file that fails to delete is only an orphan.
  const cfg = supabaseConfig();
  await Promise.all(
    uploads.map((u) =>
      (cfg ? deleteObject(cfg, `${u.id}.${u.ext}`) : fs.unlink(uploadPath(u))).catch((e) => {
        if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") console.error("[account] could not delete upload", u.id, (e as Error).message);
      }),
    ),
  );
}
