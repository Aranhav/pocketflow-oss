import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { isPublicPath } from "@/lib/public-routes";

let pathname = "/";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/app-context", () => ({
  useApp: () => ({ ready: false, signedIn: false }),
}));
vi.mock("@/components/SignInView", () => ({ SignInView: () => null }));
vi.mock("@/components/AppShell", () => ({ AppShell: () => null }));

import { AuthGate } from "@/components/AuthGate";

describe("isPublicPath", () => {
  it.each(["/calculators", "/calculators/sip", "/sign-in", "/sign-up", "/offline"])(
    "treats %s as public",
    (p) => expect(isPublicPath(p)).toBe(true),
  );
  it.each(["/", "/dashboard", "/settings", "/calculatorsx", "/sign-in/x"])(
    "treats %s as signed-in only",
    (p) => expect(isPublicPath(p)).toBe(false),
  );
});

describe("AuthGate before the session is ready", () => {
  beforeEach(() => {
    pathname = "/";
  });
  const render = () =>
    renderToString(createElement(AuthGate, null, createElement("p", null, "REAL-CONTENT")));

  it.each(["/calculators", "/calculators/sip", "/sign-in", "/sign-up", "/offline"])(
    "renders children at once on %s",
    (p) => {
      pathname = p;
      const html = render();
      expect(html).toContain("REAL-CONTENT");
      expect(html).not.toContain("pf-boot-splash");
    },
  );

  it("keeps the splash on app routes", () => {
    pathname = "/dashboard";
    const html = render();
    expect(html).toContain("pf-boot-splash");
    expect(html).not.toContain("REAL-CONTENT");
  });
});
