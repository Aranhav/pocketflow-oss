import type { Viewport } from "next";

/**
 * The viewport for the public pages, which may be pinch-zoomed.
 *
 * The root layout pins `maximumScale: 1` because the signed-in app is a
 * fixed-layout shell. A public page is ordinary reading content, and blocking
 * zoom there fails WCAG 1.4.4 (Resize Text). Next merges viewport exports key
 * by key down the route tree, so a route cannot simply leave the key out: it
 * has to override it, and `undefined` drops the property from the output.
 */
export const zoomableViewport: Viewport = {
  maximumScale: undefined,
  userScalable: undefined,
};
