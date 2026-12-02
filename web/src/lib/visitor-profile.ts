/**
 * visit_number semantics: it counts visits across every *.kaiross.in site. The long-lived
 * record (first_* fields, visit_number) lives in a first-party cookie, `kx_vp`, scoped to
 * `.kaiross.in` so all sites share it; a visit marker, `kx_vs` (session cookie), holds the
 * channel and the time of the last page load. A load is a new visit when there is no marker
 * or the last load was more than 30 minutes ago, so hopping between Kaiross sites inside one
 * visit counts once. Off *.kaiross.in the cookies are host-only. If cookies are blocked the
 * per-origin localStorage/sessionStorage record is used instead; an existing localStorage
 * record seeds the cookie once. It is incremented here at init, so it advances even if
 * PostHog never loads (blocked, no key, or the visitor never interacts).
 *
 * A small "visitor profile" (channel, interest, device, visit
 * number) that is registered on every PostHog event. Everything here is
 * synchronous and dependency-free so it can run before the app hydrates.
 * Only hostnames are stored, never full referrer URLs, and no PII.
 */
export type Channel =
  | 'reddit'
  | 'google'
  | 'search'
  | 'ai'
  | 'social'
  | 'designduck'
  | 'kaiross'
  | 'tools'
  | 'partner'
  | 'referral'
  | 'direct';
/** What the visitor is looking at: a section of the site. */
export type Interest = 'calculators' | 'app' | 'home' | 'auth' | 'other';
export type Device = 'mobile' | 'tablet' | 'desktop' | 'inapp';

export interface VisitorProfile {
  channel: Channel;
  first_channel: Channel;
  first_referrer_domain: string | null;
  first_landing_path: string;
  first_utm_source: string | null;
  first_utm_medium: string | null;
  first_utm_campaign: string | null;
  interest: Interest;
  device: Device;
  visit_number: number;
  timezone: string | null;
}

export const PARTNER_HOSTS = ['skynetww.com', 'shipuniversal.com'];

const VISITOR_KEY = 'kaiross_pocketflow_visitor';
const SESSION_KEY = 'kaiross_pocketflow_session';
const INTERESTS: Interest[] = ['calculators', 'app', 'home', 'auth', 'other'];

/** Signed-in routes; everything under them is the app proper. */
const APP_SECTIONS = [
  'accounts',
  'budgets',
  'categories',
  'dashboard',
  'household',
  'import',
  'investments',
  'recurring',
  'reports',
  'settings',
  'transactions',
];
const OWN_DOMAIN = 'kaiross.in';

/** True when `host` is `domain` or one of its subdomains. */
export function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

const stripWww = (host: string) => host.replace(/^www\./, '');

const AI_HOSTS = ['chatgpt.com', 'chat.openai.com', 'perplexity.ai', 'claude.ai', 'gemini.google.com', 'copilot.microsoft.com'];
const SEARCH_HOSTS = ['bing.com', 'duckduckgo.com', 'search.brave.com', 'ecosia.org', 'baidu.com'];
const SOCIAL_HOSTS = [
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'lnkd.in',
  'x.com',
  'twitter.com',
  't.co',
  'youtube.com',
  'threads.net',
];

// google.<tld> and any subdomain of it (news.google.com, www.google.co.in, ...).
const GOOGLE_HOST = /^(?:[a-z0-9-]+\.)*google\.(?:com?\.[a-z]{2}|[a-z]{2,3})$/;

