import type { NextConfig } from "next";

const config: NextConfig = {
  reactStrictMode: true,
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
