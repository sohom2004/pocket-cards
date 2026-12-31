/**
 * Local JSON document store at `data/db.json`.
 *
 * - In-memory cache on globalThis (survives dev HMR, one copy per process).
 * - All writes go through `mutate()`, serialised by an in-process promise queue.
 * - Writes are atomic: tmp file + rename (with Windows EPERM/EBUSY retry and copy fallback).
 *
 * Swappable for a real database later: keep callers on readDb()/mutate().
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { ensureState, readState, readStateIfChanged, supabaseConfig, writeState, type SupabaseConfig } from "./supabase";
import type { Card, HolderEntry, PublicUser, PublishedDesign } from "../types";

export interface UserRecord extends PublicUser {
  passwordHash: string;
  /** Legacy per-user AI settings from older versions. Ignored, and removed when settings are saved. */
  llm?: unknown;
}

export interface SessionRecord {
  /** sha256(token) — the raw token only lives in the cookie. */
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface PasswordResetRecord {
  /** sha256(token): the raw token only exists in the emailed link. */
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface UploadRecord {
  id: string;
  ownerId: string;
  mime: string;
  ext: string;
  size: number;
  originalName?: string;
  createdAt: string;
  /** SHA-256 of the stored file, for pictures of websites: the same one is not stored twice. */
  hash?: string;
}

/** Stored without the denormalised `author`; it's resolved on read. */
export type PublishedDesignRecord = Omit<PublishedDesign, "author">;

/** Someone flagged a shared card or a gallery design as abusive. Reviewed by the operator. */
export interface ReportRecord {
  id: string;
  kind: "card" | "design";
  /** Card id or design id. */
  targetId: string;
  /** What the reporter was looking at, kept so the report still reads after the target is gone. */
  targetLabel: string;
  reason: "spam" | "impersonation" | "offensive" | "illegal" | "other";
  details?: string;
  /** Signed-in reporter, if any. */
  reporterId?: string;
  createdAt: string;
}

export interface DbShape {
  version: 1;
  users: UserRecord[];
  sessions: SessionRecord[];
  passwordResets: PasswordResetRecord[];
  cards: Card[];
  /** userId → entries */
  holders: Record<string, HolderEntry[]>;
  publishedDesigns: PublishedDesignRecord[];
  uploads: UploadRecord[];
  reports: ReportRecord[];
}

const empty = (): DbShape => ({
  version: 1,
  users: [],
  sessions: [],
  passwordResets: [],
  cards: [],
  holders: {},
  publishedDesigns: [],
  uploads: [],
  reports: [],
});

/** Data directory. Override with POCKET_CARDS_DATA_DIR (tests). */
export function dataDir(): string {
  return process.env.POCKET_CARDS_DATA_DIR ?? path.join(process.cwd(), "data");
}
export const dbFile = () => path.join(dataDir(), "db.json");
export const uploadsDir = () => path.join(dataDir(), "uploads");

interface Store {
  file: string;
  data: DbShape | null;
  loading: Promise<DbShape> | null;
  queue: Promise<unknown>;
}

const g = globalThis as typeof globalThis & { __pocketCardsStore?: Store };

function store(): Store {
  const file = dbFile();
  if (!g.__pocketCardsStore || g.__pocketCardsStore.file !== file) {
    g.__pocketCardsStore = { file, data: null, loading: null, queue: Promise.resolve() };
  }
  return g.__pocketCardsStore;
}

async function load(s: Store): Promise<DbShape> {
  if (s.data) return s.data;
  if (!s.loading) {
    s.loading = (async () => {
      try {
        const raw = await fs.readFile(s.file, "utf8");
        const parsed = JSON.parse(raw) as Partial<DbShape>;
        s.data = { ...empty(), ...parsed, version: 1 };
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code !== "ENOENT") {
          // Corrupt file: keep a copy for inspection, start fresh rather than crash.
          if (e instanceof SyntaxError) {
            await fs.copyFile(s.file, `${s.file}.corrupt-${Date.now()}`).catch(() => {});
          } else {
            throw e;
          }
        }
        s.data = empty();
      }
      return s.data;
    })().finally(() => {
      s.loading = null;
    });
  }
  return s.loading;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function atomicWrite(file: string, contents: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await fs.writeFile(tmp, contents, "utf8");
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") {
        await fs.unlink(tmp).catch(() => {});
        throw e;
      }
      await sleep(15 * (attempt + 1));
    }
  }
  // Windows fallback (AV / indexer / OneDrive holding the file): copy over, then drop tmp.
  try {
    await fs.copyFile(tmp, file);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

/* ------------------------------ Supabase backend ------------------------------ */

interface RemoteCache {
  data: DbShape;
  /** Version of the stored row this copy came from; -1 before the first load. */
  version: number;
  queue: Promise<unknown>;
}
const rg = globalThis as typeof globalThis & { __pocketCardsRemote?: RemoteCache };

const toShape = (doc: unknown): DbShape => ({ ...empty(), ...((doc && typeof doc === "object" ? doc : {}) as Partial<DbShape>), version: 1 });

/**
 * Current state from Supabase. Hosted deployments run several instances, and any of them may
 * have saved since this one last looked, so a copy held in memory is never trusted on its own:
 * every read asks for the row "unless it is still version N" and reuses the copy only when the
 * answer is empty. (Serving the copy for a while without asking made a sign-in or a card added
 * to a holder through one instance invisible to the others.)
 */
async function remoteLoad(cfg: SupabaseConfig): Promise<{ data: DbShape; version: number }> {
  const c = rg.__pocketCardsRemote;
  let row: { doc: unknown; version: number } | null;
  if (c && c.version >= 0) {
    row = await readStateIfChanged(cfg, c.version);
    // Unchanged. Hand out the newest copy we hold: a save of ours may have landed meanwhile.
    if (!row) return rg.__pocketCardsRemote ?? c;
  } else {
    row = await readState(cfg);
    if (!row) {
      await ensureState(cfg, empty());
      row = (await readState(cfg)) ?? { doc: empty(), version: 0 };
    }
  }
  // Versions only grow: never replace a newer copy (from a save that finished while we waited).
  const held = rg.__pocketCardsRemote;
  if (held && held.version > row.version) return held;
  const next = { data: toShape(row.doc), version: row.version, queue: held?.queue ?? Promise.resolve() };
  rg.__pocketCardsRemote = next;
  return next;
}

/**
 * One API request asks Supabase for the state once: the session check and the handler's own
 * reads share the answer. A save drops it, so a read after a save asks again.
 */
interface RequestScope {
  read: Promise<{ data: DbShape; version: number }> | null;
}
const requestScope = new AsyncLocalStorage<RequestScope>();

export function withRequestReads<T>(fn: () => Promise<T>): Promise<T> {
  return requestScope.run({ read: null }, fn);
}

function requestLoad(cfg: SupabaseConfig): Promise<{ data: DbShape; version: number }> {
  const scope = requestScope.getStore();
  if (!scope) return remoteLoad(cfg);
  if (!scope.read) {
    const read = remoteLoad(cfg);
    scope.read = read;
    read.catch(() => { if (scope.read === read) scope.read = null; });
  }
  return scope.read;
}

function remoteMutate<T>(cfg: SupabaseConfig, fn: (db: DbShape) => T | Promise<T>): Promise<T> {
  const scope = requestScope.getStore();
  const run = async () => {
    for (let attempt = 0; attempt < 7; attempt++) {
      // Start from what this request already read (or a newer copy saved here since); the write
      // only succeeds if that is still the stored version, otherwise read again and reapply.
      let current: { data: DbShape; version: number } | null = null;
      if (attempt === 0 && scope?.read) {
        const seen = await scope.read;
        const held = rg.__pocketCardsRemote;
        current = held && held.version > seen.version ? held : seen;
      }
      const { data, version } = current ?? (await remoteLoad(cfg));
      const draft = structuredClone(data);
      const result = await fn(draft);
      if (await writeState(cfg, draft, version)) {
        rg.__pocketCardsRemote = { data: draft, version: version + 1, queue: rg.__pocketCardsRemote?.queue ?? Promise.resolve() };
        if (scope) scope.read = null;
        return result;
      }
      // Another instance saved first: re-read and apply the change again.
      if (attempt > 0) await sleep(40 * attempt + Math.random() * 60);
    }
    throw new Error("Could not save: too many concurrent updates, please retry");
  };
  const holder = (rg.__pocketCardsRemote ??= { data: empty(), version: -1, queue: Promise.resolve() });
  const p = holder.queue.then(run, run);
  holder.queue = p.catch(() => {});
  return p;
}

/**
 * Read the current state. Treat the result as read-only; use mutate() to change it.
 * `latest` looks again instead of sharing what this request already read.
 */
export async function readDb({ latest = false } = {}): Promise<Readonly<DbShape>> {
  const cfg = supabaseConfig();
  if (cfg) return (await (latest ? remoteLoad(cfg) : requestLoad(cfg))).data;
  return load(store());
}

/**
 * Apply a change atomically. `fn` receives a draft copy; if it throws, nothing
 * is persisted. Calls are serialised in order of invocation.
 */
export function mutate<T>(fn: (db: DbShape) => T | Promise<T>): Promise<T> {
  const cfg = supabaseConfig();
  if (cfg) return remoteMutate(cfg, fn);
  const s = store();
  const run = async () => {
    const current = await load(s);
    const draft = structuredClone(current);
    const result = await fn(draft);
    await atomicWrite(s.file, JSON.stringify(draft, null, 2));
    s.data = draft;
    return result;
  };
  const p = s.queue.then(run, run);
  s.queue = p.catch(() => {});
  return p;
}

/** Test helper: drop the in-memory cache so the next read hits disk. */
export function __resetDbCache(): void {
  delete g.__pocketCardsStore;
  delete rg.__pocketCardsRemote;
}

export const nowIso = () => new Date().toISOString();
