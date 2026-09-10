"use client";

import Box from "@mui/material/Box";
import { useId } from "react";

/**
 * A tiny inline-SVG sparkline.
 *
 * MUI's `SparkLineChart` crashed the renderer outright on this page, and a
 * sparkline is a polyline — not worth a charting library, a dependency risk,
 * or the bundle. This draws one directly and cannot fail in the same way.
 */
export function Sparkline({
  data,
  color,
  height = 64,
  strokeWidth = 2,
}: {
  data: number[];
  color: string;
  height?: number;
  strokeWidth?: number;
}) {
  const gradientId = useId();
  if (data.length < 2) return null;

  const width = 240;
  const min = Math.min(...data);
  const max = Math.max(...data);
  // A flat line still needs a range, or every point lands on the same pixel.
  const span = max - min || Math.abs(max) || 1;
  const pad = strokeWidth;

  const x = (i: number) => (i / (data.length - 1)) * width;
  const y = (v: number) =>
    height - pad - ((v - min) / span) * (height - pad * 2);

  const line = data.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${width},${height} L0,${height} Z`;

  return (
    <Box sx={{ width: "100%", lineHeight: 0 }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height={height}
        preserveAspectRatio="none"
        role="img"
        aria-label="Trend over the last 90 days"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gradientId})`} />
        <path
          d={line}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </Box>
  );
}
