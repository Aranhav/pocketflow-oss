"use client";

import { useState } from "react";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import HelpOutlineIcon from "@mui/icons-material/HelpOutlineOutlined";
import Avatar from "@mui/material/Avatar";
import { alpha, useTheme } from "@mui/material/styles";

import type { Transaction } from "@/lib/types";
import { parseMoney } from "@/lib/money";
import { CategoryAvatar, Money } from "./ui";
import { TransactionDialog } from "./TransactionDialog";

function prettyDate(iso: string) {
  const d = new Date(`${iso}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - d.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7 && days > 0) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function TransactionRow({
  transaction,
  showDate = true,
  showOwner = false,
}: {
  transaction: Transaction;
  showDate?: boolean;
  /** Attribution only matters in a combined household view. */
  showOwner?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const isTransfer = transaction.kind === "transfer";

  // Transfers are neither income nor spending, so they stay neutral rather than
  // being coloured red and inflating the "spent" impression.
  const units = parseMoney(transaction.amount);
  const signedUnits = transaction.kind === "income" ? units : -units;

  const title = isTransfer
    ? `${transaction.accountName} → ${transaction.toAccountName ?? "?"}`
    : transaction.payee || transaction.categoryName || "Uncategorised";

  const subtitle = isTransfer
    ? [
        showDate ? prettyDate(transaction.occurredOn) : null,
        showOwner ? transaction.ownerName : null,
        "Transfer",
      ]
        .filter(Boolean)
        .join(" · ")
    : [
        showDate ? prettyDate(transaction.occurredOn) : null,
        showOwner ? transaction.ownerName : null,
        transaction.parentCategoryName
          ? `${transaction.parentCategoryName} › ${transaction.categoryName}`
          : transaction.categoryName,
        transaction.accountName,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <>
      <ListItemButton onClick={() => setOpen(true)} sx={{ px: 2, py: 1.25, gap: 1.5 }}>
        {isTransfer ? (
          <Avatar
            sx={{
              width: 40,
              height: 40,
              bgcolor: "rgba(var(--mui-palette-text-secondaryChannel) / 0.14)",
              color: "text.secondary",
            }}
          >
            <SwapHorizIcon fontSize="small" />
          </Avatar>
        ) : transaction.categoryName ? (
          <CategoryAvatar
            color={transaction.categoryColor}
            label={transaction.categoryName}
          />
        ) : (
          <Avatar
            sx={{
              width: 40,
              height: 40,
              bgcolor: alpha(theme.palette.text.secondary, 0.1),
              color: "text.disabled",
            }}
          >
            <HelpOutlineIcon fontSize="small" />
          </Avatar>
        )}

        <Stack sx={{ flex: 1, minWidth: 0 }}>
          <Typography noWrap sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            {subtitle}
          </Typography>
        </Stack>

        {isTransfer ? (
          <Money value={transaction.amount} />
        ) : (
          <Money value={signedUnits} colored signed bold />
        )}
      </ListItemButton>

      <TransactionDialog open={open} onClose={() => setOpen(false)} existing={transaction} />
    </>
  );
}
