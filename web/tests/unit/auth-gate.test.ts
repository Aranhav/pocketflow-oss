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
vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children, signedOut }: { children: React.ReactNode; signedOut?: boolean }) =>
    createElement("div", { "data-shell": signedOut ? "out" : "in" }, children),
}));

import { AuthGate } from "@/components/AuthGate";

describe("isPublicPath", () => {
  it.each(["/", "/calculators", "/calculators/sip", "/sign-in", "/sign-up", "/offline"])(
    "treats %s as public",
    (p) => expect(isPublicPath(p)).toBe(true),
  );
  it.each(["/transactions", "/dashboard", "/settings", "/calculatorsx", "/sign-in/x"])(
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

  it.each(["/calculators", "/calculators/sip"])(
    "renders children inside the signed-out shell on %s",
    (p) => {
      pathname = p;
      const html = render();
      expect(html).toContain("REAL-CONTENT");
      expect(html).toContain('data-shell="out"');
      expect(html).not.toContain("pf-boot-splash");
    },
  );

  it.each(["/sign-in", "/sign-up", "/offline"])(
    "renders children at once, bare, on %s",
    (p) => {
      pathname = p;
      const html = render();
      expect(html).toContain("REAL-CONTENT");
      expect(html).not.toContain("data-shell");
      expect(html).not.toContain("pf-boot-splash");
    },
  );

  it("renders the homepage and the splash together on /, for CSS to choose between", () => {
    pathname = "/";
    const html = render();
    expect(html).toContain("REAL-CONTENT");
    expect(html).toContain("pf-boot-splash");
    // The homepage sits in the wrapper that globals.css hides until data-pf-out is set.
    expect(html).toMatch(/class="pf-boot-home"/);
    expect(html).not.toContain("data-shell");
    expect(html).not.toMatch(/class="pf-boot-home" style/);
  });

  it("keeps the splash on app routes", () => {
    pathname = "/dashboard";
    const html = render();
    expect(html).toContain("pf-boot-splash");
    expect(html).not.toContain("REAL-CONTENT");
  });
});