/** Channel for a bare hostname, or null when it is the site itself (internal navigation). */
function channelForHost(rawHost: string, currentHost: string): Channel | null {
  const host = stripWww(rawHost.toLowerCase());
  if (!host) return null;
  if (hostMatches(host, 'reddit.com') || host === 'redd.it' || host === 'com.reddit.frontpage') return 'reddit';
  if (AI_HOSTS.some((h) => hostMatches(host, h))) return 'ai';
  // Android's email app and Gmail on the web are mail clients, not search.
  if (host === 'mail.google.com' || host === 'com.google.android.gm') return 'referral';
  if (GOOGLE_HOST.test(host) || host === 'com.google.android.googlequicksearchbox') return 'google';
  if (SEARCH_HOSTS.some((h) => hostMatches(host, h)) || /(^|\.)(yahoo|yandex)\./.test(host)) return 'search';
  if (SOCIAL_HOSTS.some((h) => hostMatches(host, h))) return 'social';
  if (hostMatches(host, 'designduck.in')) return 'designduck';
  if (host === 'tools.kaiross.in') return 'tools';
  if (PARTNER_HOSTS.some((h) => hostMatches(host, h))) return 'partner';
  // This site itself (pocketflow.kaiross.in) is internal navigation; the main kaiross.in
  // site, the tools hub and the other subdomains are the sister sites sending traffic here.
  if (host === stripWww(currentHost.toLowerCase())) return null;
  if (hostMatches(host, OWN_DOMAIN)) return 'kaiross';
  if (host === 'localhost') return 'direct';
  return 'referral';
}

const UTM_TABLE: Array<[string[], Channel]> = [
  [['reddit'], 'reddit'],
  [['google'], 'google'],
  [['bing', 'yahoo', 'duckduckgo', 'brave', 'ecosia', 'yandex', 'baidu'], 'search'],
  [['chatgpt', 'openai', 'perplexity', 'claude', 'gemini', 'copilot'], 'ai'],
  [['facebook', 'fb', 'instagram', 'ig', 'linkedin', 'twitter', 'x', 't', 'youtube', 'threads'], 'social'],
  [['designduck'], 'designduck'],
  [['kaiross', 'pocketflow'], 'kaiross'],
  [['tools'], 'tools'],
  [['skynetww', 'shipuniversal'], 'partner'],
];

function channelForUtm(utmSource: string, currentHost: string): Channel {
  const utm = utmSource.trim().toLowerCase();
  for (const [names, channel] of UTM_TABLE) if (names.includes(utm)) return channel;
  if (utm.includes('.')) {
    const byHost = channelForHost(utm, currentHost);
    if (byHost && byHost !== 'direct') return byHost;
  }
  return 'referral';
}

const HOSTNAME = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

/** The referrer's hostname, or null when absent or not a plausible hostname (max 253 chars). */
export function referrerHostname(referrer: string | null): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.toLowerCase();
    return host.length <= 253 && HOSTNAME.test(host) ? host : null;
  } catch {
    return null;
  }
}

/** A utm_* value: letters, digits, `.`, `_`, `-`, at most 64 characters. Anything else is dropped. */
export function sanitizeUtm(value: string | null | undefined): string | null {
  return value && /^[A-Za-z0-9._-]{1,64}$/.test(value) ? value : null;
}

/** Replaces the id in dynamic app routes (`/accounts/<id>`) so ids never reach analytics. */
export function scrubAppPath(pathname: string): string {
  return pathname.replace(/^\/accounts\/[^/]+/, '/accounts/:id');
}

