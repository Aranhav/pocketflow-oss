import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cookieDomainFor, isNewVisit } from "@/lib/visitor-profile";

const HOST = "pocketflow.kaiross.in";
const MIN = 60 * 1000;

describe("cookieDomainFor", () => {
  it.each([
    ["kaiross.in", ".kaiross.in"],
    ["www.kaiross.in", ".kaiross.in"],
    ["chain.kaiross.in", ".kaiross.in"],
    ["TOOLS.Kaiross.IN", ".kaiross.in"],
    ["localhost", null],
    ["127.0.0.1", null],
    ["notkaiross.in", null],
    ["kaiross.in.evil.test", null],
    ["example.org", null],
    ["", null],
    [undefined, null],
  ])("%s -> %s", (host, expected) => {
    expect(cookieDomainFor(host)).toBe(expected);
  });
});

describe("isNewVisit", () => {
  const now = 1_000_000_000_000;
  it("is new without a marker", () => {
    expect(isNewVisit(null, now)).toBe(true);
    expect(isNewVisit(undefined, now)).toBe(true);
    expect(isNewVisit({ channel: "direct", counted: false, last: now }, now)).toBe(true);
  });
  it("is the same visit while the marker is fresh", () => {
    expect(isNewVisit({ channel: "google", counted: true, last: now - 29 * MIN }, now)).toBe(false);
    expect(isNewVisit({ channel: "google", counted: true, last: now }, now)).toBe(false);
  });
  it("is new after more than 30 minutes of inactivity, or without a timestamp", () => {
    expect(isNewVisit({ channel: "google", counted: true, last: now - 31 * MIN }, now)).toBe(true);
    expect(isNewVisit({ channel: "google", counted: true }, now)).toBe(true);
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

/** A document stand-in with a cookie jar that records the raw Set-Cookie strings written. */
function cookieJar(opts: { blocked?: boolean; initial?: Record<string, string> } = {}) {
  const cookies = new Map<string, string>(Object.entries(opts.initial ?? {}));
  const writes: string[] = [];
  return {
    referrer: "",
    writes,
    cookies,
    get cookie() {
      return [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(raw: string) {
      if (opts.blocked) return;
      writes.push(raw);
      const [pair] = raw.split(";");
      const eq = pair.indexOf("=");
      cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    },
  };
}

function stubWindow(opts: {
  jar: ReturnType<typeof cookieJar>;
  local?: ReturnType<typeof storage>;
  session?: ReturnType<typeof storage>;
  hostname?: string;
  protocol?: string;
  path?: string;
  referrer?: string;
  search?: string;
}) {
  opts.jar.referrer = opts.referrer ?? "";
  vi.stubGlobal("window", {
    location: { pathname: opts.path ?? "/", search: opts.search ?? "", hostname: opts.hostname ?? HOST, protocol: opts.protocol ?? "https:" },
    localStorage: opts.local ?? storage(),
    sessionStorage: opts.session ?? storage(),
    document: opts.jar,
    navigator: { userAgent: "Mozilla/5.0 (Macintosh) Chrome/120" },
    innerWidth: 1440,
  });
}

const decode = (jar: ReturnType<typeof cookieJar>, name: string) => JSON.parse(decodeURIComponent(jar.cookies.get(name)!));

describe("shared visitor cookie", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("writes kx_vp and kx_vs scoped to .kaiross.in with the agreed attributes", async () => {
    const jar = cookieJar();
    stubWindow({ jar, path: "/play", referrer: "https://www.reddit.com/" });
    const { initVisitorProfile } = await import("@/lib/visitor-profile");
    const p = initVisitorProfile();
    expect(p.visit_number).toBe(1);
    const vp = jar.writes.find((w) => w.startsWith("kx_vp="))!;
    const vs = jar.writes.find((w) => w.startsWith("kx_vs="))!;
    for (const w of [vp, vs]) {
      expect(w).toContain("; Domain=.kaiross.in");
      expect(w).toContain("; Path=/");
      expect(w).toContain("; SameSite=Lax");
      expect(w).toContain("; Secure");
    }
    expect(vp).toContain(`; Max-Age=${400 * 24 * 60 * 60}`);
    expect(vs).not.toContain("Max-Age");
    expect(decodeURIComponent(vp.split(";")[0].slice("kx_vp=".length)).length).toBeLessThan(1024);
    expect(decode(jar, "kx_vp")).toMatchObject({ first_channel: "reddit", first_landing_path: "/play", visit_number: 1 });
    expect(decode(jar, "kx_vs")).toMatchObject({ channel: "reddit", counted: true, last: Date.now() });
  });

  it("uses a host-only, non-Secure cookie on localhost over http", async () => {
    const jar = cookieJar();
    stubWindow({ jar, hostname: "localhost", protocol: "http:" });
    const { initVisitorProfile } = await import("@/lib/visitor-profile");
    initVisitorProfile();
    expect(jar.writes.length).toBeGreaterThan(0);
    for (const w of jar.writes) {
      expect(w).not.toContain("Domain=");
      expect(w).not.toContain("Secure");
    }
  });

  it("counts a visit once across Kaiross sites and again after 30 minutes idle", async () => {
    const jar = cookieJar();
    stubWindow({ jar, hostname: "kaiross.in", referrer: "https://www.google.com/" });
    let mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile()).toMatchObject({ visit_number: 1, channel: "google", first_channel: "google" });

    // Another *.kaiross.in site, same visit (shared cookies, its own empty storage): not counted again.
    vi.resetModules();
    vi.setSystemTime(Date.now() + 5 * MIN);
    stubWindow({ jar, hostname: "chain.kaiross.in", referrer: "https://kaiross.in/" });
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile()).toMatchObject({ visit_number: 1, channel: "google", first_channel: "google" });

    // Activity refreshes `last`, so 29 minutes later it is still the same visit.
    vi.resetModules();
    vi.setSystemTime(Date.now() + 29 * MIN);
    stubWindow({ jar, hostname: "kaiross.in" });
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().visit_number).toBe(1);

    // More than 30 minutes without a page load: a new visit, first touch unchanged.
    vi.resetModules();
    vi.setSystemTime(Date.now() + 31 * MIN);
    stubWindow({ jar, hostname: "chain.kaiross.in", referrer: "https://www.bing.com/" });
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile()).toMatchObject({ visit_number: 2, channel: "search", first_channel: "google" });
  });

  it("starts a new visit when kx_vs is gone but keeps kx_vp", async () => {
    const jar = cookieJar();
    stubWindow({ jar });
    let mod = await import("@/lib/visitor-profile");
    mod.initVisitorProfile();
    jar.cookies.delete("kx_vs");
    vi.resetModules();
    stubWindow({ jar });
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().visit_number).toBe(2);
  });

  it("seeds kx_vp from the localStorage record of this origin, and the cookie wins afterwards", async () => {
    const legacy = {
      first_channel: "reddit",
      first_referrer_domain: "reddit.com",
      first_landing_path: "/old",
      first_utm_source: null,
      first_utm_medium: null,
      first_utm_campaign: null,
      visit_number: 4,
      counts: {},
      last_section: null,
    };
    const jar = cookieJar();
    const local = storage({ ["kaiross_pocketflow_visitor"]: JSON.stringify(legacy) });
    stubWindow({ jar, local, referrer: "https://www.google.com/" });
    let mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile()).toMatchObject({ first_channel: "reddit", first_landing_path: "/old", visit_number: 5 });
    expect(decode(jar, "kx_vp")).toMatchObject({ first_channel: "reddit", visit_number: 5 });

    // A different localStorage counter is ignored once the cookie exists (no merge, no double count).
    jar.cookies.delete("kx_vs");
    vi.resetModules();
    stubWindow({ jar, local });
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().visit_number).toBe(6);
  });

  it("falls back to localStorage/sessionStorage when cookies are blocked", async () => {
    const jar = cookieJar({ blocked: true });
    const local = storage();
    const session = storage();
    stubWindow({ jar, local, session, referrer: "https://www.google.com/" });
    let mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().visit_number).toBe(1);
    expect(Object.keys(local.data)).toHaveLength(1);
    expect(Object.keys(session.data)).toHaveLength(1);
    expect(jar.writes).toEqual([]);

    vi.resetModules();
    vi.setSystemTime(Date.now() + MIN);
    stubWindow({ jar, local, session });
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile()).toMatchObject({ visit_number: 1, channel: "google" });

    vi.resetModules();
    vi.setSystemTime(Date.now() + 31 * MIN);
    stubWindow({ jar, local, session });
    mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile().visit_number).toBe(2);
  });

  it("sanitizes utm values and the landing path before storing them", async () => {
    const jar = cookieJar();
    stubWindow({
      jar,
      path: `/${"p".repeat(300)}`,
      search: `?utm_source=${"a".repeat(64)}&utm_medium=${"b".repeat(65)}&utm_campaign=bad%20value`,
    });
    const { initVisitorProfile } = await import("@/lib/visitor-profile");
    initVisitorProfile();
    const stored = decode(jar, "kx_vp");
    expect(stored.first_utm_source).toBe("a".repeat(64));
    expect(stored.first_utm_medium).toBeNull();
    expect(stored.first_utm_campaign).toBeNull();
    expect(stored.first_landing_path.length).toBe(200);
  });

  it("does not write an oversize record to the cookie and falls back to localStorage", async () => {
    const jar = cookieJar();
    const big = {
      first_channel: "reddit",
      first_referrer_domain: null,
      first_landing_path: `/${"x".repeat(3000)}`,
      first_utm_source: null,
      first_utm_medium: null,
      first_utm_campaign: null,
      visit_number: 2,
      counts: {},
      last_section: null,
    };
    const local = storage({ "kaiross_pocketflow_visitor": JSON.stringify(big) });
    stubWindow({ jar, local });
    const { initVisitorProfile } = await import("@/lib/visitor-profile");
    expect(initVisitorProfile().visit_number).toBe(3);
    expect(jar.cookies.has("kx_vp")).toBe(false);
    expect(JSON.parse(local.data["kaiross_pocketflow_visitor"]).visit_number).toBe(3);
    expect(jar.cookies.has("kx_vs")).toBe(true);
  });

  it("counts a new visit exactly once when a client-side navigation follows 30+ minutes idle", async () => {
    const jar = cookieJar();
    stubWindow({ jar, path: "/", referrer: "https://www.google.com/" });
    const mod = await import("@/lib/visitor-profile");
    expect(mod.initVisitorProfile()).toMatchObject({ visit_number: 1, channel: "google" });

    // Navigation inside the visit: not a new visit, and `last` is refreshed.
    vi.setSystemTime(Date.now() + 10 * MIN);
    expect(mod.recordPageview("/a").visit_number).toBe(1);
    expect(decode(jar, "kx_vs").last).toBe(Date.now());

    // Idle for more than 30 minutes, then navigate (the referrer has changed meanwhile).
    jar.referrer = "https://www.bing.com/";
    vi.setSystemTime(Date.now() + 31 * MIN);
    expect(mod.recordPageview("/b")).toMatchObject({ visit_number: 2, channel: "search" });
    expect(decode(jar, "kx_vp")).toMatchObject({ visit_number: 2, first_channel: "google" });
    expect(decode(jar, "kx_vs")).toMatchObject({ channel: "search", last: Date.now() });

    // Further navigations (and a repeated report of the same path) do not count again.
    vi.setSystemTime(Date.now() + MIN);
    expect(mod.recordPageview("/c").visit_number).toBe(2);
    expect(mod.recordPageview("/c").visit_number).toBe(2);
  });

  it("does not start a new visit on every navigation when cookies and storage are blocked", async () => {
    const jar = cookieJar({ blocked: true });
    stubWindow({ jar, path: "/" });
    const mod = await import("@/lib/visitor-profile");
    mod.initVisitorProfile();
    vi.setSystemTime(Date.now() + 5 * MIN);
    expect(mod.recordPageview("/a").visit_number).toBe(1);
    vi.setSystemTime(Date.now() + 5 * MIN);
    expect(mod.recordPageview("/b").visit_number).toBe(1);
  });

  it("does not throw if document.cookie throws", async () => {
    const jar = cookieJar();
    Object.defineProperty(jar, "cookie", {
      get() {
        throw new Error("denied");
      },
      set() {
        throw new Error("denied");
      },
    });
    stubWindow({ jar });
    const { initVisitorProfile } = await import("@/lib/visitor-profile");
    expect(initVisitorProfile().visit_number).toBe(1);
  });
});
