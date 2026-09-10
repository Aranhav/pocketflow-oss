"use client";

import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

/**
 * Label on the left, value on the right, one thin rule between rows.
 *
 * Boxed inputs stacked vertically make a form feel like paperwork. A quiet
 * label beside its value reads as a list of facts, which is what entering a
 * transaction actually is — and it fits far more on one phone screen.
 */
export function FormRow({
  label,
  children,
  align = "center",
  divider = true,
}: {
  label: string;
  children: React.ReactNode;
  align?: "center" | "flex-start";
  /** Off when the row is part of a taller block that draws its own rule — a
   *  calculator field, where the slider underneath belongs to the same row. */
  divider?: boolean;
}) {
  return (
    <Stack
      direction="row"
      spacing={2}
      sx={{
        alignItems: align,
        py: 1.25,
        ...(divider && { borderBottom: "1px solid", borderColor: "divider" }),
      }}
    >
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ width: 86, flexShrink: 0, pt: align === "flex-start" ? 1 : 0 }}
      >
        {label}
      </Typography>
      <Box sx={{ flex: 1, minWidth: 0 }}>{children}</Box>
    </Stack>
  );
}
