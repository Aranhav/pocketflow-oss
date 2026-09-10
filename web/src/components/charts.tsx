"use client";

import dynamic from "next/dynamic";
import Skeleton from "@mui/material/Skeleton";

/**
 * Charts, loaded after the page rather than with it.
 *
 * The charting library is around 430 KB — comfortably the largest thing the
 * app ships, and larger than everything on the dashboard put together. Parsing
 * it before first paint delays the figures people actually came to read, none
 * of which need a chart to render.
 *
 * A skeleton of the right height holds the space, so nothing jumps when the
 * chart arrives.
 */
function ChartSkeleton({ height }: { height: number }) {
  return <Skeleton variant="rounded" height={height} animation="wave" />;
}

export const LineChart = dynamic(
  () => import("@mui/x-charts/LineChart").then((m) => m.LineChart),
  { ssr: false, loading: () => <ChartSkeleton height={240} /> },
);

export const BarChart = dynamic(
  () => import("@mui/x-charts/BarChart").then((m) => m.BarChart),
  { ssr: false, loading: () => <ChartSkeleton height={240} /> },
);

export const PieChart = dynamic(
  () => import("@mui/x-charts/PieChart").then((m) => m.PieChart),
  { ssr: false, loading: () => <ChartSkeleton height={240} /> },
);
