/** Public origin, set at build time; a placeholder keeps local builds valid. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://pocketflow.example.com").replace(/\/$/, "");
