"use client";

import { sessionStore } from "./session";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "/api";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /**
     * On a 409 this is the record as the server currently holds it. Needed to
     * show the user what their edit would have overwritten -- an error message
     * alone leaves them with a change they cannot recover.
     */
    public current?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Long enough for a slow connection to finish, short enough that a dead one
 * reports failure instead of hanging. A timed-out write is retried, or held in
 * the offline queue, rather than lost.
 */
const REQUEST_TIMEOUT_MS = 20_000;

/** Single-flight: parallel 401s trigger one refresh, not one per request. */
let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const stored = sessionStore.get();
  if (!stored?.refreshToken) return null;

  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: stored.refreshToken }),
  });

  if (!res.ok) {
    sessionStore.clear();
    return null;
  }

  const session = await res.json();
  sessionStore.set(session);
  return session.accessToken as string;
}

async function ensureFreshToken(): Promise<string | null> {
  const stored = sessionStore.get();
  if (!stored) return null;
  // Refresh a minute early rather than letting a request fail first.
  if (stored.expiresAt - Date.now() > 60_000) return stored.accessToken;

  refreshInFlight ??= refreshAccessToken().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  auth?: boolean;
  raw?: boolean;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, auth = true, raw = false, headers, ...rest } = options;

  const send = async (token: string | null) => {
    const h = new Headers(headers);
    if (body !== undefined && !(body instanceof FormData)) {
      h.set("Content-Type", "application/json");
    }
    if (token) h.set("Authorization", `Bearer ${token}`);

    // A request with no ceiling can sit open for minutes on a weak signal,
    // which leaves the app looking busy rather than telling anyone it failed.
    // Uploads are exempt: a large backup legitimately takes a while.
    const upload = body instanceof FormData;
    const abort = upload ? undefined : AbortSignal.timeout(REQUEST_TIMEOUT_MS);

    try {
      return await fetch(`${API_BASE}${path}`, {
        ...rest,
        headers: h,
        signal: abort,
        body:
          body === undefined
            ? undefined
            : upload
              ? body
              : JSON.stringify(body),
      });
    } catch (e) {
      // Status 0 deliberately: this is not the server saying no, so a write
      // that hits it is still retried and still queued rather than discarded.
      if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) {
        throw new ApiError(0, "Could not reach PocketFlow — the connection timed out.");
      }
      throw e;
    }
  };

  let token = auth ? await ensureFreshToken() : null;
  let res = await send(token);

  // A 401 despite a fresh-looking token means the server rejected it; try once
  // more with a rotated token before giving up on the session.
  if (res.status === 401 && auth) {
    refreshInFlight ??= refreshAccessToken().finally(() => {
      refreshInFlight = null;
    });
    token = await refreshInFlight;
    if (token) res = await send(token);
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let current: unknown;
    try {
      const data = await res.json();
      if (typeof data?.error === "string") message = data.error;
      current = data?.current ?? undefined;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message, current);
  }

  if (raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const qs = (params: Record<string, unknown>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const s = search.toString();
  return s ? `?${s}` : "";
};
