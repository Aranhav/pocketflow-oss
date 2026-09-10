"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

import { readViewPrefs } from "@/lib/view-prefs";

const FLAG = "pocketflow.started";

/**
 * Opens the app on the screen the user chose in Settings.
 *
 * Only on the first load of the document, and only when that load was at "/".
 * A tap on the Dashboard tab later is a navigation inside the app and must
 * land where the person asked -- an earlier version re-ran on every visit to
 * "/" and bounced people back to Activity, which read as the tab flickering and
 * reverting. The path is captured once at mount so later route changes never
 * enter the check; the session flag covers a second document load in the
 * same tab (a reload), where a bounce would be just as wrong.
 */
export function StartScreenRedirect() {
  const router = useRouter();
  const pathname = usePathname();
  const initialPath = useRef(pathname);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (initialPath.current !== "/") return;
    try {
      if (window.sessionStorage.getItem(FLAG)) return;
      window.sessionStorage.setItem(FLAG, "1");
    } catch {
      return;
    }
    const target = readViewPrefs().startScreen;
    if (target !== "/") router.replace(target);
    // Mount-only by design; see the comment above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
