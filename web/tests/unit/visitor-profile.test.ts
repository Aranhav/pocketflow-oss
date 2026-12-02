import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  classifyChannel,
  detectDevice,
  normalizePath,
  sectionForPath,
  type Channel,
} from "@/lib/visitor-profile";

const HOST = "pocketflow.kaiross.in";

describe("classifyChannel", () => {
  const cases: Array<[string | null, string | null, Channel]> = [
    ["https://www.reddit.com/", null, "reddit"],
    ["android-app://com.reddit.frontpage/", null, "reddit"],
    ["https://reddit.com.evil.test/", null, "referral"],
    ["android-app://com.google.android.googlequicksearchbox", null, "google"],
    ["android-app://com.google.android.gm", null, "referral"],
    ["https://www.skynetww.com/", null, "partner"],
    ["https://www.google.com/", null, "google"],
    ["https://www.google.co.in/", null, "google"],
    ["https://mail.google.com/", null, "referral"],
    ["https://notgoogle.com/", null, "referral"],
    ["https://gemini.google.com/", null, "ai"],
    ["https://chatgpt.com/", null, "ai"],
    ["https://in.search.yahoo.com/", null, "search"],
    ["https://www.bing.com/", null, "search"],
    ["https://m.facebook.com/", null, "social"],
    ["https://designduck.in/blog/x", null, "designduck"],
    // The sister sites send traffic here: a channel of their own, not "direct".
    ["https://kaiross.in/", null, "kaiross"],
    ["https://www.kaiross.in/games", null, "kaiross"],
    ["https://tools.kaiross.in/tools/pdf-merger", null, "tools"],
    ["https://blog.kaiross.in/post", null, "kaiross"],
    // This site itself is internal navigation.
    ["https://pocketflow.kaiross.in/calculators", null, "direct"],
    ["http://localhost:3000/", null, "direct"],
    ["https://example.org/post", null, "referral"],
    [null, null, "direct"],
    ["", null, "direct"],
    [null, "reddit", "reddit"],
    [null, "kaiross", "kaiross"],
    ["https://www.google.com/", "newsletter", "referral"],
  ];
  it.each(cases)("referrer %s utm %s -> %s", (referrer, utmSource, expected) => {
    expect(classifyChannel({ referrer, utmSource, currentHost: HOST })).toBe(expected);
  });
});

describe("sectionForPath", () => {
  it.each([
    ["/", "home"],
    ["/calculators", "calculators"],
    ["/calculators/", "calculators"],
    ["/sign-in", "auth"],
    ["/sign-up", "auth"],
    ["/dashboard", "app"],
    ["/accounts/abc-123", "app"],
    ["/transactions", "app"],
    ["/settings", "app"],
    ["/offline", null],
    ["/nope", null],
  ])("%s -> %s", (path, expected) => {
    expect(sectionForPath(path)).toBe(expected);
  });

  it("normalises paths without query, fragment or trailing slash", () => {
    expect(normalizePath("/calculators/?tool=sip#x")).toBe("/calculators");
    expect(normalizePath("/")).toBe("/");
  });
});

describe("detectDevice", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
  const ipad = "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  const desktop = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36";
  const reddit = "Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36 Reddit/Version 2024.1";

  it.each([
    [iphone, 390, "mobile"],
    [ipad, 820, "tablet"],
    [desktop, 1440, "desktop"],
    [desktop, 500, "mobile"],
    [reddit, 412, "inapp"],
  ])("%s at %i -> %s", (ua, width, expected) => {
    expect(detectDevice(ua, width)).toBe(expected);
  });
});

function storage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  };
}

function stubWindow(opts: {
  local: ReturnType<typeof storage>;
  session: ReturnType<typeof storage>;
  path?: string;
  search?: string;
  referrer?: string;
}) {
  vi.stubGlobal("window", {
    location: { pathname: opts.path ?? "/", search: opts.search ?? "", hostname: HOST },
    localStorage: opts.local,
    sessionStorage: opts.session,
    // Cookies are blocked here, so these tests exercise the storage fallback.
    document: { referrer: opts.referrer ?? "", get cookie() { return ""; }, set cookie(_v: string) {} },
    navigator: { userAgent: "Mozilla/5.0 (Macintosh) Chrome/120" },
    innerWidth: 1440,
  });
}

