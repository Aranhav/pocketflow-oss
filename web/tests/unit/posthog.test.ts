import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Stand in for the posthog-js singleton that lib/posthog.ts imports lazily. */
const posthog = vi.hoisted(() => {
  const mock = {
    init: vi.fn(),
    capture: vi.fn(),
    setPersonProperties: vi.fn(),
    register: vi.fn(),
    unregister: vi.fn(),
    get_property: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
  };
  mock.init.mockImplementation((_key: string, options?: { loaded?: (ph: unknown) => void }) => {
    options?.loaded?.(mock);
  });
  return mock;
});
vi.mock("posthog-js", () => ({ default: posthog }));

function installWindow(pathname = "/calculators", internal = false) {
  const location = { pathname, search: "", href: `https://tools.test${pathname}` };
  const requestIdleCallback = vi.fn((cb: () => void) => cb());
  vi.stubGlobal("window", {
    location,
    localStorage: { getItem: (k: string) => (internal && k === "kaiross_internal" ? "1" : null) },
    requestIdleCallback,
  });
  return { location, requestIdleCallback };
}

/** Fresh module state (queue, loaded client) for each test. */
const freshModule = async () => {
  vi.resetModules();
  return import("@/lib/posthog");
};

const captured = () =>
  (posthog.capture.mock.calls as Array<[string, Record<string, unknown> | undefined]>).map(
    ([name, props]) => [name, props]
  );

