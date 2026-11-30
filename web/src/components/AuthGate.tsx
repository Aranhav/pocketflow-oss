"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { useApp } from "@/lib/app-context";
import { gateShell, isPublicPath } from "@/lib/public-routes";
import { AppShell } from "./AppShell";
import { SignInView } from "./SignInView";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { ready, signedIn } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const isPublic = isPublicPath(pathname);

  useEffect(() => {
    if (ready && !signedIn && !isPublic) router.replace("/sign-in");
  }, [ready, signedIn, isPublic, router]);

  // Session state lives in localStorage, so the server cannot know whether the
  // user is signed in. Pages that need no session render at once, so their
  // server-rendered HTML is what the visitor sees rather than a blank spinner
  // until hydration: sign-in, sign-up and offline bare, the calculators inside
  // the signed-out shell. The calculators keep that same AppShell element when
  // the session is read (only its props change), so their children are never
  // remounted and typed input survives.
  //
  // Everywhere else the server renders two candidates and CSS picks one before
  // first paint: a tiny inline script in the layout sets `data-pf-out` on <html>
  // when localStorage holds no session (see lib/session-probe.ts), which reveals
  // the sign-in card -- where that visitor is about to be sent anyway -- instead of
  // the splash. A signed-in visitor never sees a login form flash: without the
  // attribute only the splash shows. Either way the first paint is real,
  // server-rendered content, not something that waits on hydration.
  const shell = gateShell(pathname, ready, signedIn);
  if (shell === "bare") return <>{children}</>;
  if (shell === "none") return null;
  if (shell === "splash") {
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

  return <AppShell signedOut={shell === "signedOut"}>{children}</AppShell>;
}
