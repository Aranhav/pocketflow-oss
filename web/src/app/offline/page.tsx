"use client";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import CloudOffIcon from "@mui/icons-material/CloudOff";

export default function OfflinePage() {
  return (
    <Box sx={{ display: "grid", placeItems: "center", minHeight: "100dvh", p: 3 }}>
      <Stack spacing={2} sx={{ alignItems: "center", textAlign: "center" }}>
        <CloudOffIcon sx={{ fontSize: 56, color: "text.disabled" }} />
        <Typography variant="h1">You are offline</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 380 }}>
          PocketFlow needs a connection in cloud mode. Switch to device mode in Settings
          to keep working without one.
        </Typography>
        <Button variant="contained" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </Stack>
    </Box>
  );
}
