/**
 * PostHog product analytics. Same project and same setup as kaiross.in and
 * tools.kaiross.in, so one PostHog project analyses every site.
 *
 * PocketFlow is a finance app: no event, property or recording may ever carry a balance,
 * amount, account or payee name, note, email or any other user data. The signed-in app is
 * blocked from recordings wholesale (`ph-no-capture` on the shell; see
 * tests/unit/analytics-privacy.test.ts) and only allow-listed properties leave the page.
 *
 * Rules this module enforces:
 *  - Browser only, and only when NEXT_PUBLIC_POSTHOG_KEY is set.
 *  - posthog-js (~300 KB) is imported dynamically, from loadPostHog(), which
 *    instrumentation-client.ts calls on the visitor's first interaction. Calls made
 *    before that are queued (capped) and replayed in order with their original
 *    timestamps once PostHog has initialised.
 *  - Default persistence (localStorage + cookie, shared across *.kaiross.in) so a visitor
 *    keeps one distinct_id between kaiross.in and tools.kaiross.in.
 *  - Session recording is on, but inputs are masked and everything marked `ph-no-capture`
 *    (the whole signed-in app and every calculator result) is blocked from recordings.
 *  - Only allow-listed, shape-checked properties ever leave the page from our own events.
 *  - Nothing here may throw: analytics must never break the app.
 */
import type { CapturedNetworkRequest, PostHog } from "posthog-js";
import { POSTHOG_PROXY_PATH, posthogHosts } from "@/lib/posthog-hosts";
import { isInternal } from "@/lib/internal-flag";
import { getVisitorProfile, scrubAppPath, type Interest } from "@/lib/visitor-profile";

type Primitive = string | number | boolean | undefined | null;
type Properties = Record<string, string | number | boolean>;

const SAFE_TOKEN = /^[a-z0-9][a-z0-9._+-]{0,39}$/i;
const isToken = (v: unknown) => typeof v === "string" && SAFE_TOKEN.test(v);

/** Keys that may be forwarded, and the shape their value must have. */
const ALLOWED: Record<string, (v: unknown) => boolean> = {
  // Which calculator (sip, fd, rd, loan, goal). Never a figure typed into it.
  calculator: isToken,
  location: isToken,
  // Which homepage call to action was clicked. Closed vocabulary.
  cta: (v) => v === "sign_up" || v === "sign_in" || v === "calculators",
  // A bare hostname (outbound links). Never a path or query.
  target: (v) => typeof v === "string" && /^[a-z0-9.-]{1,80}$/i.test(v),
  // Closed vocabulary: anything else is dropped, so a message can never ride along.
  kind: (v) =>
    v === "email" ||
    v === "phone" ||
    v === "social" ||
    v === "partner" ||
    v === "kaiross" ||
    v === "designduck" ||
    v === "external",
};

/** Drops every key that is not on the allow-list or whose value is not the expected shape. */
export function sanitizeProps(params: Record<string, Primitive>): Properties {
  const out: Properties = {};
  for (const [k, v] of Object.entries(params)) {
    const ok = ALLOWED[k];
    if (ok && ok(v)) out[k] = v as string | number | boolean;
  }
  return out;
}

const MAX_QUEUE = 100;
type QueueItem =
  | { kind: "capture"; eventName: string; properties?: Properties; timestamp: Date }
  | { kind: "register"; props: Record<string, unknown> }
  | { kind: "person"; props: Record<string, unknown>; setOnce?: Record<string, unknown> };
const queue: QueueItem[] = [];
let client: PostHog | null = null;
let loading: Promise<void> | null = null;
// Terminal: set when posthog.init itself throws. For the rest of the page load
// nothing is queued and capture/register/person calls are no-ops.
let failed = false;
// True between markSignedIn() and markSignedOut(): recording stays off while signed in.
let signedIn = false;

// init() captures $pageview for whatever URL is current when it runs, which can be a
// later page if the first interaction was a link click. Remember where the visit started
// so that landing page is not lost.
let landingHref = typeof window === "undefined" ? "" : window.location.href;
let landingTime = new Date();

