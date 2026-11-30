import { describe, expect, it } from "vitest";
import { gateShell } from "@/lib/public-routes";

describe("gateShell", () => {
  it("keeps public app routes in the shell on both sides of ready, never bare or empty", () => {
    for (const path of ["/calculators", "/calculators/emi"]) {
      const pre = gateShell(path, false, false);
      const postOut = gateShell(path, true, false);
      const postIn = gateShell(path, true, true);
      expect(pre).toBe("signedOut");
      expect(postOut).toBe("signedOut");
      // Only the shell's props change; the element (and so the children) stays put.
      expect(postIn).toBe("signedIn");
      expect(["bare", "none", "splash"]).not.toContain(pre);
      expect(["bare", "none", "splash"]).not.toContain(postIn);
    }
  });

  it("leaves sign-in, sign-up and offline bare", () => {
    for (const path of ["/sign-in", "/sign-up", "/offline"]) {
      for (const [ready, signedIn] of [[false, false], [true, false], [true, true]]) {
        expect(gateShell(path, ready, signedIn)).toBe("bare");
      }
    }
  });

  it("splashes session-only pages until ready, then shells or redirects", () => {
    expect(gateShell("/dashboard", false, false)).toBe("splash");
    expect(gateShell("/dashboard", true, false)).toBe("none");
    expect(gateShell("/dashboard", true, true)).toBe("signedIn");
  });
});
