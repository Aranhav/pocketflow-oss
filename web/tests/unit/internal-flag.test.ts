import { describe, expect, it } from "vitest";

import { isInternal, parseInternalParam, syncInternalFlag } from "@/lib/internal-flag";

function win(search: string, initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    location: { search },
    localStorage: {
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => void (data[k] = v),
      removeItem: (k: string) => void delete data[k],
    },
  } as unknown as Pick<Window, "location" | "localStorage"> & { data: Record<string, string> };
}

describe("internal flag", () => {
  it("parses ?kaiross_internal=1 and =0", () => {
    expect(parseInternalParam("?kaiross_internal=1")).toBe("set");
    expect(parseInternalParam("?kaiross_internal=0")).toBe("clear");
    expect(parseInternalParam("?kaiross_internal=yes")).toBeNull();
    expect(parseInternalParam("")).toBeNull();
  });

  it("sets, keeps and clears the flag in localStorage", () => {
    const w = win("?kaiross_internal=1");
    expect(syncInternalFlag(w)).toBe(true);
    expect(w.data.kaiross_internal).toBe("1");
    w.location.search = "";
    expect(syncInternalFlag(w)).toBe(true);
    w.location.search = "?kaiross_internal=0";
    expect(syncInternalFlag(w)).toBe(false);
    expect(isInternal(w)).toBe(false);
  });

  it("treats blocked storage as not internal", () => {
    const w = {
      location: { search: "?kaiross_internal=1" },
      localStorage: {
        getItem: () => {
          throw new Error("denied");
        },
        setItem: () => {
          throw new Error("denied");
        },
      },
    } as unknown as Pick<Window, "location" | "localStorage">;
    expect(syncInternalFlag(w)).toBe(false);
  });
});
