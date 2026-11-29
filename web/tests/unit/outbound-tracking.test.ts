import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureEvent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/posthog", () => ({ captureEvent }));

import { classifyOutbound, initOutboundTracking, outboundLocation } from "@/lib/outbound-tracking";

const HOST = "pocketflow.kaiross.in";

describe("classifyOutbound", () => {
  it.each([
    ["mailto:me@example.com", { kind: "email", target: "email" }],
    ["tel:+911234567890", { kind: "phone", target: "phone" }],
    ["https://www.linkedin.com/in/x", { kind: "social", target: "linkedin.com" }],
    ["https://github.com/x", { kind: "social", target: "github.com" }],
    ["https://www.skynetww.com/", { kind: "partner", target: "skynetww.com" }],
    ["https://example.org/a?b=1", { kind: "external", target: "example.org" }],
    // The sister sites ARE reported from here: that click is the cross-site hand-off.
    ["https://kaiross.in/games", { kind: "kaiross", target: "kaiross.in" }],
    ["https://www.kaiross.in/", { kind: "kaiross", target: "kaiross.in" }],
    ["https://tools.kaiross.in/", { kind: "kaiross", target: "tools.kaiross.in" }],
    ["https://designduck.in/blog/x", { kind: "designduck", target: "designduck.in" }],
    ["https://pocketflow.kaiross.in/calculators", null],
    ["/calculators", null],
    ["javascript:void(0)", null],
  ])("%s", (href, expected) => {
    expect(classifyOutbound(href, HOST)).toEqual(expected);
  });
});

describe("outboundLocation", () => {
  it("prefers the explicit attribute, then section, then first segment, then home", () => {
    expect(outboundLocation("/", "footer")).toBe("footer");
    expect(outboundLocation("/calculators")).toBe("calculators");
    expect(outboundLocation("/dashboard")).toBe("app");
    expect(outboundLocation("/privacy")).toBe("privacy");
    expect(outboundLocation("/")).toBe("home");
  });
});

describe("initOutboundTracking", () => {
  let handlers: Record<string, (e: unknown) => void>;
  let bodyBlocked: boolean;
  beforeEach(() => {
    captureEvent.mockClear();
    handlers = {};
    bodyBlocked = false;
    vi.stubGlobal("document", {
      body: { classList: { contains: (name: string) => bodyBlocked && name === "ph-no-capture" } },
      addEventListener: (type: string, fn: (e: unknown) => void, capture: boolean) => {
        expect(capture).toBe(true);
        handlers[type] = fn;
      },
    });
    vi.stubGlobal("window", {
      location: { hostname: HOST, pathname: "/calculators", href: `https://${HOST}/calculators` },
    });
    initOutboundTracking();
  });
  afterEach(() => vi.unstubAllGlobals());

  const click = (href: string, location?: string, type = "click", button = 0, blockedAnchor = false) => {
    const anchor = {
      href,
      getAttribute: () => href,
      closest: (selector: string) => {
        if (selector === ".ph-no-capture") return blockedAnchor ? {} : null;
        return location ? { getAttribute: () => location } : null;
      },
    };
    handlers[type]({ type, button, target: { closest: () => anchor } });
  };

  it("reports a click to a sister site with its location", () => {
    click("https://tools.kaiross.in/", "more_from_kaiross");
    expect(captureEvent).toHaveBeenCalledWith("outbound_clicked", {
      kind: "kaiross",
      target: "tools.kaiross.in",
      location: "more_from_kaiross",
    });
    expect(captureEvent).toHaveBeenCalledWith("contact_cta_clicked", { location: "more_from_kaiross" });
  });

  it("reports contact_cta_clicked for a mailto", () => {
    click("mailto:contact@kaiross.in", "footer");
    expect(captureEvent.mock.calls).toEqual([
      ["outbound_clicked", { kind: "email", target: "email", location: "footer" }],
      ["contact_cta_clicked", { location: "footer" }],
    ]);
  });

  it("does not report contact_cta_clicked for a plain external link", () => {
    click("https://example.org/", "nav");
    expect(captureEvent).toHaveBeenCalledTimes(1);
  });

  it("falls back to the page section as location", () => {
    click("https://www.instagram.com/x");
    expect(captureEvent).toHaveBeenCalledWith("outbound_clicked", {
      kind: "social",
      target: "instagram.com",
      location: "calculators",
    });
  });

  it("ignores internal links and non-middle auxclicks, handles middle click", () => {
    click("https://pocketflow.kaiross.in/");
    click("https://example.org/", undefined, "auxclick", 2);
    expect(captureEvent).not.toHaveBeenCalled();
    click("https://example.org/", undefined, "auxclick", 1);
    expect(captureEvent).toHaveBeenCalledTimes(1);
  });

  it("skips links inside a ph-no-capture subtree", () => {
    click("mailto:me@example.com", "footer", "click", 0, true);
    expect(captureEvent).not.toHaveBeenCalled();
  });

  it("skips every click while the signed-in shell has blocked <body>", () => {
    bodyBlocked = true;
    click("https://example.org/", "nav");
    click("mailto:me@example.com", "footer");
    expect(captureEvent).not.toHaveBeenCalled();
  });
});
