import type { NextConfig } from "next";

import { POSTHOG_PROXY_PATH, posthogHosts } from "./src/lib/posthog-hosts";

const posthog = posthogHosts();

const config: NextConfig = {
  reactStrictMode: true,
  // PostHog's API paths end in a slash (/ingest/e/, /ingest/flags/); Next's default
  // trailing-slash redirect would bounce them before the rewrite.
  skipTrailingSlashRedirect: true,
  // Restores Next's trailing-slash redirect for every page except the PostHog proxy.
  // Done here, not in middleware: a middleware version looped in production and a
  // relative Location there throws "Invalid URL".
  async redirects() {
    return [
      {
        source: "/:path((?!ingest(?:/|$)).+?)/",
        destination: "/:path",
        permanent: true,
      },
    ];
  },
  // The API base is read at runtime from the browser, so the same image can be
  // pointed at a different host without a rebuild.
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? "/api",
  },
  // MUI ships one file per icon; this keeps the client bundle from pulling the
  // whole barrel in.
  modularizeImports: {
    "@mui/icons-material": {
      transform: "@mui/icons-material/{{member}}",
    },
  },
  async rewrites() {
    // No key, no proxy: self-hosters without PostHog don't expose /ingest.
    if (!process.env.NEXT_PUBLIC_POSTHOG_KEY) return [];
    return [
      // PostHog reverse proxy. The client sends to /ingest on our own origin (see
      // src/lib/posthog.ts) so ad blockers that block *.posthog.com don't drop
      // events. Static assets first: they live on a separate host. Rewrites are
      // resolved at build time, so NEXT_PUBLIC_POSTHOG_HOST is a build arg.
      {
        source: `${POSTHOG_PROXY_PATH}/static/:path*`,
        destination: `${posthog.assets}/static/:path*`,
      },
      {
        source: `${POSTHOG_PROXY_PATH}/:path*`,
        destination: `${posthog.ingest}/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default config;