describe("profile persistence", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it("uses pocketflow-specific storage keys and keeps first touch across sessions", async () => {
    const local = storage();
    const session = storage();
    stubWindow({ local, session, path: "/calculators", referrer: "https://kaiross.in/" });
    let mod = await import("@/lib/visitor-profile");
    let p = mod.initVisitorProfile();
    expect(p.visit_number).toBe(1);
    expect(p.channel).toBe("kaiross");
    expect(p.first_landing_path).toBe("/calculators");
    expect(p.interest).toBe("calculators");
    expect(Object.keys(local.data)).toEqual(["kaiross_pocketflow_visitor"]);
    expect(Object.keys(session.data)).toEqual(["kaiross_pocketflow_session"]);

    // Reload in the same session: no increment, channel preserved.
    vi.resetModules();
    stubWindow({ local, session, path: "/", referrer: "https://pocketflow.kaiross.in/" });
    mod = await import("@/lib/visitor-profile");
    p = mod.initVisitorProfile();
    expect(p.visit_number).toBe(1);
    expect(p.channel).toBe("kaiross");

    // New browser session: increments, first touch persists.
    vi.resetModules();
    stubWindow({ local, session: storage(), path: "/", referrer: "https://www.google.com/" });
    mod = await import("@/lib/visitor-profile");
    p = mod.initVisitorProfile();
    expect(p.visit_number).toBe(2);
    expect(p.channel).toBe("google");
    expect(p.first_channel).toBe("kaiross");
    expect(p.first_referrer_domain).toBe("kaiross.in");
    expect(JSON.stringify(local.data)).not.toContain("https://");
  });

  it("captures first-touch utm fields", async () => {
    stubWindow({ local: storage(), session: storage(), search: "?utm_source=newsletter&utm_medium=email&utm_campaign=may" });
    const { initVisitorProfile } = await import("@/lib/visitor-profile");
    expect(initVisitorProfile()).toMatchObject({
      channel: "referral",
      first_utm_source: "newsletter",
      first_utm_medium: "email",
      first_utm_campaign: "may",
    });
  });

  it("computes interest from sections: argmax, ties to most recent, none to other", async () => {
    stubWindow({ local: storage(), session: storage(), path: "/offline" });
    const mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().interest).toBe("other");
    expect(mod.recordPageview("/offline").interest).toBe("other");
    expect(mod.recordPageview("/calculators").interest).toBe("calculators");
    expect(mod.recordPageview("/dashboard").interest).toBe("app"); // tie, most recent
    expect(mod.recordPageview("/dashboard?x=1").interest).toBe("app"); // same path, not recounted
    expect(mod.recordPageview("/accounts").interest).toBe("app"); // app 2 vs 1
    expect(mod.recordPageview("/calculators/").interest).toBe("calculators"); // 2 vs 2, most recent
    expect(mod.recordPageview("/nope").interest).toBe("calculators");
  });

  it("counts a path once when the same pathname is reported twice (Strict Mode)", async () => {
    const local = storage();
    stubWindow({ local, session: storage(), path: "/calculators" });
    const mod = await import("@/lib/visitor-profile");
    mod.initVisitorProfile();
    mod.recordPageview("/calculators");
    mod.recordPageview("/sign-in");
    mod.recordPageview("/sign-in");
    expect(JSON.parse(local.data.kaiross_pocketflow_visitor).counts).toEqual({ calculators: 1, auth: 1 });
  });

  it("sanitises utm values, referrer domain and landing path before storing them", async () => {
    const local = storage();
    stubWindow({
      local,
      session: storage(),
      path: `/${"a".repeat(300)}`,
      search: `?utm_source=news%20letter&utm_medium=em<ail>&utm_campaign=${"c".repeat(65)}`,
      referrer: "https://exa_mple.com/x?q=1",
    });
    const mod = await import("@/lib/visitor-profile");
    const p = mod.initVisitorProfile();
    expect(p.first_utm_source).toBeNull();
    expect(p.first_utm_medium).toBeNull();
    expect(p.first_utm_campaign).toBeNull();
    expect(p.first_referrer_domain).toBeNull();
    expect(p.first_landing_path.length).toBe(200);
    expect(JSON.parse(local.data.kaiross_pocketflow_visitor).first_landing_path.length).toBe(200);
  });

  it("keeps well-formed utm values and referrer domains", async () => {
    const { sanitizeUtm, sanitizeLandingPath, referrerHostname } = await import("@/lib/visitor-profile");
    expect(sanitizeUtm("Spring_Sale-2024.v1")).toBe("Spring_Sale-2024.v1");
    expect(sanitizeUtm("c".repeat(64))).toBe("c".repeat(64));
    expect(sanitizeUtm("")).toBeNull();
    expect(sanitizeUtm(null)).toBeNull();
    expect(sanitizeLandingPath("/calculators?a=1#b")).toBe("/calculators");
    expect(sanitizeLandingPath("nope")).toBe("/");
    expect(referrerHostname("https://News.Example.com/p")).toBe("news.example.com");
    expect(referrerHostname(`https://${"a".repeat(250)}.com/`)).toBeNull();
    expect(referrerHostname("not a url")).toBeNull();
  });

  it("does not throw when storage throws, or without a window", async () => {
    const boom = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    vi.stubGlobal("window", {
      location: { pathname: "/", search: "", hostname: HOST },
      localStorage: boom,
      sessionStorage: boom,
      document: { referrer: "" },
      navigator: { userAgent: "x" },
      innerWidth: 1000,
    });
    let mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().channel).toBe("direct");
    expect(() => mod.recordPageview("/calculators")).not.toThrow();

    vi.resetModules();
    vi.stubGlobal("window", undefined);
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().visit_number).toBe(1);
  });
});
