import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
vi.stubGlobal("window", {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  },
  addEventListener: () => {},
  removeEventListener: () => {},
});

import { DEFAULT_VIEW_PREFS, START_SCREENS } from "@/lib/view-prefs";

describe("start screen", () => {
  beforeEach(() => {
    store.clear();
    vi.resetModules();
  });

  it("defaults to Activity at /transactions, never the public homepage", () => {
    expect(DEFAULT_VIEW_PREFS.startScreen).toBe("/transactions");
    expect(START_SCREENS.map((s) => s.value)).toEqual(["/transactions", "/dashboard", "/accounts"]);
  });

  it("keeps an explicit Dashboard or Accounts choice and maps everything else to Activity", async () => {
    for (const [stored, expected] of [
      ["/dashboard", "/dashboard"],
      ["/accounts", "/accounts"],
      ["/", "/transactions"],
      ["/transactions", "/transactions"],
      ["/nonsense", "/transactions"],
      [undefined, "/transactions"],
    ] as const) {
      vi.resetModules();
      store.set("pocketflow.view-prefs", JSON.stringify({ startScreen: stored }));
      const mod = await import("@/lib/view-prefs");
      expect(mod.readViewPrefs().startScreen).toBe(expected);
    }
  });
});
