"use client";

/**
 * Default-view preferences: whose data a screen opens on, which period the
 * dashboard opens on, and which screen the app opens on.
 *
 * These are about *this device* (a phone that opens on Activity, a laptop that
 * opens on the Dashboard), so they live in localStorage rather than in the
 * account's settings on the server, and they work identically in local and
 * cloud mode. Nothing here is financial data.
 */
import { useSyncExternalStore } from "react";

import { PERIOD_VIEWS, type PeriodView } from "@/lib/period";
import type { ViewScope } from "@/lib/types";

export type StartScreen = "/transactions" | "/dashboard" | "/accounts";

export interface ViewPrefs {
  /** "self" = just me; "household" = everyone in the household. */
  scope: ViewScope;
  /**
   * How long a window the dashboard opens on. Which particular month or week
   * is a matter for the screen itself, which pages through them -- this is only
   * the size of the step.
   */
  viewType: PeriodView;
  startScreen: StartScreen;
}

export const DASHBOARD_VIEWS = PERIOD_VIEWS.map(({ value, label }) => ({ value, label }));

export const START_SCREENS: { value: StartScreen; label: string }[] = [
  { value: "/transactions", label: "Activity" },
  { value: "/dashboard", label: "Dashboard" },
  { value: "/accounts", label: "Accounts" },
];

export const DEFAULT_VIEW_PREFS: ViewPrefs = {
  scope: "self",
  viewType: "month",
  startScreen: "/transactions",
};

const KEY = "pocketflow.view-prefs";
const listeners = new Set<() => void>();
let cache: ViewPrefs | null = null;

/**
 * Which view type a stored preference means.
 *
 * `period` was the old name for this, and carried two choices -- "lastMonth",
 * "all" -- that are now a place in the paging rather than a default. Whatever
 * still names a view type is kept; anything else opens on the default.
 */
function readViewType(raw: { viewType?: unknown; period?: unknown }): PeriodView {
  const candidate = [raw.viewType, raw.period].find((value) =>
    PERIOD_VIEWS.some((v) => v.value === value),
  );
  return (candidate as PeriodView) ?? DEFAULT_VIEW_PREFS.viewType;
}

/**
 * Activity lives at "/transactions"; "/" is the public homepage. Older versions
 * stored "/" (Dashboard, then Activity) or "/transactions" (Activity) here, and
 * "/" is no longer a screen to start on. Only an explicit Dashboard or Accounts
 * choice survives; anything else opens on Activity.
 */
function legacyStartScreen(raw: unknown): StartScreen {
  if (raw === "/dashboard" || raw === "/accounts") return raw;
  return "/transactions";
}

function sanitize(raw: unknown): ViewPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<ViewPrefs> & {
    period?: unknown;
  };
  return {
    scope: r.scope === "household" ? "household" : "self",
    viewType: readViewType(r),
    startScreen: legacyStartScreen(r.startScreen),
  };
}

export function readViewPrefs(): ViewPrefs {
  if (cache) return cache;
  if (typeof window === "undefined") return DEFAULT_VIEW_PREFS;
  try {
    cache = sanitize(JSON.parse(window.localStorage.getItem(KEY) ?? "null"));
  } catch {
    cache = DEFAULT_VIEW_PREFS;
  }
  return cache;
}

export function setViewPrefs(patch: Partial<ViewPrefs>): ViewPrefs {
  const next = sanitize({ ...readViewPrefs(), ...patch });
  cache = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* the choice simply will not outlive the session */
  }
  listeners.forEach((l) => l());
  return next;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      listener();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/**
 * The preferences, live. The server snapshot is the defaults, so the first
 * paint agrees with the markup; the stored values arrive right after hydration.
 */
export function useViewPrefs(): ViewPrefs {
  return useSyncExternalStore(subscribe, readViewPrefs, () => DEFAULT_VIEW_PREFS);
}
