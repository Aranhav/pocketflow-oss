/**
 * Runs in <head>, before first paint. Mirrors the signed-out test in
 * AppProvider (`signedIn: mode === "local" || !!session`) using the same
 * localStorage keys as lib/session.ts; storage being unreadable counts as
 * signed out there too, so it does here.
 */
export const SESSION_PROBE = `try{var l=localStorage;if(!l.getItem("pocketflow.session")&&l.getItem("pocketflow.mode")!=='"local"')throw 0}catch(e){document.documentElement.setAttribute("data-pf-out","")}`;

/**
 * For the homepage, which is hidden until `data-pf-out` is set (globals.css).
 * Without scripting the probe never runs, and such a visitor cannot be signed
 * in, so show the homepage and drop the splash.
 */
export const NOSCRIPT_HOME_CSS =
  ".pf-boot-home{display:block!important}.pf-boot-splash-home{display:none!important}";
