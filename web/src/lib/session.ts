"use client";

import type { DataMode, Session, User, UserSettings } from "./types";

const KEY = "pocketflow.session";
const MODE_KEY = "pocketflow.mode";

export interface StoredSession {
  user: User;
  settings: UserSettings;
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. Refreshed slightly early so a request never races expiry. */
  expiresAt: number;
}

function read<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode or quota -- the app still works, it just won't persist */
  }
}

export const sessionStore = {
  get: () => read<StoredSession>(KEY),

  set(session: Session) {
    const stored: StoredSession = {
      user: session.user,
      settings: session.settings,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      expiresAt: Date.now() + session.expiresIn * 1000,
    };
    write(KEY, stored);
    return stored;
  },

  patch(partial: Partial<StoredSession>) {
    const current = read<StoredSession>(KEY);
    if (!current) return null;
    const next = { ...current, ...partial };
    write(KEY, next);
    return next;
  },

  clear() {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(KEY);
  },
};

export const modeStore = {
  /** Cloud is the default: a new account syncs unless the user opts out. */
  get(): DataMode {
    return read<DataMode>(MODE_KEY) ?? "cloud";
  },
  set(mode: DataMode) {
    write(MODE_KEY, mode);
  },
};
