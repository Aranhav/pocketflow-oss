import { ImageResponse } from "next/og";

import { HOME_TAGLINE } from "@/lib/home-content";
import { SITE_URL } from "@/lib/site-url";

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

// Brand colours from theme/index.ts, repeated because next/og renders outside the theme.
const ORANGE = "#E8652F";
const INK = "#050505";
const ACID = "#FAFF00";

/** The link-preview card. Static: no data, so every route that uses it is built once. */
export function renderShareImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: ORANGE,
          color: INK,
        }}
      >
        <div style={{ display: "flex", width: 120, height: 16, background: ACID }} />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 148, fontWeight: 800, letterSpacing: -4, lineHeight: 1 }}>PocketFlow</div>
          <div style={{ fontSize: 48, marginTop: 28, fontWeight: 600 }}>{HOME_TAGLINE}</div>
        </div>
        <div style={{ display: "flex", fontSize: 32, fontWeight: 600 }}>{new URL(SITE_URL).host}</div>
      </div>
    ),
    SHARE_IMAGE_SIZE,
  );
}
