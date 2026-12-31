/**
 * Typed fetch helpers for the Pocket Cards HTTP API (see docs/ARCHITECTURE.md).
 * Every JSON endpoint returns ApiResult<T>; helpers unwrap it and throw ApiError.
 */
import type {
  ApiResult, BrandReading, Card, CardSpec, GenerateRequest, GenerateResponse, HeldCard, PublicUser, PublishedDesign, UserSettings,
} from "@/lib/types";
import { MAX_UPLOAD_BYTES } from "@/lib/picture-limits";
import { shrinkForUpload, type UploadUse } from "./shrink-picture";

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message ?? humanize(code, status));
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
  get unauthorized() {
    return this.status === 401;
  }
}

const MESSAGES: Record<string, string> = {
  holder_full: "Your holder is full. Add another holder to keep collecting.",
  unauthorized: "Please sign in to continue.",
  premium_required: "Custom designs need Premium. Turn it on in Settings.",
  artwork_not_accepted: "The artwork is too complex to draw, or nothing in it can be used. The card was not saved.",
  not_found: "We couldn't find that.",
  network: "Can't reach the server. Check your connection and try again.",
  invalid_credentials: "That email and password don't match.",
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
  file_too_large: "This picture is too large to send. Please make it smaller than 4 MB.",
  picture_unreadable: "This picture can't be read. The file may be damaged. Please try another one.",
  pictures_busy: "The server is busy with other pictures. Please try again in a minute.",
  unsupported_type: "Please choose a PNG, JPG, WebP or SVG picture.",
  empty_file: "This file is empty. Please choose another one.",
  invalid_reset_token: "This reset link is invalid or has expired. Request a new one.",
};

function humanize(code: string, status: number) {
  if (MESSAGES[code]) return MESSAGES[code];
  if (status === 401) return MESSAGES.unauthorized;
  if (status === 404) return MESSAGES.not_found;
  if (/^[a-z0-9_]+$/.test(code)) {
    const s = code.replace(/_/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1) + ".";
  }
  return code || "Something went wrong.";
}

/** What the server says about a picture is written for the person and knows more: how large it is, or that it was not at fault. */
function ownSentence(code: string, message?: string): string | undefined {
  // In brackets at the end it quotes the picture library (raster.ts), which nobody has to read.
  const forPeople = /^pictures?_(too_large|unreadable|busy)$/.test(code) && !/\)\.$/.test(message ?? "");
  return forPeople ? message : undefined;
}

async function request<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "same-origin",
      ...rest,
      headers: { Accept: "application/json", ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...rest.headers },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
    });
  } catch {
    throw new ApiError(0, "network");
  }
  let payload: ApiResult<T> | null = null;
  try {
    payload = (await res.json()) as ApiResult<T>;
  } catch {
    /* non-JSON body */
  }
  if (!payload || typeof payload !== "object" || !("ok" in payload)) throw new ApiError(res.status, res.ok ? "bad_response" : res.status === 413 ? "file_too_large" : `request_failed_${res.status}`); // a host ends a large request before the app sees it
  if (!payload.ok) throw new ApiError(res.status, payload.error, ownSentence(payload.error, (payload as { message?: string }).message));
  return payload.data;
}

const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { method: "GET", signal, cache: "no-store" });
const post = <T>(path: string, json?: unknown, signal?: AbortSignal) => request<T>(path, { method: "POST", json: json ?? {}, signal });
const patch = <T>(path: string, json: unknown) => request<T>(path, { method: "PATCH", json });
const del = <T>(path: string) => request<T>(path, { method: "DELETE" });

const qs = (params: Record<string, string | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
};

