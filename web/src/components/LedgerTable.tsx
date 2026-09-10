"use client";

import { useState } from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";

import { parseMoney } from "@/lib/money";
import type { Transaction } from "@/lib/types";
import { Money } from "./ui";
import { TransactionDialog } from "./TransactionDialog";

/**
 * Desktop view of the ledger.
 *
 * A phone has one column of space, so entries are cards. A desktop has a wide
 * screen and a mouse, and the useful thing there is a real table: aligned
 * columns you can scan down, and a decimal point that lines up. Same data,
 * shaped for the room available.
 */
export function LedgerTable({
  transactions,
  showOwner = false,
}: {
  transactions: Transaction[];
  showOwner?: boolean;
}) {
  const [editing, setEditing] = useState<Transaction | null>(null);

  return (
    <>
      <Table size="small" sx={{ "& td, & th": { whiteSpace: "nowrap" } }}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: 92 }}>Date</TableCell>
            <TableCell sx={{ width: 62 }}>Time</TableCell>
            <TableCell>Description</TableCell>
            <TableCell>Category</TableCell>
            <TableCell>Account</TableCell>
            {showOwner && <TableCell>Who</TableCell>}
            <TableCell align="right" sx={{ width: 140 }}>Amount</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {transactions.map((t) => {
            const isTransfer = t.kind === "transfer";
            const units = parseMoney(t.amount);
            const signed = t.kind === "income" ? units : -units;
            const d = new Date(`${t.occurredOn}T00:00:00`);
            return (
              <TableRow
                key={t.id}
                hover
                // Nothing to edit until a queued entry has a server id.
                onClick={() => !t.pending && setEditing(t)}
                sx={{ cursor: "pointer", opacity: t.pending ? 0.6 : 1 }}
              >
                <TableCell>
                  {d.toLocaleDateString(undefined, {
                    day: "2-digit",
                    month: "short",
                    year: "2-digit",
                  })}
                </TableCell>
                <TableCell>
                  <Typography variant="caption" color="text.secondary">
                    {t.pending ? "syncing" : (t.occurredTime?.slice(0, 5) ?? "—")}
                  </Typography>
                </TableCell>
                <TableCell sx={{ maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis" }}>
                  {t.payee || (isTransfer ? "Transfer" : t.categoryName) || "Uncategorised"}
                  {t.notes && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                      {t.notes}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                    {/* The category colour, small enough not to disturb a
                        scannable column of text. Transfers stay neutral. */}
                    <Box
                      aria-hidden
                      sx={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        flexShrink: 0,
                        bgcolor: isTransfer
                          ? "text.disabled"
                          : (t.categoryColor ?? t.parentCategoryColor ?? "text.disabled"),
                      }}
                    />
                    {isTransfer ? (
                      <Chip size="small" variant="outlined" label="Transfer" sx={{ height: 20 }} />
                    ) : (
                      <Typography variant="body2" color="text.secondary">
                        {t.parentCategoryName
                          ? `${t.parentCategoryName} › ${t.categoryName}`
                          : (t.categoryName ?? "—")}
                      </Typography>
                    )}
                  </Stack>
                </TableCell>
                <TableCell>
                  <Typography variant="body2" color="text.secondary">
                    {isTransfer ? `${t.accountName} → ${t.toAccountName ?? "?"}` : t.accountName}
                  </Typography>
                </TableCell>
                {showOwner && (
                  <TableCell>
                    <Typography variant="body2" color="text.secondary">{t.ownerName}</Typography>
                  </TableCell>
                )}
                <TableCell align="right">
                  {isTransfer ? <Money value={units} /> : <Money value={signed} colored bold />}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <TransactionDialog
        open={!!editing}
        onClose={() => setEditing(null)}
        existing={editing}
      />
    </>
  );
}
