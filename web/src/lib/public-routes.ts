/** Pages with no shell at all: the ones you see before there is an app. */
export const PUBLIC_ROUTES = ["/sign-in", "/sign-up", "/offline"];

/**
 * Public, but still part of the app.
 *
 * The calculators are arithmetic on numbers typed into the page — they read
 * nothing from the API and write nothing back — so demanding an account before
 * showing them turned a page worth finding from a search engine into a login
 * wall. They render inside the ordinary shell, with a sign-in button where the
 * account avatar would be.
 */
export const PUBLIC_APP_ROUTES = ["/calculators"];

export function isPublicRoute(pathname: string): boolean {
  return PUBLIC_ROUTES.includes(pathname);
}

export function isPublicAppRoute(pathname: string): boolean {
  return PUBLIC_APP_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/** Any route that needs no session, so its content can be server-rendered as is. */
export function isPublicPath(pathname: string): boolean {
  return isPublicRoute(pathname) || isPublicAppRoute(pathname);
}

export type GateShell = "bare" | "signedOut" | "signedIn" | "splash" | "none";

/**
 * What AuthGate puts around its children. Kept pure so the one property that
 * matters can be tested: a public app route is wrapped in the app shell both
 * before and after the session is read, so the children are never remounted
 * (which would drop typed input and re-fire analytics).
 *
 * - bare: children alone (sign-in, sign-up, offline)
 * - signedOut / signedIn: children inside AppShell, with that chrome
 * - splash: the boot splash, for pages that do need a session
 * - none: nothing; the visitor is being redirected to sign in
 */
export function gateShell(pathname: string, ready: boolean, signedIn: boolean): GateShell {
  if (isPublicRoute(pathname)) return "bare";
  if (isPublicAppRoute(pathname)) return ready && signedIn ? "signedIn" : "signedOut";
  if (!ready) return "splash";
  return signedIn ? "signedIn" : "none";
}