/** A landing path: path only (no query or fragment), starting with `/`, at most 200 characters. */
export function sanitizeLandingPath(pathname: string | null | undefined): string {
  const path = scrubAppPath((pathname ?? '').split(/[?#]/)[0]);
  return path.startsWith('/') ? path.slice(0, 200) : '/';
}

export function classifyChannel(input: {
  referrer: string | null;
  utmSource: string | null;
  currentHost: string;
}): Channel {
  if (input.utmSource && input.utmSource.trim()) return channelForUtm(input.utmSource, input.currentHost);
  const host = referrerHostname(input.referrer);
  if (!host) return 'direct';
  return channelForHost(host, input.currentHost) ?? 'direct';
}

/** Path segments of `pathname`, without query or fragment. */
function segments(pathname: string): string[] {
  return pathname.split(/[?#]/)[0].split('/').filter(Boolean);
}

/** `pathname` normalised to `/a/b` (no query or fragment, no trailing slash). */
export function normalizePath(pathname: string): string {
  return `/${segments(pathname).join('/')}`;
}

/**
 * The section a path belongs to. Null for pages that say nothing about interest
 * (offline, 404, unknown routes), which are not counted.
 */
export function sectionForPath(pathname: string): Interest | null {
  const [first] = segments(pathname);
  if (!first) return 'home';
  if (first === 'calculators') return 'calculators';
  if (first === 'sign-in' || first === 'sign-up') return 'auth';
  if (APP_SECTIONS.includes(first)) return 'app';
  return null;
}

export function detectDevice(ua: string, viewportWidth: number): Device {
  if (/Reddit|FBAN|FBAV|Instagram|LinkedInApp|Twitter/i.test(ua)) return 'inapp';
  if (/iPad/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Mobi|iPhone/i.test(ua) || viewportWidth < 600) return 'mobile';
  if (viewportWidth <= 1024 && /Android|iPhone|iPad|Mobi|Tablet|Silk/i.test(ua)) return 'tablet';
  return 'desktop';
}

interface StoredVisitor {
  first_channel: Channel;
  first_referrer_domain: string | null;
  first_landing_path: string;
  first_utm_source: string | null;
  first_utm_medium: string | null;
  first_utm_campaign: string | null;
  visit_number: number;
  counts: Partial<Record<Interest, number>>;
  last_section: Interest | null;
}

interface StoredSession {
  channel: Channel;
  counted: boolean;
  /** ms timestamp of the last page load; a visit ends after 30 minutes without one. */
  last?: number;
}

let current: VisitorProfile | null = null;
let stored: StoredVisitor | null = null;
// Last normalised pathname counted for this page load. init counts the landing path, and
// each counted pageview updates it, so repeated reports (React Strict Mode's
// double effect) of the same path are idempotent.
let lastCountedPath: string | null = null;
// When this page load last reported activity (init or a counted pageview), in ms.
let lastActivity = 0;

function readJson<T>(kind: 'localStorage' | 'sessionStorage', key: string): T | null {
  try {
    const raw = window[kind].getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(kind: 'localStorage' | 'sessionStorage', key: string, value: unknown) {
  try {
    window[kind].setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be blocked; the in-memory profile still works for this page.
  }
}

const VISITOR_COOKIE = 'kx_vp';
const SESSION_COOKIE = 'kx_vs';
const VISIT_TIMEOUT_MS = 30 * 60 * 1000;
const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;
const COOKIE_MAX_LENGTH = 1500;

/** `.kaiross.in` on kaiross.in and its subdomains (one cookie for the whole network); null (host-only) elsewhere. */
export function cookieDomainFor(hostname: string | null | undefined): string | null {
  const host = String(hostname ?? '').toLowerCase();
  return hostMatches(host, OWN_DOMAIN) ? `.${OWN_DOMAIN}` : null;
}

/** A visit is new without a session marker, or when the last page load was more than 30 minutes ago. */
export function isNewVisit(session: StoredSession | null | undefined, now: number): boolean {
  if (!session?.channel || !session.counted) return true;
  const last = Number(session.last);
  return !Number.isFinite(last) || now - last > VISIT_TIMEOUT_MS;
}

function readCookie(name: string): string | null {
  try {
    for (const part of window.document.cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
    }
  } catch {
    // Cookies unavailable.
  }
  return null;
}

function readCookieJson<T>(name: string): T | null {
  try {
    const raw = readCookie(name);
    return raw ? (JSON.parse(decodeURIComponent(raw)) as T) : null;
  } catch {
    return null;
  }
}

/** Writes a first-party cookie. True only if it reads back (false when cookies are blocked or the value is too big). */
function writeCookieJson(name: string, value: unknown, maxAgeSeconds?: number): boolean {
  try {
    const encoded = encodeURIComponent(JSON.stringify(value));
    if (encoded.length > COOKIE_MAX_LENGTH) return false;
    const domain = cookieDomainFor(window.location.hostname);
    window.document.cookie =
      `${name}=${encoded}; Path=/; SameSite=Lax` +
      (maxAgeSeconds ? `; Max-Age=${maxAgeSeconds}` : '') +
      (domain ? `; Domain=${domain}` : '') +
      (window.location.protocol === 'https:' ? '; Secure' : '');
    return readCookie(name) === encoded;
  } catch {
    return false;
  }
}

/** The shared cookie wins; otherwise this origin's localStorage record (migration, or cookies blocked). */
function readVisitor(): StoredVisitor | null {
  const fromCookie = readCookieJson<StoredVisitor>(VISITOR_COOKIE);
  if (fromCookie?.first_channel) return fromCookie;
  const fromLocal = readJson<StoredVisitor>('localStorage', VISITOR_KEY);
  return fromLocal?.first_channel ? fromLocal : null;
}

function writeVisitor(visitor: StoredVisitor) {
  if (!writeCookieJson(VISITOR_COOKIE, visitor, COOKIE_MAX_AGE_S)) writeJson('localStorage', VISITOR_KEY, visitor);
}

function readSession(now: number): StoredSession | null {
  const fromCookie = readCookieJson<StoredSession>(SESSION_COOKIE);
  if (fromCookie) return fromCookie;
  const fromTab = readJson<StoredSession>('sessionStorage', SESSION_KEY);
  // A tab marker from before the cookie existed has no timestamp: it is a live visit.
  return fromTab ? { ...fromTab, last: fromTab.last ?? now } : null;
}

function writeSession(session: StoredSession) {
  if (!writeCookieJson(SESSION_COOKIE, session)) writeJson('sessionStorage', SESSION_KEY, session);
}

function computeInterest(s: StoredVisitor): Interest {
  let best: Interest = 'other';
  let max = 0;
  for (const i of INTERESTS) {
    const n = s.counts[i] ?? 0;
    if (n > max) {
      max = n;
      best = i;
    }
  }
  const last = s.last_section;
  if (last && max > 0 && (s.counts[last] ?? 0) === max) return last;
  return best;
}

function count(s: StoredVisitor, pathname: string) {
  const section = sectionForPath(pathname);
  if (!section) return;
  s.counts[section] = (s.counts[section] ?? 0) + 1;
  s.last_section = section;
}

function timezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

function build(s: StoredVisitor, channel: Channel, device: Device): VisitorProfile {
  return {
    channel,
    first_channel: s.first_channel,
    first_referrer_domain: s.first_referrer_domain,
    first_landing_path: s.first_landing_path,
    first_utm_source: s.first_utm_source,
    first_utm_medium: s.first_utm_medium,
    first_utm_campaign: s.first_utm_campaign,
    interest: computeInterest(s),
    device,
    visit_number: s.visit_number,
    timezone: timezone(),
  };
}

export function initVisitorProfile(): VisitorProfile {
  try {
    if (typeof window === 'undefined') throw new Error('no window');
    const loc = window.location;
    const params = new URLSearchParams(loc.search);
    const utmSource = sanitizeUtm(params.get('utm_source'));
    const referrer = window.document?.referrer || null;
    const host = loc.hostname ?? '';
    const device = detectDevice(window.navigator?.userAgent ?? '', window.innerWidth ?? 1280);

    const now = Date.now();
    const session = readSession(now);
    const isNewSession = isNewVisit(session, now);
    const channel = isNewSession
      ? classifyChannel({ referrer, utmSource, currentHost: host })
      : session!.channel;

    let visitor = readVisitor();
    if (!visitor) {
      visitor = {
        first_channel: channel,
        first_referrer_domain: referrerHostname(referrer),
        first_landing_path: sanitizeLandingPath(loc.pathname),
        first_utm_source: utmSource,
        first_utm_medium: sanitizeUtm(params.get('utm_medium')),
        first_utm_campaign: sanitizeUtm(params.get('utm_campaign')),
        visit_number: 0,
        counts: {},
        last_section: null,
      };
    }
    visitor.counts = visitor.counts ?? {};
    if (isNewSession) {
      visitor.visit_number = (visitor.visit_number || 0) + 1;
    }
    writeSession({ channel, counted: true, last: now } satisfies StoredSession);
    count(visitor, loc.pathname);
    writeVisitor(visitor);

    stored = visitor;
    lastActivity = now;
    lastCountedPath = normalizePath(loc.pathname);
    current = build(visitor, channel, device);
  } catch {
    const channel: Channel = 'direct';
    stored = {
      first_channel: channel,
      first_referrer_domain: null,
      first_landing_path: '/',
      first_utm_source: null,
      first_utm_medium: null,
      first_utm_campaign: null,
      visit_number: 1,
      counts: {},
      last_section: null,
    };
    lastCountedPath = null;
    lastActivity = Date.now();
    current = build(stored, channel, 'desktop');
  }
  return current;
}

/**
 * Merge this tab's in-memory record with the stored (cookie) record now.
 * visit_number and each section count take the larger value; first-touch
 * fields come from the existing stored record when it has them and are never
 * overwritten.
 */
function mergeStored(fromStorage: StoredVisitor | null, memory: StoredVisitor): StoredVisitor {
  if (!fromStorage || !fromStorage.first_channel) return memory;
  const counts: StoredVisitor['counts'] = { ...(fromStorage.counts ?? {}) };
  for (const i of INTERESTS) {
    const n = Math.max(fromStorage.counts?.[i] ?? 0, memory.counts[i] ?? 0);
    if (n > 0) counts[i] = n;
  }
  return {
    first_channel: fromStorage.first_channel,
    first_referrer_domain: fromStorage.first_referrer_domain ?? memory.first_referrer_domain,
    first_landing_path: fromStorage.first_landing_path || memory.first_landing_path,
    first_utm_source: fromStorage.first_utm_source ?? memory.first_utm_source,
    first_utm_medium: fromStorage.first_utm_medium ?? memory.first_utm_medium,
    first_utm_campaign: fromStorage.first_utm_campaign ?? memory.first_utm_campaign,
    visit_number: Math.max(fromStorage.visit_number || 0, memory.visit_number || 0),
    counts,
    last_section: memory.last_section,
  };
}

export function recordPageview(pathname: string): VisitorProfile {
  if (!current || !stored) return initVisitorProfile();
  const normalized = normalizePath(pathname);
  try {
    const now = Date.now();
    // A tab left idle past the visit timeout and then navigated starts a new visit. The shared
    // session marker decides (another tab or Kaiross site may have kept the visit alive), and
    // this page's own idle time guards against storage that cannot persist a marker at all.
    const newVisit = isNewVisit(readSession(now), now) && now - lastActivity > VISIT_TIMEOUT_MS;
    lastActivity = now;
    // The landing path was already counted by init; skip repeats of the same path.
    if (!newVisit && normalized === lastCountedPath) {
      writeSession({ channel: current.channel, counted: true, last: now });
      return current;
    }
    lastCountedPath = normalized;
    // Other tabs or Kaiross sites may have written since this one loaded: merge rather than
    // overwrite, so counts and visit_number only ever grow.
    stored = mergeStored(readVisitor(), stored);
    let channel = current.channel;
    if (newVisit) {
      stored.visit_number = (stored.visit_number || 0) + 1;
      channel = classifyChannel({
        referrer: window.document?.referrer || null,
        utmSource: sanitizeUtm(new URLSearchParams(window.location.search).get('utm_source')),
        currentHost: window.location.hostname ?? '',
      });
    }
    count(stored, normalized);
    writeVisitor(stored);
    writeSession({ channel, counted: true, last: now });
    current = { ...current, channel, visit_number: stored.visit_number, interest: computeInterest(stored) };
  } catch {
    // Never throw from analytics.
  }
  return current;
}

export function getVisitorProfile(): VisitorProfile | null {
  return current;
}