export interface HolderState {
  entries: HeldCard[];
  capacity: number;
  used: number;
}
export interface SharedCard {
  card: Card;
  owner: { name: string; handle: string };
  inHolder: boolean;
}
export const api = {
  auth: {
    signup: (body: { name: string; email: string; password: string; handle?: string }) => post<PublicUser>("/api/auth/signup", body),
    login: (body: { email: string; password: string }) => post<PublicUser>("/api/auth/login", body),
    logout: () => post<null>("/api/auth/logout"),
    forgot: (body: { email: string }) => post<null>("/api/auth/forgot", body),
    reset: (body: { token: string; password: string }) => post<PublicUser>("/api/auth/reset", body),
    me: (signal?: AbortSignal) => get<PublicUser | null>("/api/me", signal),
  },
  settings: {
    get: () => get<UserSettings>("/api/settings"),
    update: (body: { premium?: boolean }) => patch<UserSettings>("/api/settings", body),
  },
  cards: {
    list: () => get<Card[]>("/api/cards"),
    create: (body: { name: string; spec: CardSpec; remixOf?: string }) => post<Card>("/api/cards", body),
    get: (id: string) => get<Card>(`/api/cards/${encodeURIComponent(id)}`),
    update: (id: string, body: { name?: string; spec?: CardSpec; primary?: boolean }) => patch<Card>(`/api/cards/${encodeURIComponent(id)}`, body),
    remove: (id: string) => del<null>(`/api/cards/${encodeURIComponent(id)}`),
    qrUrl: (id: string, format: "svg" | "png" = "svg", size?: number) => `/api/cards/${encodeURIComponent(id)}/qr${qs({ format, size })}`,
  },
  share: {
    get: (slug: string) => get<SharedCard>(`/api/share/${encodeURIComponent(slug)}`),
    qrUrl: (slug: string, format: "svg" | "png" = "svg", size?: number) => `/api/share/${encodeURIComponent(slug)}/qr${qs({ format, size })}`,
    vcardUrl: (slug: string) => `/api/share/${encodeURIComponent(slug)}/vcard`,
    pageUrl: (slug: string) => (typeof window === "undefined" ? `/c/${slug}` : `${window.location.origin}/c/${slug}`),
  },
  holder: {
    get: () => get<HolderState>("/api/holder"),
    add: (body: ({ slug: string } | { cardId: string }) & { note?: string }) => post<HeldCard>("/api/holder", body),
    setNote: (cardId: string, note: string) => patch<HeldCard>(`/api/holder/${encodeURIComponent(cardId)}`, { note }),
    remove: (cardId: string) => del<null>(`/api/holder/${encodeURIComponent(cardId)}`),
    expand: () => post<PublicUser>("/api/holder/expand"),
  },
  account: {
    /** Deletes the account for good. `email` only when not signed in. */
    delete: (body: { password: string; email?: string }) => post<null>("/api/account/delete", body),
  },
  reports: {
    create: (body: { kind: "card" | "design"; target: string; reason: "spam" | "impersonation" | "offensive" | "illegal" | "other"; details?: string }) => post<null>("/api/reports", body),
  },
  generate: (body: GenerateRequest, signal?: AbortSignal) => post<GenerateResponse>("/api/generate", body, signal),
  brand: (website: string) => post<BrandReading>("/api/brand", { website }),
  uploads: {
    /** Sends a picture, made smaller first where it is large. */
    create: async (picked: File, use?: UploadUse) => {
      const file = await shrinkForUpload(picked, use);
      if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, "file_too_large");
      const form = new FormData();
      form.append("file", file);
      return request<{ id: string; url: string }>("/api/uploads", { method: "POST", body: form });
    },
    fileUrl: (id: string) => `/api/files/${encodeURIComponent(id)}`,
  },
  gallery: {
    list: (opts?: { q?: string; tag?: string }) => get<PublishedDesign[]>(`/api/gallery${qs({ q: opts?.q, tag: opts?.tag })}`),
    publish: (body: { cardId: string; name: string; description?: string; tags?: string[] }) => post<PublishedDesign>("/api/gallery", body),
    use: (id: string) => post<Card>(`/api/gallery/${encodeURIComponent(id)}/use`),
    remove: (id: string) => del<null>(`/api/gallery/${encodeURIComponent(id)}`),
  },
};

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
