"use client";

import { memo, useState } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useTheme } from "@mui/material/styles";

import { parseMoney } from "@/lib/money";
import type { Transaction } from "@/lib/types";
import { readableText } from "./format";
import { Money } from "./ui";
import { TransactionDialog } from "./TransactionDialog";

/**
 * One entry, laid out in three columns: what it was filed under, what it was,
 * and how much.
 *
 * No avatar. A colour disc per row on a list of thousands is noise. The
 * category name carries the same information more precisely, so it is the
 * category *text* that takes the category's colour — which is both the marker
 * and the label, for no extra width. This is the density a ledger wants.
 */
function LedgerRowImpl({
  transaction,
  showOwner = false,
}: {
  transaction: Transaction;
  showOwner?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const isTransfer = transaction.kind === "transfer";
  const units = parseMoney(transaction.amount);
  const signed = transaction.kind === "income" ? units : -units;

  const title =
    transaction.payee ||
    (isTransfer ? "Transfer" : transaction.categoryName) ||
    "Uncategorised";

  const subtitle = isTransfer
    ? `${transaction.accountName} → ${transaction.toAccountName ?? "?"}`
    : transaction.accountName;

  const time = transaction.occurredTime?.slice(0, 5);
  const stamp = transaction.pending ? "waiting to sync" : time;

  // Transfers belong to no category, so they stay grey rather than borrowing a
  // colour that would imply one.
  // A subcategory with no colour of its own wears its parent's.
  const sourceColor = transaction.categoryColor ?? transaction.parentCategoryColor ?? null;
  const tint =
    isTransfer || !sourceColor ? null : readableText(sourceColor, theme.palette.mode);

  return (
    <>
      <ButtonBase
        onClick={() => !transaction.pending && setOpen(true)}
        // A queued entry has no server id yet, so there is nothing to edit
        // until it lands.
        disabled={transaction.pending}
        sx={{
          opacity: transaction.pending ? 0.6 : 1,
          display: "flex",
          width: "100%",
          minHeight: 52,
          textAlign: "left",
          px: 2,
          py: "10px",
          gap: 1.5,
          alignItems: "flex-start",
          borderBottom: "1px solid",
          borderColor: "divider",
          contentVisibility: "auto",
          containIntrinsicSize: "auto 52px",
          // No hover fill: this list is read with a thumb, and a hover state
          // only ever fires as a sticky highlight after a tap.
          "@media (hover: hover)": { "&:hover": { bgcolor: "action.hover" } },
        }}
      >
        {/* Category column: narrow, and the one place colour appears. */}
        <Box sx={{ width: { xs: 88, sm: 128 }, flexShrink: 0, minWidth: 0 }}>
          <Typography
            noWrap
            sx={{
              display: "block",
              fontSize: "0.8125rem",
              fontWeight: 500,
              lineHeight: 1.4,
              color: tint ?? "text.secondary",
            }}
          >
            {isTransfer ? "Transfer" : (transaction.parentCategoryName ?? transaction.categoryName ?? "—")}
          </Typography>
          {!isTransfer && transaction.parentCategoryName && (
            <Typography
              noWrap
              color="text.secondary"
              sx={{ display: "block", fontSize: "0.75rem", lineHeight: 1.35 }}
            >
              {transaction.categoryName}
            </Typography>
          )}
        </Box>

        <Stack sx={{ flex: 1, minWidth: 0 }}>
          <Typography noWrap sx={{ fontSize: "0.9375rem", fontWeight: 500, lineHeight: 1.35 }}>
            {title}
          </Typography>
          <Typography
            noWrap
            color="text.secondary"
            sx={{ fontSize: "0.75rem", lineHeight: 1.35 }}
          >
            {[subtitle, showOwner ? transaction.ownerName : null, stamp]
              .filter(Boolean)
              .join(" · ")}
          </Typography>
        </Stack>

        <Box sx={{ flexShrink: 0, textAlign: "right" }}>
          {isTransfer ? (
            <Money value={units} bold sx={{ fontSize: "0.9375rem" }} />
          ) : (
            <Money value={signed} colored bold sx={{ fontSize: "0.9375rem" }} />
          )}
        </Box>
      </ButtonBase>

      {open && (
        <TransactionDialog open onClose={() => setOpen(false)} existing={transaction} />
      )}
    </>
  );
}

/**
 * Memoised because a ledger is long and the page above it re-renders often --
 * a month change, a search keystroke, a queued write landing. Without this,
 * every one of those walks all two hundred rows.
 */
export const LedgerRow = memo(LedgerRowImpl);
