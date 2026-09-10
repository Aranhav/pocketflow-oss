"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";

/**
 * Navigate, and guarantee the tap does something.
 *
 * `router.push` cannot move until it has the target route's payload. When that
 * fetch fails — no cached copy and no usable connection — the router gives up
 * quietly: no error, no navigation, the screen simply does not change. From
 * the outside that is indistinguishable from the app having frozen, which is
 * exactly how it felt when tapping a tab in a dead spot did nothing.
 *
 * So the push is watched. If the URL has not moved by the time it should have,
 * the navigation is redone as a full page load. That costs a reload, but the
 * service worker can always answer a document request from the shell cache, so
 * it always gets somewhere.
 *
 * The push itself is wrapped in a view transition where the browser has one, so
 * a tab change cross-fades instead of blinking. That is decoration only: the
 * push happens inside the callback either way, the watchdog below is scheduled
 * outside it, and a browser without the API (or a user who has asked for less
 * motion) simply gets the plain push plus the CSS fade in globals.css.
 */

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

export function useNavigate() {
  const router = useRouter();

  return useCallback(
    (href: string) => {
      const push = () => router.push(href);
      // Typed as always present by lib.dom, so the guard has to be a runtime
      // one: iOS Safari, the device this matters most on, does not have it.
      if (typeof document.startViewTransition === "function" && !prefersReducedMotion()) {
        // The transition resolves as soon as the callback returns; the router's
        // own work continues after it. That is what we want -- the snapshot is
        // taken and released immediately, so a slow route can never freeze the
        // screen behind a held transition.
        document.startViewTransition(push).finished.catch(() => {});
      } else {
        push();
      }

      // The watchdog exists for one case: offline, where the router cannot
      // fetch the route payload and gives up silently. Online it must never
      // fire -- a slow but successful navigation would be cut off by a full
      // reload, and a reload through the service worker's fallback could land
      // on a different screen than the one tapped. So the reload is attempted
      // only when the browser reports no connection, and only to the same href.
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        const target = href.split("?")[0];
        window.setTimeout(() => {
          if (window.location.pathname !== target && navigator.onLine === false) {
            window.location.assign(href);
          }
        }, 1500);
      }
    },
    [router],
  );
}
