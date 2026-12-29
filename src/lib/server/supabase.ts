/**
 * Supabase backend (hosted deployments). Used when SUPABASE_URL and SUPABASE_SECRET_KEY are set;
 * otherwise everything stays in local files under data/ (development, tests).
 *
 * - The app state document lives in one row of public.pocket_cards_state (jsonb + version).
 *   Writes are optimistic: update ... where version = <read version>, retried on conflict, so
 *   several serverless instances can write safely.
 * - Uploaded images live in a private Storage bucket (SUPABASE_BUCKET, default "pocket-cards").
 *
 * Plain fetch against the REST APIs — no SDK. The secret key is server-only and bypasses RLS;
 * the table has RLS enabled with no policies, so the public (anon) key can't read it.
 */

export interface SupabaseConfig {
  url: string;
  key: string;
  bucket: string;
}

export function supabaseConfig(): SupabaseConfig | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) return null;
  return { url, key, bucket: process.env.SUPABASE_BUCKET?.trim() || "pocket-cards" };
}

function headers(cfg: SupabaseConfig, extra: Record<string, string> = {}): Record<string, string> {
  const h: Record<string, string> = { apikey: cfg.key, ...extra };
  // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys must not.
  if (cfg.key.startsWith("eyJ")) h.authorization = `Bearer ${cfg.key}`;
  return h;
}

export class SupabaseError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "SupabaseError";
  }
}

async function call(cfg: SupabaseConfig, path: string, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${cfg.url}${path}`, { ...init, headers: headers(cfg, init.headers), signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    throw new SupabaseError(`Supabase unreachable (${(e as Error).name})`);
  }
  return res;
}

async function fail(res: Response, what: string): Promise<never> {
  const text = await res.text().catch(() => "");
  throw new SupabaseError(`${what} failed: ${res.status} ${text.slice(0, 200)}`, res.status);
}

/* ------------------------------ state document ------------------------------ */

const TABLE = "pocket_cards_state";
const ROW = "main";

export async function readState(cfg: SupabaseConfig): Promise<{ doc: unknown; version: number } | null> {
  const res = await call(cfg, `/rest/v1/${TABLE}?id=eq.${ROW}&select=doc,version`, { headers: { accept: "application/json" } });
  if (!res.ok) await fail(res, "Reading app state");
  const rows = (await res.json()) as Array<{ doc: unknown; version: number }>;
  return rows[0] ?? null;
}

/**
 * The row only when its version is not `known`; null when our copy is still current. One small
 * round trip in the common case, and the new document in the same round trip when it changed.
 */
export async function readStateIfChanged(cfg: SupabaseConfig, known: number): Promise<{ doc: unknown; version: number } | null> {
  const res = await call(cfg, `/rest/v1/${TABLE}?id=eq.${ROW}&version=neq.${known}&select=doc,version`, { headers: { accept: "application/json" } });
  if (!res.ok) await fail(res, "Reading app state");
  const rows = (await res.json()) as Array<{ doc: unknown; version: number }>;
  return rows[0] ?? null;
}

/** Create the row if missing (no-op when it exists). */
export async function ensureState(cfg: SupabaseConfig, doc: unknown): Promise<void> {
  const res = await call(cfg, `/rest/v1/${TABLE}`, {
    method: "POST",
    headers: { "content-type": "application/json", prefer: "resolution=ignore-duplicates,return=minimal" },
    body: JSON.stringify({ id: ROW, doc, version: 0 }),
  });
  if (!res.ok && res.status !== 409) await fail(res, "Creating app state");
}

/** Write only if nobody else wrote since `version` was read. Returns false on conflict. */
export async function writeState(cfg: SupabaseConfig, doc: unknown, version: number): Promise<boolean> {
  // select=version: the reply only has to say whether a row matched, not send the document back.
  const res = await call(cfg, `/rest/v1/${TABLE}?id=eq.${ROW}&version=eq.${version}&select=version`, {
    method: "PATCH",
    headers: { "content-type": "application/json", prefer: "return=representation", accept: "application/json" },
    body: JSON.stringify({ doc, version: version + 1, updated_at: new Date().toISOString() }),
  });
  if (!res.ok) await fail(res, "Saving app state");
  const rows = (await res.json()) as unknown[];
  return rows.length === 1;
}

/* --------------------------------- storage --------------------------------- */

const objectPath = (cfg: SupabaseConfig, name: string) => `/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeURIComponent(name)}`;

export async function putObject(cfg: SupabaseConfig, name: string, data: Buffer, mime: string): Promise<void> {
  const res = await call(cfg, objectPath(cfg, name), {
    method: "POST",
    headers: { "content-type": mime, "x-upsert": "true", "cache-control": "31536000" },
    body: new Uint8Array(data),
  });
  if (!res.ok) await fail(res, "Uploading image");
}

export async function getObject(cfg: SupabaseConfig, name: string): Promise<Buffer | null> {
  const res = await call(cfg, objectPath(cfg, name));
  if (res.status === 404 || res.status === 400) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.ok) await fail(res, "Reading image");
  return Buffer.from(await res.arrayBuffer());
}

export async function deleteObject(cfg: SupabaseConfig, name: string): Promise<void> {
  const res = await call(cfg, objectPath(cfg, name), { method: "DELETE" });
  await res.body?.cancel().catch(() => {});
  if (!res.ok && res.status !== 404 && res.status !== 400) await fail(res, "Deleting image");
}
