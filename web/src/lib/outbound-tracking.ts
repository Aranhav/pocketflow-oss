import { captureEvent } from '@/lib/posthog';
import { PARTNER_HOSTS, hostMatches, sectionForPath } from '@/lib/visitor-profile';

/**
 * One delegated listener that reports clicks on links leaving the site
 * (email, phone, social, partner, other external). Like the tools hub, this site
 * DOES report links to the sister sites (kaiross.in, tools.kaiross.in, designduck.in)
 * as kind 'kaiross' / 'designduck': that click is the hand-off the cross-site funnel
 * measures. Only the hostname is sent as `target`, never a path or query.
 *
 * Known limitation: if the click is the visitor's first interaction, PostHog is
 * not loaded yet, so the event is queued in memory. A same-tab navigation to
 * another origin unloads the page before the SDK loads and the event is lost.
 * New-tab, mailto and tel links are unaffected. We deliberately do not delay
 * navigation to work around this.
 */
export type OutboundKind = 'email' | 'phone' | 'social' | 'partner' | 'kaiross' | 'designduck' | 'external';

const SOCIAL_HOSTS = ['linkedin.com', 'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'youtube.com', 'github.com'];

export function classifyOutbound(href: string, currentHost: string): { kind: OutboundKind; target: string } | null {
  const lower = href.trim().toLowerCase();
  if (lower.startsWith('mailto:')) return { kind: 'email', target: 'email' };
  if (lower.startsWith('tel:')) return { kind: 'phone', target: 'phone' };
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === currentHost.toLowerCase().replace(/^www\./, '')) return null;
  if (hostMatches(host, 'kaiross.in')) return { kind: 'kaiross', target: host };
  if (hostMatches(host, 'designduck.in')) return { kind: 'designduck', target: host };
  if (SOCIAL_HOSTS.some((h) => hostMatches(host, h))) return { kind: 'social', target: host };
  if (PARTNER_HOSTS.some((h) => hostMatches(host, h))) return { kind: 'partner', target: host };
  return { kind: 'external', target: host };
}

export function outboundLocation(pathname: string, explicit?: string | null): string {
  if (explicit) return explicit;
  const section = sectionForPath(pathname);
  if (section) return section;
  return pathname.split('/').filter(Boolean)[0] ?? 'home';
}

interface ClickTarget {
  closest?: (selector: string) => ClickTarget | null;
  getAttribute?: (name: string) => string | null;
  href?: string | { baseVal?: string };
}

export function initOutboundTracking(): void {
  if (typeof document === 'undefined') return;
  const handler = (event: Event) => {
    try {
      if (event.type === 'auxclick' && (event as MouseEvent).button !== 1) return;
      const target = event.target as ClickTarget | null;
      // The signed-in shell marks <body> `ph-no-capture`: no tracking at all while it is mounted.
      if (document.body?.classList?.contains('ph-no-capture')) return;
      const anchor = target?.closest?.('a[href]');
      if (!anchor) return;
      if (anchor.closest?.('.ph-no-capture')) return;
      // On an SVG <a>, `href` is an SVGAnimatedString, so read the attribute and
      // resolve it against the page URL.
      const raw = anchor.getAttribute?.('href') ?? (typeof anchor.href === 'string' ? anchor.href : anchor.href?.baseVal);
      if (!raw) return;
      const href = /^(mailto|tel):/i.test(raw.trim()) ? raw : new URL(raw, window.location.href).href;
      const result = classifyOutbound(href, window.location.hostname);
      if (!result) return;
      const explicit = anchor.closest?.('[data-track-location]')?.getAttribute?.('data-track-location');
      const location = outboundLocation(window.location.pathname, explicit);
      captureEvent('outbound_clicked', { kind: result.kind, target: result.target, location });
      // Contact and Kaiross links are the hand-off the cross-site funnel measures.
      if (result.kind === 'email' || result.kind === 'phone' || result.kind === 'kaiross') {
        captureEvent('contact_cta_clicked', { location });
      }
    } catch {
      // Never let analytics break navigation.
    }
  };
  document.addEventListener('click', handler, true);
  document.addEventListener('auxclick', handler, true);
}
