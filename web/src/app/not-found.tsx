"use client";

import NextLink from "next/link";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

export default function NotFound() {
  return (
    <Box sx={{ display: "grid", placeItems: "center", minHeight: "60dvh", p: 3 }}>
      <Stack spacing={2} sx={{ alignItems: "center", textAlign: "center" }}>
        <Typography variant="h1">Page not found</Typography>
        <Button component={NextLink} href="/" variant="contained">
          Back to home
        </Button>
      </Stack>
    </Box>
  );
}