/** `origin + pathname`: the part of a URL that is reported (no query, no fragment). */
function reportedUrl(href: string): string {
  try {
    const url = new URL(href);
    return `${url.origin}${scrubAppPath(url.pathname)}`;
  } catch {
    return scrubAppPath(href.split(/[?#]/)[0]);
  }
}

/**
 * The synthetic landing $pageview: posthog-js fills $pathname, $host and the title from
 * the *current* location, so the ones that describe the landing URL are set explicitly.
 */
export function landingPageviewProps(href: string, referrer = typeof document === "undefined" ? "" : document.referrer) {
  const props: Record<string, string> = { $current_url: href };
  try {
    const url = new URL(href);
    props.$pathname = scrubAppPath(url.pathname);
    props.$host = url.host;
  } catch {
    /* keep $current_url only */
  }
  if (referrer) props.$referrer = referrer;
  return props;
}

const posthogKey = () => process.env.NEXT_PUBLIC_POSTHOG_KEY;

function enqueue(item: QueueItem) {
  queue.push(item);
  if (queue.length > MAX_QUEUE) queue.shift();
}

/** Keeps the registered `interest` super property current after client-side navigation. */
let lastInterest: Interest | null = null;

/** Test hook: forget all module state. */
export function __resetPostHogForTests(): void {
  client = null;
  loading = null;
  failed = false;
  signedIn = false;
  queue.length = 0;
  lastInterest = null;
  lastVisit = null;
  landingHref = typeof window === "undefined" ? "" : window.location.href;
  landingTime = new Date();
}

/** Raw capture (no allow-list). Queued until PostHog loads. Prefer captureEvent(). */
export function capture(eventName: string, properties?: Properties): void {
  try {
    if (failed || typeof window === "undefined") return;
    if (client) {
      client.capture(eventName, properties);
      return;
    }
    if (!posthogKey()) return;
    enqueue({ kind: "capture", eventName, properties, timestamp: new Date() });
  } catch {
    /* analytics must never break the app */
  }
}

/** Capture an event of ours: only allow-listed, shape-checked properties are sent. */
export function captureEvent(name: string, params: Record<string, Primitive> = {}): void {
  capture(name, sanitizeProps(params));
}

/** Registers super properties. Queued like capture() until PostHog loads. */
export function register(props: Record<string, unknown>): void {
  try {
    if (failed || typeof window === "undefined") return;
    if (client) {
      client.register(props);
      return;
    }
    if (!posthogKey()) return;
    enqueue({ kind: "register", props });
  } catch {
    /* no-op */
  }
}

/** Sets person properties. Queued like capture() until PostHog loads. */
export function setPersonProperties(
  props: Record<string, unknown>,
  setOnce?: Record<string, unknown>
): void {
  try {
    if (failed || typeof window === "undefined") return;
    if (client) {
      client.setPersonProperties(props, setOnce);
      return;
    }
    if (!posthogKey()) return;
    enqueue({ kind: "person", props, setOnce });
  } catch {
    /* no-op */
  }
}

/**
 * Marks this browser as belonging to a PocketFlow user, without identifying anyone:
 * no email, name or user id is ever sent. Call after a successful sign-in or sign-up.
 */
export function markSignedIn(): void {
  signedIn = true;
  register({ signed_in: true });
  setPersonProperties({ pocketflow_user: true });
  // Nothing from the signed-in app may be recorded. If PostHog has not loaded yet the
  // `signedIn` flag keeps startRecordingWhenIdle from starting a recording later.
  try {
    client?.stopSessionRecording();
  } catch {
    /* no-op */
  }
}

/** Clears the `signed_in` super property on sign-out. `pocketflow_user` stays: they were one. */
export function markSignedOut(): void {
  signedIn = false;
  register({ signed_in: false });
  if (client && !isInternal()) startRecordingWhenIdle(client);
}

export function updateInterest(interest: Interest): void {
  try {
    if (!client) return;
    client.register({ interest });
    // Only $set the person property when the value changed, not on every navigation.
    if (interest !== lastInterest) {
      lastInterest = interest;
      client.setPersonProperties({ interest });
    }
  } catch {
    /* no-op */
  }
}

/**
 * Re-registers the visit after a client-side navigation started a new visit (the tab sat idle
 * past the visit timeout). Only acts when visit_number changed since it was last registered.
 */
let lastVisit: number | null = null;

export function updateVisit(p: { channel: string; visit_number: number }) {
  try {
    if (!client || p.visit_number === lastVisit) return;
    lastVisit = p.visit_number;
    client.register({ channel: p.channel, visit_number: p.visit_number });
    client.setPersonProperties({ last_channel: p.channel, visit_number: p.visit_number });
  } catch {
    // Never throw from analytics.
  }
}

type LoadedPostHog = Parameters<NonNullable<NonNullable<Parameters<PostHog["init"]>[1]>["loaded"]>>[0];

function startRecordingWhenIdle(ph: LoadedPostHog) {
  const start = () => {
    try {
      if (signedIn) return;
      ph.startSessionRecording();
    } catch {
      // Recording is best-effort.
    }
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(start, { timeout: 2000 });
  } else {
    setTimeout(start, 0);
  }
}

function registerVisitorProfile(ph: LoadedPostHog) {
  const p = getVisitorProfile();
  if (!p) return;
  lastInterest = p.interest;
  lastVisit = p.visit_number;
  ph.register({
    site: "pocketflow",
    channel: p.channel,
    first_channel: p.first_channel,
    interest: p.interest,
    device: p.device,
    visit_number: p.visit_number,
  });
  ph.setPersonProperties(
    { last_channel: p.channel, interest: p.interest, device: p.device, visit_number: p.visit_number },
    {
      first_channel: p.first_channel,
      first_referrer_domain: p.first_referrer_domain,
      first_landing_path: p.first_landing_path,
      first_utm_source: p.first_utm_source,
      first_utm_medium: p.first_utm_medium,
      first_utm_campaign: p.first_utm_campaign,
    }
  );
}

/** Properties that hold a full URL and must never leave the page with a query or fragment. */
const URL_PROPS = [
  "$current_url",
  "$session_entry_url",
  "$initial_current_url",
  "$referrer",
  "$initial_referrer",
] as const;

/** Properties that hold a bare path; app route ids are scrubbed from them. */
const PATH_PROPS = ["$pathname", "$initial_pathname"] as const;

/** Drops the query string and fragment of every URL property in `bag`, in place. */
function stripUrlProps(bag: unknown): void {
  if (!bag || typeof bag !== "object") return;
  const record = bag as Record<string, unknown>;
  for (const key of URL_PROPS) {
    if (typeof record[key] === "string") record[key] = reportedUrl(record[key] as string);
  }
  for (const key of PATH_PROPS) {
    if (typeof record[key] === "string") record[key] = scrubAppPath(record[key] as string);
  }
}

/**
 * Runs on every event just before it is sent.
 *  - Query strings and fragments never leave the page in `$current_url`, the entry and
 *    referrer URLs, or their copies inside `$set` / `$set_once`: they can carry user state.
 *    UTM/click-id properties are read separately by posthog-js and are unaffected.
 *
 * Session recording does not pass through here (snapshots are not sent via before_send);
 * recorded page URLs are masked by maskNetworkRequest, which posthog-js also applies to
 * the `href` of recording meta and $pageview events.
 */
export function beforeSend<
  T extends { event?: string; properties?: Record<string, unknown>; $set?: unknown; $set_once?: unknown } | null,
>(event: T): T {
  try {
    if (!event?.properties) return event;
    const props = event.properties;
    stripUrlProps(props);
    stripUrlProps(props.$set);
    stripUrlProps(props.$set_once);
    stripUrlProps(event.$set);
    stripUrlProps(event.$set_once);
  } catch {
    /* never block an event over a malformed URL */
  }
  return event;
}

/**
 * Recorded network entries keep timing and status only: no query, fragment, headers or
 * bodies. Requests to our own API (`/api/...`) are dropped from recordings altogether, so
 * the API surface never appears in one.
 */
export function maskNetworkRequest<T extends CapturedNetworkRequest>(data: T): T | null {
  const out = { ...data, requestHeaders: undefined, responseHeaders: undefined, requestBody: undefined, responseBody: undefined };
  try {
    const url = new URL(data.name);
    out.name = `${url.origin}${url.pathname}`;
  } catch {
    out.name = String(data.name ?? "").split(/[?#]/)[0];
  }
  let path = out.name;
  try {
    path = new URL(out.name, "https://placeholder.invalid").pathname;
  } catch {
    /* keep the raw name */
  }
  if (path === "/api" || path.startsWith("/api/")) return null;
  return out;
}

/** Internal flag and visitor profile; runs inside init's `loaded` callback. */
function runLoaded(ph: LoadedPostHog) {
  if (isInternal()) {
    ph.setPersonProperties({ internal: true });
    ph.register({ internal: true });
    // Same property DesignDuck sets, so one dashboard filter covers every site.
    ph.setPersonProperties({ $internal_or_test_user: true });
  } else {
    // register() persists in posthog's storage, so ?kaiross_internal=0 has to undo it.
    const wasInternal = ph.get_property("internal");
    ph.unregister("internal");
    if (wasInternal) {
      ph.setPersonProperties({ internal: false });
      ph.setPersonProperties({ $internal_or_test_user: false });
    }
  }
  registerVisitorProfile(ph);
  // `signed_in` persists in posthog's storage, so a reload or new tab of a restored
  // session is still known to be signed in even though markSignedIn() has not run yet.
  if (ph.get_property("signed_in") === true) signedIn = true;
  if (!isInternal()) startRecordingWhenIdle(ph);
}

export function loadPostHog(): Promise<void> {
  if (failed) return Promise.resolve();
  if (loading) return loading;
  const key = posthogKey();
  if (typeof window === "undefined") return Promise.resolve();
  if (!key) {
    queue.length = 0;
    return Promise.resolve();
  }
  loading = (async () => {
    try {
      const { default: posthog } = await import("posthog-js");
      posthog.init(key, {
        api_host: POSTHOG_PROXY_PATH,
        ui_host: posthogHosts().ui,
        // Dated defaults snapshot: among other things it sets capture_pageview to
        // 'history_change', so App Router navigations record $pageview/$pageleave
        // exactly once each without a route tracker of our own.
        defaults: "2026-08-30",
        before_send: beforeSend as never,
        // Started from `loaded` once the browser is idle, so recording begins at
        // the first interaction (the moment PostHog loads) without blocking it.
        // `ph-no-capture` elements (the user's files, previews and results) are blocked
        // from recordings by posthog-js itself; see tests/unit/analytics-privacy.test.ts.
        disable_session_recording: true,
        // Spelled out so a dated `defaults` bump can't switch on extras: no canvas frames,
        // no console log. posthog-js ORs recordHeaders/recordBody with the remote config,
        // so maskNetworkRequest is what actually drops headers and bodies (and strips the
        // query string and fragment from recorded request URLs); keep it.
        enable_recording_console_log: false,
        session_recording: {
          maskAllInputs: true,
          captureCanvas: { recordCanvas: false },
          recordHeaders: false,
          recordBody: false,
          maskCapturedNetworkRequestFn: maskNetworkRequest,
        },
        // Runs before posthog-js schedules the landing $pageview, so that hit
        // already carries (or no longer carries) the internal flag.
        loaded: (ph) => {
          try {
            runLoaded(ph);
          } catch {
            // PostHog has initialised; a failure in our own setup (internal flag, visitor
            // profile, starting the recording) must not take analytics down with it.
          }
        },
      });
      if (landingHref && reportedUrl(window.location.href) !== reportedUrl(landingHref)) {
        posthog.capture("$pageview", landingPageviewProps(landingHref), { timestamp: landingTime });
      }
      client = posthog;
      // Replay in capture order, before any new event can overtake the queue.
      for (const item of queue.splice(0)) {
        if (item.kind === "register") posthog.register(item.props);
        else if (item.kind === "person") posthog.setPersonProperties(item.props, item.setOnce);
        else posthog.capture(item.eventName, item.properties, { timestamp: item.timestamp });
      }
    } catch (error) {
      // Blocked or failed chunk, or init threw. Terminal for this page load: drop the queue
      // and stop enqueuing, so analytics calls become no-ops rather than growing a queue
      // nobody will ever flush.
      console.warn("PostHog failed to load", error);
      failed = true;
      queue.length = 0;
    }
  })();
  return loading;
}
