import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";

import { Analytics } from "@/components/Analytics";
import { AuthGate } from "@/components/AuthGate";
import { Providers } from "@/components/Providers";
import { RouteAnalytics } from "@/components/RouteAnalytics";

import { NOSCRIPT_HOME_CSS, SESSION_PROBE } from "@/lib/session-probe";
import { SITE_URL } from "@/lib/site-url";

import "./globals.css";

// Self-hosted by next/font, so there is no render-blocking request to Google
// and no layout shift when the face swaps in.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sans",
});

export const metadata: Metadata = {
  // Resolves the relative share-image URLs (and any other relative metadata URL) to the public origin.
  metadataBase: new URL(SITE_URL),
  title: { default: "PocketFlow", template: "%s · PocketFlow" },
  description: "Track spending, budgets and net worth.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "PocketFlow", statusBarStyle: "default" },
  icons: {
    // The same mark on a browser tab as on a home screen.
    icon: [
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/favicon-180.png", sizes: "180x180", type: "image/png" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
    // iOS ignores the manifest and reads this. It has to be square, opaque and
    // written with no alpha channel at all: iOS composites the edge of its own
    // squircle mask against black when the source has one, which is the dark
    // ring that kept coming back even after the artwork was made opaque.
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  formatDetection: { telephone: false },
  // Everything is noindex unless a public route opts back in (see
  // page.tsx and calculators/layout.tsx), so a new signed-in page is never indexed by
  // accident. `follow` keeps links crawlable. Not paired with a robots.txt
  // Disallow: the crawler has to fetch the page to see this.
  robots: { index: false, follow: true },
};

export const viewport: Viewport = {
  themeColor: [
    // Matches the app bar, so the status bar area does not sit on a seam.
    // Matches the bar, so the status bar area does not sit on a seam.
    { media: "(prefers-color-scheme: light)", color: "#F4F4F5" },
    { media: "(prefers-color-scheme: dark)", color: "#050505" },
  ],
  width: "device-width",
  initialScale: 1,
  // The app is a fixed-layout shell; letting it zoom breaks the bottom bar.
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SESSION_PROBE }} />
        <noscript>
          <style>{NOSCRIPT_HOME_CSS}</style>
        </noscript>
      </head>
      <body>
        <AppRouterCacheProvider options={{ key: "mui" }}>
          <Providers>
            {/* The shell and the auth check live here, in the layout, because a
                layout persists across navigations. They used to sit in
                template.tsx, and a template is re-mounted on every route
                change -- so every tab tap rebuilt the whole shell, which read as
                a flicker (and re-ran the start-screen rule). */}
            <AuthGate>{children}</AuthGate>
          </Providers>
        </AppRouterCacheProvider>
        <Analytics />
        <RouteAnalytics />
      </body>
    </html>
  );
}
