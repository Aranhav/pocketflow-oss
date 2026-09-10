"use client";

import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import CloudOffIcon from "@mui/icons-material/CloudOff";
import SyncIcon from "@mui/icons-material/Sync";

import { useOnline, usePendingWrites } from "@/hooks/useSync";
import { useApp } from "@/lib/app-context";

/**
 * A thin line that appears only when there is something to say.
 *
 * Silence about a lost connection is the thing that makes an app feel broken:
 * entries seem to vanish and nobody knows whether they were saved. Saying "3
 * changes waiting" turns that into a state the user can simply wait out.
 */
export function SyncStatus() {
  const online = useOnline();
  const pending = usePendingWrites();
  const { mode } = useApp();

  // Local mode has nowhere to sync to, so a connection is beside the point.
  if (mode === "local") return null;
  if (online && pending === 0) return null;

  const waiting = pending > 0;
  return (
    <Box
      role="status"
      sx={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 0.75,
        px: 2,
        py: 0.5,
        bgcolor: online ? "action.hover" : "warning.main",
        color: online ? "text.secondary" : "warning.contrastText",
      }}
    >
      {online ? <SyncIcon sx={{ fontSize: 16 }} /> : <CloudOffIcon sx={{ fontSize: 16 }} />}
      <Typography variant="caption" sx={{ fontWeight: 600 }}>
        {!online && waiting
          ? `Offline — ${pending} change${pending === 1 ? "" : "s"} will sync when you reconnect`
          : !online
            ? "Offline — your data is here, changes will sync later"
            : `Syncing ${pending} change${pending === 1 ? "" : "s"}…`}
      </Typography>
    </Box>
  );
}
