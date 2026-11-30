"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { useApp } from "@/lib/app-context";
import { isPublicAppRoute, isPublicRoute } from "@/lib/public-routes";
import { AppShell } from "./AppShell";
import { SignInView } from "./SignInView";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { ready, signedIn } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const isPublic = isPublicRoute(pathname);
  const isPublicApp = isPublicAppRoute(pathname);

  useEffect(() => {
    if (ready && !signedIn && !isPublic && !isPublicApp) router.replace("/sign-in");
  }, [ready, signedIn, isPublic, isPublicApp, router]);

  // Session state lives in localStorage, so the server cannot know whether the
  // user is signed in. Pages that need no session (sign-in, sign-up, offline and
  // the calculators) render at once, so their server-rendered HTML is what the visitor sees rather than a
  // blank spinner until hydration.
  //
  // Everywhere else the server renders two candidates and CSS picks one before
  // first paint: a tiny inline script in the layout sets `data-pf-out` on <html>
  // when localStorage holds no session (see lib/session-probe.ts), which reveals
  // the sign-in card -- where that visitor is about to be sent anyway -- instead of
  // the splash. A signed-in visitor never sees a login form flash: without the
  // attribute only the splash shows. Either way the first paint is real,
  // server-rendered content, not something that waits on hydration.
  if (!ready) {
    if (isPublic || isPublicApp) return <>{children}</>;
    return (
      <>
        <Stack
          className="pf-boot-splash"
          role="status"
          spacing={1.5}
          sx={{ alignItems: "center", justifyContent: "center", minHeight: "100dvh" }}
        >
          <Typography variant="h1">PocketFlow</Typography>
          <CircularProgress size={24} aria-label="Loading" />
          <Typography variant="caption" color="text.secondary">
            Opening your ledger…
          </Typography>
        </Stack>
        <div className="pf-boot-signin">
          <SignInView />
        </div>
      </>
    );
  }

  if (isPublic) return <>{children}</>;
  if (!signedIn) {
    if (!isPublicApp) return null;
    return <AppShell signedOut>{children}</AppShell>;
  }

  return <AppShell>{children}</AppShell>;
}
