"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { useApp } from "@/lib/app-context";
import { gateShell, HOME_ROUTE, homeAction, isPublicPath } from "@/lib/public-routes";
import { readViewPrefs } from "@/lib/view-prefs";
import { AppShell } from "./AppShell";
import { SignInView } from "./SignInView";

function BootSplash({ className, style }: { className: string; style?: React.CSSProperties }) {
  return (
    <Stack
      className={className}
      style={style}
      role="status"
      spacing={1.5}
      sx={{ alignItems: "center", justifyContent: "center", minHeight: "100dvh" }}
    >
      <Typography variant="h1" component="p">PocketFlow</Typography>
      <CircularProgress size={24} aria-label="Loading" />
      <Typography variant="caption" color="text.secondary">
        Opening your ledger…
      </Typography>
    </Stack>
  );
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { ready, signedIn } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const isPublic = isPublicPath(pathname);

  useEffect(() => {
    if (ready && !signedIn && !isPublic) router.replace("/sign-in");
  }, [ready, signedIn, isPublic, router]);

  // "/" is the public homepage for everyone signed out, and the way in for
  // everyone signed in: they go straight to the screen chosen in Settings.
  useEffect(() => {
    if (pathname === HOME_ROUTE && homeAction(ready, signedIn) === "redirect") router.replace(readViewPrefs().startScreen);
  }, [pathname, ready, signedIn, router]);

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
  //
  // The homepage ("/") works the same way, with the candidates the other way
  // round: it is the server-rendered content, hidden by CSS unless `data-pf-out`
  // is set, and the splash is what a signed-in visitor sees while they are
  // redirected. The homepage markup is rendered in both cases (so crawlers get
  // it) but never painted for a signed-in visitor.
  const shell = gateShell(pathname, ready, signedIn);
  if (shell === "home") {
    // Once the session is read, the session decides whatever the attribute says
    // (it can be stale: the visitor may have signed in or out since the
    // document loaded). Before that, CSS decides.
    // A stale `data-pf-out` would otherwise hide the splash too, leaving a
    // blank screen until the redirect, so once ready the splash is forced on.
    const action = homeAction(ready, signedIn);
    const showHome = action === "show";
    const homeStyle = action === "css" ? undefined : { display: showHome ? "block" : "none" };
    return (
      <>
        {!showHome && (
          <BootSplash
            className="pf-boot-splash pf-boot-splash-home"
            style={action === "css" ? undefined : { display: "flex" }}
          />
        )}
        <div className="pf-boot-home" style={homeStyle}>
          {children}
        </div>
      </>
    );
  }
  if (shell === "bare") return <>{children}</>;
  if (shell === "none") return null;
  if (shell === "splash") {
    return (
      <>
        <BootSplash className="pf-boot-splash" />
        <div className="pf-boot-signin">
          <SignInView />
        </div>
      </>
    );
  }

  return <AppShell signedOut={shell === "signedOut"}>{children}</AppShell>;
}
