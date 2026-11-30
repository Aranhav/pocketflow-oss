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
