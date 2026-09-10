"use client";

import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Avatar from "@mui/material/Avatar";

import { useApp } from "@/lib/app-context";
import { formatMoney, parseMoney } from "@/lib/money";
import { CATEGORY_FALLBACK, readableInk } from "./format";

/** Amount rendered in the user's currency, coloured only when the sign matters. */
export function Money({
  value,
  colored = false,
  signed = false,
  variant = "body1",
  bold = false,
  sx,
}: {
  value: string | number | null | undefined;
  colored?: boolean;
  signed?: boolean;
  variant?: React.ComponentProps<typeof Typography>["variant"];
  bold?: boolean;
  sx?: React.ComponentProps<typeof Typography>["sx"];
}) {
  const { settings } = useApp();
  const units = typeof value === "number" ? value : parseMoney(value);
  const color = !colored
    ? "text.primary"
    : units > 0
      ? "positive.main"
      : units < 0
        ? "negative.main"
        : "text.secondary";

  return (
    <Typography
      variant={variant}
      component="span"
      className="tabular"
      sx={[
        { color, fontWeight: bold ? 700 : 500, whiteSpace: "nowrap" },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {formatMoney(units, {
        currency: settings.defaultCurrency,
        locale: settings.locale,
        signed,
      })}
    </Typography>
  );
}

export function StatTile({
  label,
  value,
  hint,
  tone = "neutral",
  loading = false,
}: {
  label: string;
  value: string | number | null | undefined;
  hint?: string;
  tone?: "neutral" | "positive" | "negative";
  loading?: boolean;
}) {
  return (
    // minWidth:0 lets the card shrink inside a flex row; without it the
    // nowrap amount sets a floor and the row overflows the viewport.
    <Card sx={{ height: "100%", minWidth: 0 }}>
      <CardContent sx={{ py: 2, px: { xs: 1.5, sm: 2.25 }, minWidth: 0, "&:last-child": { pb: 2 } }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
          {label}
        </Typography>
        <Box sx={{ mt: 0.5, minWidth: 0 }}>
          {loading ? (
            <Skeleton width="70%" height={30} />
          ) : (
            <Money
              value={value}
              variant="h2"
              bold
              colored={tone !== "neutral"}
              signed={tone === "positive"}
              // Long amounts stay on one line by getting smaller, not by
              // spilling out of the tile.
              sx={{ fontSize: { xs: "1.05rem", sm: "1.25rem", md: "1.375rem" } }}
            />
          )}
        </Box>
        {hint && (
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

export function CategoryAvatar({
  color,
  label,
  size = 40,
}: {
  color?: string | null;
  label: string;
  size?: number;
}) {
  // A solid disc, not a 16% wash: the category colour is the whole point of
  // having one, and a tinted letter on a tinted ground disappeared in dark
  // mode and barely registered in light.
  const disc = color || CATEGORY_FALLBACK;
  return (
    <Avatar
      sx={{
        width: size,
        height: size,
        bgcolor: disc,
        color: readableInk(disc),
        fontWeight: 700,
        fontSize: size / 2.4,
      }}
    >
      {label.slice(0, 1).toUpperCase()}
    </Avatar>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <Stack spacing={1.5} sx={{ alignItems: "center", py: 7, px: 3, textAlign: "center" }}>
      {icon && <Box sx={{ color: "text.disabled", "& svg": { fontSize: 48 } }}>{icon}</Box>}
      <Typography variant="h3">{title}</Typography>
      {description && (
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
          {description}
        </Typography>
      )}
      {action && <Box sx={{ pt: 1 }}>{action}</Box>}
    </Stack>
  );
}

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <Stack
      direction="row"
      sx={{ alignItems: "center", justifyContent: "space-between", mb: 1.25, gap: 1 }}
    >
      <Typography variant="h3">{title}</Typography>
      {action}
    </Stack>
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <Stack spacing={1.25} sx={{ p: 2 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <Stack key={i} direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <Skeleton variant="circular" width={40} height={40} />
          <Box sx={{ flex: 1 }}>
            <Skeleton width="55%" />
            <Skeleton width="30%" height={14} />
          </Box>
          <Skeleton width={72} />
        </Stack>
      ))}
    </Stack>
  );
}
