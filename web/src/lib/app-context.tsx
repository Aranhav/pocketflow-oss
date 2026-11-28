"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { cloudRepo } from "./cloud-repo";
import { ensureSeeded, localRepo } from "./local/lazy-repo";
import { markSignedOut } from "./posthog";
import { modeStore, sessionStore, type StoredSession } from "./session";
import { clearPersistedCache, removePersistedScope, scopeFor } from "./query-persist";
import { api } from "./api";
import type { DataMode, Session, UserSettings } from "./types";
import type { Repo } from "./repo";

interface AppContextValue {
  ready: boolean;
  mode: DataMode;
  repo: Repo;
  session: StoredSession | null;
  settings: UserSettings;
  signedIn: boolean;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, name: string): Promise<void>;
  signOut(): Promise<void>;
  setMode(mode: DataMode): void;
  applySettings(next: Partial<UserSettings>): void;
}

const DEFAULT_SETTINGS: UserSettings = {
  defaultCurrency: "INR",
  financialPeriodStartDay: 1,
  theme: "system",
  locale: "en-IN",
  timezone: "Asia/Kolkata",
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [mode, setModeState] = useState<DataMode>("cloud");
  const [session, setSession] = useState<StoredSession | null>(null);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const queryClient = useQueryClient();

  // localStorage is only readable in the browser, so the first paint uses
  // defaults and this fills in the real values immediately after hydration.
  useEffect(() => {
    const stored = sessionStore.get();
    const storedMode = modeStore.get();
    setSession(stored);
    setModeState(storedMode);
    if (stored?.settings) setSettings(stored.settings);
    if (storedMode === "local") {
      ensureSeeded(stored?.settings?.defaultCurrency ?? "INR").finally(() => setReady(true));
    } else {
      setReady(true);
    }
  }, []);

  const repo = useMemo<Repo>(() => (mode === "local" ? localRepo : cloudRepo), [mode]);

  const adopt = useCallback((next: Session) => {
    const stored = sessionStore.set(next);
    setSession(stored);
    setSettings(next.settings);
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const next = await api<Session>("/auth/login", {
        method: "POST",
        auth: false,
        body: { email, password },
      });
      adopt(next);
      queryClient.clear();
    },
    [adopt, queryClient],
  );

  const signUp = useCallback(
    async (email: string, password: string, name: string) => {
      const next = await api<Session>("/auth/register", {
        method: "POST",
        auth: false,
        body: { email, password, name },
      });
      adopt(next);
      queryClient.clear();
    },
    [adopt, queryClient],
  );

  const signOut = useCallback(async () => {
    const stored = sessionStore.get();
    if (stored?.refreshToken) {
      // Best effort: a failed revoke must not trap the user in a signed-in UI.
      await api("/auth/logout", {
        method: "POST",
        body: { refreshToken: stored.refreshToken },
      }).catch(() => {});
    }
    sessionStore.clear();
    markSignedOut();
    setSession(null);
    queryClient.clear();
    // The cache outlives the tab, so signing out has to erase it too --
    // otherwise the next person to open the app sees the last one's ledger.
    await clearPersistedCache();
  }, [queryClient]);

  const setMode = useCallback(
    (next: DataMode) => {
      // Written before anything else: the persisted cache resolves its scope
      // lazily from this store, so the mode has to be true before the cleared
      // client is flushed, or the empty write would land on the old mode's box.
      modeStore.set(next);
      setModeState(next);
      queryClient.clear();
      // The two modes are different sets of books. Whatever this mode last
      // persisted is about to be overwritten by the cleared client anyway, so
      // drop it outright rather than leave a half-written cache behind: the
      // mode starts cold and correct instead of warm and possibly wrong.
      void removePersistedScope(scopeFor(next, sessionStore.get()?.user?.id));
      if (next === "local") void ensureSeeded(settings.defaultCurrency);
    },
    [queryClient, settings.defaultCurrency],
  );

  const applySettings = useCallback((next: Partial<UserSettings>) => {
    setSettings((current) => {
      const merged = { ...current, ...next };
      sessionStore.patch({ settings: merged });
      return merged;
    });
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      mode,
      repo,
      session,
      settings,
      // Local mode is usable without an account -- the data never leaves.
      signedIn: mode === "local" || !!session,
      signIn,
      signUp,
      signOut,
      setMode,
      applySettings,
    }),
    [ready, mode, repo, session, settings, signIn, signUp, signOut, setMode, applySettings],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

export function useRepo() {
  return useApp().repo;
}
