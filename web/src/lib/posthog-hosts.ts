/**
 * PostHog hosts, derived from NEXT_PUBLIC_POSTHOG_HOST. The browser never talks
 * to these directly: next.config.ts proxies /ingest to them, so ad blockers that
 * block *.posthog.com don't drop events. Shared by the proxy rewrites and the
 * client init so the two can't disagree about the region.
 *
 *   https://us.i.posthog.com -> assets https://us-assets.i.posthog.com, UI https://us.posthog.com
 *   https://eu.i.posthog.com -> assets https://eu-assets.i.posthog.com, UI https://eu.posthog.com
 *
 * Any other host (self-hosted) serves its own assets and UI.
 */
export const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';

/** Same-origin path the client sends to; next.config.ts rewrites it to PostHog. */
export const POSTHOG_PROXY_PATH = '/ingest';

const CLOUD_HOST = /^(https?:\/\/)([a-z0-9-]+)\.i\.posthog\.com$/i;

export function posthogHosts(host: string | undefined = process.env.NEXT_PUBLIC_POSTHOG_HOST) {
  const ingest = (host?.trim() || DEFAULT_POSTHOG_HOST).replace(/\/+$/, '');
  const cloud = ingest.match(CLOUD_HOST);
  if (!cloud) return { ingest, assets: ingest, ui: ingest };
  const [, scheme, region] = cloud;
  return {
    ingest,
    assets: `${scheme}${region}-assets.i.posthog.com`,
    ui: `${scheme}${region}.posthog.com`,
  };
}
