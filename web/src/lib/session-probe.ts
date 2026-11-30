/**
 * Runs in <head>, before first paint. Mirrors the signed-out test in
 * AppProvider (`signedIn: mode === "local" || !!session`) using the same
 * localStorage keys as lib/session.ts; storage being unreadable counts as
 * signed out there too, so it does here.
 */
export const SESSION_PROBE = `try{var l=localStorage;if(!l.getItem("pocketflow.session")&&l.getItem("pocketflow.mode")!=='"local"')throw 0}catch(e){document.documentElement.setAttribute("data-pf-out","")}`;