beforeEach(() => {
  for (const fn of Object.values(posthog)) (fn as ReturnType<typeof vi.fn>).mockClear?.();
  posthog.get_property.mockReset();
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("no consent gating", () => {
  it("exposes no consent API at all", async () => {
    installWindow();
    const mod = (await freshModule()) as Record<string, unknown>;
    expect(mod.setAnalyticsConsent).toBeUndefined();
    expect(mod.readStoredAnalyticsConsent).toBeUndefined();
  });

  it("never reads a consent record when initialising", async () => {
    installWindow();
    const getItem = vi.fn(() => null);
    (window as unknown as { localStorage: { getItem: typeof getItem } }).localStorage = { getItem };
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(getItem).not.toHaveBeenCalledWith("cookie-consent");
    expect(posthog.init).toHaveBeenCalledTimes(1);
  });
});

describe("lazy load and queue", () => {
  it("does not load posthog-js until loadPostHog() is called, and queues in the meantime", async () => {
    installWindow();
    const { captureEvent, loadPostHog } = await freshModule();
    captureEvent("first", { calculator: "sip" });
    captureEvent("second");
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();

    const loading = loadPostHog();
    captureEvent("during_import");
    await loading;
    captureEvent("after");

    expect(captured()).toEqual([
      ["first", { calculator: "sip" }],
      ["second", {}],
      ["during_import", {}],
      ["after", {}],
    ]);
  });

  it("queues register and person calls in order with captures", async () => {
    installWindow();
    const { captureEvent, register, setPersonProperties, loadPostHog } = await freshModule();
    register({ a: 1 });
    setPersonProperties({ p: 1 }, { q: 2 });
    captureEvent("e");
    await loadPostHog();
    expect(posthog.register).toHaveBeenCalledWith({ a: 1 });
    expect(posthog.setPersonProperties).toHaveBeenCalledWith({ p: 1 }, { q: 2 });
    expect(captured()).toEqual([["e", {}]]);
  });

  it("keeps only the newest 100 queued events", async () => {
    installWindow();
    const { captureEvent, loadPostHog } = await freshModule();
    for (let i = 0; i < 130; i++) captureEvent(`e${i}`);
    await loadPostHog();
    const names = captured().map(([name]) => name);
    expect(names).toHaveLength(100);
    expect(names[0]).toBe("e30");
    expect(names[99]).toBe("e129");
  });

  it("replays queued events with the time they were captured", async () => {
    vi.useFakeTimers();
    try {
      installWindow();
      vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
      const { captureEvent, loadPostHog } = await freshModule();
      captureEvent("a");
      vi.setSystemTime(new Date("2026-01-01T00:00:05Z"));
      captureEvent("b");
      vi.setSystemTime(new Date("2026-01-01T00:00:30Z"));
      await loadPostHog();
      const stamps = posthog.capture.mock.calls.map(([, , opts]) => opts.timestamp.toISOString());
      expect(stamps).toEqual(["2026-01-01T00:00:00.000Z", "2026-01-01T00:00:05.000Z"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("inits once when loadPostHog is called repeatedly", async () => {
    installWindow();
    const { loadPostHog } = await freshModule();
    await Promise.all([loadPostHog(), loadPostHog()]);
    await loadPostHog();
    expect(posthog.init).toHaveBeenCalledTimes(1);
  });

  it("is a no-op without a PostHog key", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
    installWindow();
    const { captureEvent, loadPostHog } = await freshModule();
    captureEvent("something_happened");
    await loadPostHog();
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("is a no-op during server rendering, when there is no window", async () => {
    const { captureEvent } = await freshModule();
    vi.stubGlobal("window", undefined);
    expect(() => captureEvent("something_happened")).not.toThrow();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("when init throws, drops the queue and turns every later call into a no-op for the session", async () => {
    installWindow();
    const { captureEvent, register, setPersonProperties, loadPostHog } = await freshModule();
    captureEvent("lost");
    posthog.init.mockImplementationOnce(() => {
      throw new Error("chunk failed");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(loadPostHog()).resolves.toBeUndefined();
    warn.mockRestore();
    expect(posthog.capture).not.toHaveBeenCalled();
    captureEvent("later");
    register({ a: 1 });
    setPersonProperties({ b: 2 });
    await loadPostHog();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(posthog.register).not.toHaveBeenCalled();
    expect(posthog.setPersonProperties).not.toHaveBeenCalled();
  });

  it("keeps going when the loaded callback throws after init", async () => {
    installWindow();
    const { captureEvent, loadPostHog } = await freshModule();
    captureEvent("queued");
    // The non-internal path of `loaded` reads get_property first.
    posthog.get_property.mockImplementationOnce(() => {
      throw new Error("loaded failed");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(loadPostHog()).resolves.toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    captureEvent("later");
    await loadPostHog();
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(captured()).toEqual([
      ["queued", {}],
      ["later", {}],
    ]);
  });
});

describe("init options", () => {
  it("matches kaiross.in: same-origin proxy, dated defaults, masked recording started on idle", async () => {
    const { requestIdleCallback } = installWindow();
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(posthog.init).toHaveBeenCalledWith("phc_test", {
      api_host: "/ingest",
      ui_host: "https://us.posthog.com",
      defaults: "2026-08-30",
      before_send: expect.any(Function),
      disable_session_recording: true,
      enable_recording_console_log: false,
      session_recording: {
        maskAllInputs: true,
        captureCanvas: { recordCanvas: false },
        recordHeaders: false,
        recordBody: false,
        maskCapturedNetworkRequestFn: expect.any(Function),
      },
      loaded: expect.any(Function),
    });
    const options = posthog.init.mock.calls[0][1];
    // No persistence override (default localStorage+cookie, shared across *.kaiross.in),
    // no manual pageview, no DNT opt-out: the same as kaiross.in.
    expect(options).not.toHaveProperty("persistence");
    expect(options).not.toHaveProperty("capture_pageview");
    expect(options).not.toHaveProperty("respect_dnt");
    expect(requestIdleCallback).toHaveBeenCalled();
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
  });

  it("does not record internal browsers", async () => {
    installWindow("/", true);
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });
});

describe("internal flag", () => {
  it("does not tag the browser as internal by default", async () => {
    installWindow();
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(posthog.register).not.toHaveBeenCalledWith({ internal: true });
    expect(posthog.setPersonProperties).not.toHaveBeenCalledWith({ internal: true });
    expect(posthog.unregister).toHaveBeenCalledWith("internal");
  });

  it("tags the browser as internal before the landing pageview when the flag is set", async () => {
    installWindow("/", true);
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(posthog.setPersonProperties).toHaveBeenCalledWith({ internal: true });
    expect(posthog.setPersonProperties).toHaveBeenCalledWith({ $internal_or_test_user: true });
    expect(posthog.register).toHaveBeenCalledWith({ internal: true });
  });

  it("undoes a previously registered flag when the browser is no longer internal", async () => {
    posthog.get_property.mockReturnValue(true);
    installWindow();
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(posthog.unregister).toHaveBeenCalledWith("internal");
    expect(posthog.setPersonProperties).toHaveBeenCalledWith({ internal: false });
    expect(posthog.setPersonProperties).toHaveBeenCalledWith({ $internal_or_test_user: false });
  });
});

describe("landing page", () => {
  it("captures the landing $pageview when the URL changed before init", async () => {
    const { location } = installWindow("/landing");
    const { loadPostHog } = await freshModule();
    location.href = "https://tools.test/next-page";
    await loadPostHog();
    const [name, props, opts] = posthog.capture.mock.calls[0];
    expect(name).toBe("$pageview");
    expect(props).toEqual({
      $current_url: "https://tools.test/landing",
      $pathname: "/landing",
      $host: "tools.test",
    });
    expect(opts.timestamp).toBeInstanceOf(Date);
  });

  it("describes the landing URL, not the current one, and carries the referrer", async () => {
    const { landingPageviewProps } = await freshModule();
    expect(landingPageviewProps("https://tools.test/calculators?x=1", "https://google.com/")).toEqual({
      $current_url: "https://tools.test/calculators?x=1",
      $pathname: "/calculators",
      $host: "tools.test",
      $referrer: "https://google.com/",
    });
  });

  it("masks recorded network entries down to origin and path", async () => {
    const { maskNetworkRequest } = await freshModule();
    const masked = maskNetworkRequest({
      name: "https://tools.test/_next/static/x.js?token=1#frag",
      requestBody: "secret",
      responseBody: "secret",
      requestHeaders: { a: "b" },
      responseHeaders: { a: "b" },
    } as never) as unknown as Record<string, unknown>;
    expect(masked.name).toBe("https://tools.test/_next/static/x.js");
    expect(masked.requestBody).toBeUndefined();
    expect(masked.responseBody).toBeUndefined();
    expect(masked.requestHeaders).toBeUndefined();
    expect(masked.responseHeaders).toBeUndefined();
  });

  it("drops /api/ requests from recordings entirely", async () => {
    const { maskNetworkRequest } = await freshModule();
    for (const name of [
      "https://tools.test/api/accounts?x=1",
      "https://tools.test/api/",
      "https://tools.test/api",
      "/api/transactions",
    ]) {
      expect(maskNetworkRequest({ name } as never), name).toBeNull();
    }
    expect(maskNetworkRequest({ name: "https://tools.test/apiary" } as never)).not.toBeNull();
  });

  it("adds no extra $pageview when only the query or fragment changed", async () => {
    const { location } = installWindow("/landing");
    const { loadPostHog } = await freshModule();
    location.href = "https://tools.test/landing?utm_source=x#top";
    await loadPostHog();
    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("adds no extra $pageview when the URL is unchanged (posthog-js records it itself)", async () => {
    installWindow("/landing");
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(posthog.capture).not.toHaveBeenCalled();
  });
});

describe("sanitizeProps", () => {
  it("keeps allow-listed, well-shaped values and drops everything else", async () => {
    const { sanitizeProps } = await freshModule();
    expect(
      sanitizeProps({
        calculator: "sip",
        kind: "kaiross",
        target: "tools.kaiross.in",
        location: "calculators",
        cta: "sign_up",
      })
    ).toEqual({
      calculator: "sip",
      kind: "kaiross",
      target: "tools.kaiross.in",
      location: "calculators",
      cta: "sign_up",
    });
  });

  it("allows only the known homepage cta values", async () => {
    const { sanitizeProps } = await freshModule();
    for (const cta of ["sign_up", "sign_in", "calculators"]) {
      expect(sanitizeProps({ cta, location: "hero" })).toEqual({ cta, location: "hero" });
    }
    expect(sanitizeProps({ cta: "someone@example.com" })).toEqual({});
    expect(sanitizeProps({ cta: "sign_up now" })).toEqual({});
  });

  it("rejects amounts, names, emails, messages, paths and unknown keys", async () => {
    const { sanitizeProps } = await freshModule();
    expect(
      sanitizeProps({
        balance: 125000,
        amount: "1,20,000",
        payee: "Landlord",
        account_name: "HDFC Salary",
        note: "rent",
        email: "a@b.c",
        calculator: "my secret account",
        kind: "other",
        target: "https://kaiross.in/path?q=1",
        location: "a b",
      })
    ).toEqual({});
  });
});

describe("beforeSend", () => {
  it("strips the query string and fragment from the page URL", async () => {
    installWindow();
    const { beforeSend } = await freshModule();
    const ev = beforeSend({
      event: "$pageview",
      properties: { $current_url: "https://pocketflow.test/calculators?tool=sip&x=1#frag" },
    });
    expect(ev.properties).toEqual({ $current_url: "https://pocketflow.test/calculators" });
  });

  it("strips query and fragment from entry and referrer URLs, including in $set and $set_once", async () => {
    installWindow();
    const { beforeSend } = await freshModule();
    const ev = beforeSend({
      event: "$pageview",
      properties: {
        $current_url: "https://tools.test/a?x=1",
        $session_entry_url: "https://tools.test/b?utm_source=n&email=a@b.c#h",
        $referrer: "https://www.google.com/search?q=secret",
        $initial_referrer: "$direct",
        utm_source: "n",
        $set: { $referrer: "https://r.test/p?q=1", $current_url: "https://tools.test/a?x=1" },
        $set_once: {
          $initial_current_url: "https://tools.test/c?token=1#f",
          $initial_referrer: "https://r.test/p#frag",
        },
      },
      $set: { $referrer: "https://r.test/z?q=1" },
      $set_once: { $initial_referrer: "https://r.test/y?q=1" },
    });
    expect(ev.properties).toEqual({
      $current_url: "https://tools.test/a",
      $session_entry_url: "https://tools.test/b",
      $referrer: "https://www.google.com/search",
      $initial_referrer: "$direct",
      utm_source: "n",
      $set: { $referrer: "https://r.test/p", $current_url: "https://tools.test/a" },
      $set_once: { $initial_current_url: "https://tools.test/c", $initial_referrer: "https://r.test/p" },
    });
    expect(ev.$set).toEqual({ $referrer: "https://r.test/z" });
    expect(ev.$set_once).toEqual({ $initial_referrer: "https://r.test/y" });
  });

  it("tolerates a malformed URL and a null event", async () => {
    installWindow();
    const { beforeSend } = await freshModule();
    expect(() => beforeSend({ event: "$pageview", properties: { $current_url: "not a url" } })).not.toThrow();
    expect(beforeSend(null)).toBeNull();
  });
});

describe("signed-in marker", () => {
  it("registers signed_in and flags the person without identifying anyone", async () => {
    installWindow();
    const { markSignedIn, markSignedOut, loadPostHog } = await freshModule();
    markSignedIn();
    await loadPostHog();
    expect(posthog.register).toHaveBeenCalledWith({ signed_in: true });
    expect(posthog.setPersonProperties).toHaveBeenCalledWith({ pocketflow_user: true }, undefined);
    expect(posthog).not.toHaveProperty("identify");
    markSignedOut();
    expect(posthog.register).toHaveBeenLastCalledWith({ signed_in: false });
  });

  it("stops session recording on sign-in and restarts it on sign-out", async () => {
    installWindow();
    const { markSignedIn, markSignedOut, loadPostHog } = await freshModule();
    await loadPostHog();
    posthog.startSessionRecording.mockClear();
    markSignedIn();
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(1);
    markSignedOut();
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
  });

  it("does not restart recording on sign-out for an internal browser", async () => {
    installWindow("/calculators", true);
    const { markSignedOut, loadPostHog } = await freshModule();
    await loadPostHog();
    markSignedOut();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });

  it("never starts recording when sign-in happened before PostHog loaded", async () => {
    installWindow();
    const { markSignedIn, loadPostHog } = await freshModule();
    markSignedIn();
    await loadPostHog();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });

  it("never starts recording on a reload of a session already marked signed in", async () => {
    installWindow();
    posthog.get_property.mockImplementation((k: string) => (k === "signed_in" ? true : undefined));
    const { loadPostHog } = await freshModule();
    await loadPostHog();
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();
  });
});

describe("app route ids", () => {
  it("scrubs account ids from reported paths", async () => {
    const { scrubAppPath } = await import("@/lib/visitor-profile");
    expect(scrubAppPath("/accounts/8f3a-12")).toBe("/accounts/:id");
    expect(scrubAppPath("/accounts")).toBe("/accounts");
    const { beforeSend } = await freshModule();
    const ev = beforeSend({
      event: "$pageview",
      properties: { $pathname: "/accounts/8f3a", $current_url: "https://x.test/accounts/8f3a?q=1" },
    });
    expect(ev.properties).toEqual({ $pathname: "/accounts/:id", $current_url: "https://x.test/accounts/:id" });
  });
});

describe("updateInterest", () => {
  it("registers every time but sets the person property only when it changes", async () => {
    installWindow();
    const { updateInterest, loadPostHog } = await freshModule();
    updateInterest("calculators"); // not loaded: ignored
    expect(posthog.register).not.toHaveBeenCalled();
    await loadPostHog();
    posthog.register.mockClear();
    posthog.setPersonProperties.mockClear();
    updateInterest("calculators");
    updateInterest("calculators");
    updateInterest("app");
    expect(posthog.register).toHaveBeenCalledTimes(3);
    expect(posthog.setPersonProperties.mock.calls).toEqual([[{ interest: "calculators" }], [{ interest: "app" }]]);
  });
});
