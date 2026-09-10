"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import { dropConflict, useConflicts, type Conflict } from "@/lib/conflicts";
import { runOp, type OpName } from "@/lib/mutations";
import { useApp } from "@/lib/app-context";
import { formatMoney, parseMoney } from "@/lib/money";
import { useToast } from "./Toast";

/** The handful of fields worth comparing, per kind of record. */
const COMPARED: Partial<Record<OpName, { key: string; label: string; money?: boolean }[]>> = {
  "transaction.update": [
    { key: "amount", label: "Amount", money: true },
    { key: "occurredOn", label: "Date" },
    { key: "payee", label: "Payee" },
    { key: "notes", label: "Note" },
  ],
  "account.update": [
    { key: "name", label: "Name" },
    { key: "kind", label: "Type" },
    { key: "creditLimit", label: "Credit limit", money: true },
  ],
  "category.update": [{ key: "name", label: "Name" }],
  "investment.update": [
    { key: "name", label: "Name" },
    { key: "principal", label: "Principal", money: true },
  ],
};

/**
 * Asks which version of a record should win.
 *
 * Reached when a write is refused because the record moved on underneath it --
 * two devices editing the same entry while one of them was offline. Neither
 * silently winning nor silently losing is acceptable for money, so the app
 * stops and shows both.
 */
export function ConflictDialog() {
  const conflicts = useConflicts();
  const conflict = conflicts[0];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { settings } = useApp();
  const toast = useToast();

  if (!conflict) return null;

  const fields = COMPARED[conflict.op] ?? [];
  const mine = ((conflict.variables as { input?: Record<string, unknown> })?.input ??
    conflict.variables) as Record<string, unknown>;

  const show = (value: unknown, money?: boolean) => {
    if (value === null || value === undefined || value === "") return "—";
    if (money) {
      return formatMoney(parseMoney(String(value)), {
        currency: settings.defaultCurrency,
        locale: settings.locale,
      });
    }
    return String(value);
  };

  const finish = (message: string) => {
    dropConflict(conflict.id);
    queryClient.invalidateQueries();
    toast.show(message, "success");
    setBusy(false);
  };

  const keepMine = async () => {
    setBusy(true);
    setError(null);
    try {
      // Re-aimed at the version the server just told us about, which is what
      // makes this an intentional overwrite rather than another blind one.
      const vars = conflict.variables as { id?: string; input?: Record<string, unknown> };
      await runOp(conflict.op, {
        ...vars,
        input: { ...(vars.input ?? {}), version: conflict.current.version },
      });
      finish("Your version was kept");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const keepTheirs = () => {
    dropConflict(conflict.id);
    queryClient.invalidateQueries();
    toast.show("Kept the other version", "info");
  };

  return (
    <Dialog open onClose={busy ? undefined : keepTheirs} fullWidth maxWidth="xs">
      <DialogTitle sx={{ pb: 1 }}>This changed somewhere else</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          You edited this while it was also changed on another device. Nothing
          has been overwritten — choose which version to keep.
        </Typography>

        <Stack
          direction="row"
          divider={<Divider orientation="vertical" flexItem />}
          spacing={2}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
              YOUR EDIT
            </Typography>
            {fields.map((f) => (
              <Box key={f.key} sx={{ mt: 1 }}>
                <Typography variant="caption" color="text.secondary" noWrap>
                  {f.label}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: "break-word" }}>
                  {show(mine[f.key], f.money)}
                </Typography>
              </Box>
            ))}
          </Box>

          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
              SAVED NOW
            </Typography>
            {fields.map((f) => (
              <Box key={f.key} sx={{ mt: 1 }}>
                <Typography variant="caption" color="text.secondary" noWrap>
                  {f.label}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: "break-word" }}>
                  {show(conflict.current[f.key], f.money)}
                </Typography>
              </Box>
            ))}
          </Box>
        </Stack>

        {conflicts.length > 1 && (
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 2 }}>
            {conflicts.length - 1} more to review after this one.
          </Typography>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 2.5, py: 2, gap: 1 }}>
        <Button onClick={keepTheirs} disabled={busy}>Keep theirs</Button>
        <Button variant="contained" onClick={keepMine} disabled={busy}>
          Keep mine
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export type { Conflict };
