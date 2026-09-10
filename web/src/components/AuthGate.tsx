"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";

import { useApp } from "@/lib/app-context";
import { AppShell } from "./AppShell";

/** Pages with no shell at all: the ones you see before there is an app. */
const PUBLIC_ROUTES = ["/sign-in", "/sign-up", "/offline"];

/**
 * Public, but still part of the app.
 *
 * The calculators are arithmetic on numbers typed into the page — they read
 * nothing from the API and write nothing back — so demanding an account before
 * showing them turned a page worth finding from a search engine into a login
 * wall. They render inside the ordinary shell, with a sign-in button where the
 * account avatar would be.
 */
const PUBLIC_APP_ROUTES = ["/calculators"];

export function AuthGate({ children }: { children: React.ReactNode }) {
  const { ready, signedIn } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const isPublic = PUBLIC_ROUTES.includes(pathname);
  const isPublicApp = PUBLIC_APP_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );

  useEffect(() => {
    if (ready && !signedIn && !isPublic && !isPublicApp) router.replace("/sign-in");
  }, [ready, signedIn, isPublic, isPublicApp, router]);

  // Session state lives in localStorage, so the very first paint cannot know
  // whether the user is signed in. A brief spinner beats flashing a login form
  // at someone who is already authenticated.
  if (!ready) {
    return (
      <Box sx={{ display: "grid", placeItems: "center", minHeight: "100dvh" }}>
        <CircularProgress />
      </Box>
    );
  }

  if (isPublic) return <>{children}</>;
  if (!signedIn) {
    if (!isPublicApp) return null;
    return <AppShell signedOut>{children}</AppShell>;
  }

  return <AppShell>{children}</AppShell>;
}
