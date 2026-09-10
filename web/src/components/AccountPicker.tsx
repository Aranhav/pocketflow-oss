"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import ListItemButton from "@mui/material/ListItemButton";
import ListSubheader from "@mui/material/ListSubheader";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CheckIcon from "@mui/icons-material/Check";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import SearchIcon from "@mui/icons-material/Search";

import { useAccountGroups, useAccounts } from "@/hooks/queries";
import type { Account } from "@/lib/types";
import { ACCOUNT_KINDS } from "./AccountDialog";
import { CategoryAvatar, Money } from "./ui";

/**
 * Account chooser built on the same pattern as the category picker.
 *
 * With forty-odd accounts a plain dropdown is a single unbroken scroll with no
 * balances and no structure. This groups by the user's own account groups —
 * falling back to the account type — puts the balance on every line, and adds
 * a search box for when the name is already known.
 *
 * Sections here are headers rather than a drill-down step: an account is one
 * level deep, so making people tap twice would be friction with nothing gained.
 */
export function AccountPicker({
  value,
  onChange,
  label = "Account",
  exclude,
  filter,
  allowEmpty,
  emptyLabel = "Not linked",
  helperText,
  error,
  variant = "outlined",
}: {
  value: string;
  onChange: (accountId: string) => void;
  label?: string;
  /** The other side of a transfer, which must not also be this side. */
  exclude?: string;
  /** Narrows what may be picked, e.g. only the accounts a card can be paid from. */
  filter?: (account: Account) => boolean;
  /** Offers "no account" as a choice, for optional links. */
  allowEmpty?: boolean;
  emptyLabel?: string;
  helperText?: string;
  error?: boolean;
  /** "bare" drops the box so it can sit on a form row line. */
  variant?: "outlined" | "bare";
}) {
  // Archived accounts stay resolvable so an older transaction still shows
  // where it happened; they are just never offered for a new selection.
  const { data: accounts = [] } = useAccounts(true);
  const { data: groups = [] } = useAccountGroups();

  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const selected = value ? (byId.get(value) ?? null) : null;

  const selectable = useMemo(
    () =>
      accounts.filter(
        (a) => !a.archivedAt && a.id !== exclude && (filter ? filter(a) : true),
      ),
    [accounts, exclude, filter],
  );

  const sections = useMemo(() => {
    const groupOf = new Map<string, string>();
    for (const g of groups) for (const id of g.accountIds) groupOf.set(id, g.name);

    const buckets = new Map<string, Account[]>();
    for (const a of selectable) {
      const key =
        groupOf.get(a.id) ??
        ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label ??
        "Other";
      const list = buckets.get(key) ?? [];
      list.push(a);
      buckets.set(key, list);
    }
    return [...buckets.entries()]
      .map(([name, rows]) => ({
        name,
        rows: rows.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [selectable, groups]);

  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return [];
    return selectable.filter((a) => a.name.toLowerCase().includes(needle)).slice(0, 40);
  }, [selectable, search]);

  const close = () => {
    setOpen(false);
    setSearch("");
  };

  const choose = (id: string) => {
    onChange(id);
    close();
  };

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const row = (a: Account) => (
    <ListItemButton
      key={a.id}
      selected={a.id === value}
      onClick={() => choose(a.id)}
      sx={{ px: 2, py: 1.25, gap: 1.5 }}
    >
      <CategoryAvatar label={a.name} size={32} />
      <Stack sx={{ flex: 1, minWidth: 0 }}>
        <Typography noWrap sx={{ fontWeight: a.id === value ? 600 : 400 }}>
          {a.name}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap>
          {ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label ?? a.kind}
        </Typography>
      </Stack>
      <Money value={a.currentBalance} variant="body2" bold sx={{ flexShrink: 0 }} />
      {a.id === value && <CheckIcon color="primary" fontSize="small" />}
    </ListItemButton>
  );

  return (
    <Box>
      <TextField
        label={variant === "bare" ? undefined : label}
        variant={variant === "bare" ? "standard" : "outlined"}
        value={selected ? selected.name : allowEmpty ? emptyLabel : ""}
        placeholder="Choose an account"
        error={error}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        slotProps={{
          input: {
            readOnly: true,
            endAdornment: (
              <InputAdornment position="end">
                <ChevronRightIcon />
              </InputAdornment>
            ),
            sx: { cursor: "pointer" },
          },
          htmlInput: { sx: { cursor: "pointer" } },
        }}
      />
      {(helperText || selected?.archivedAt) && (
        <FormHelperText error={error}>
          {selected?.archivedAt
            ? "This account is closed. Pick another to change it."
            : helperText}
        </FormHelperText>
      )}

      <Dialog open={open} onClose={close} fullWidth maxWidth="xs">
        <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1, py: 1.5 }}>
          <Typography variant="h3">{label}</Typography>
          <IconButton onClick={close} sx={{ ml: "auto" }} aria-label="Close">
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <Box sx={{ px: 2, pb: 1.5 }}>
          <TextField
            size="small"
            autoComplete="off"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search"
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>
                ),
              },
            }}
          />
        </Box>
        <Divider />

        <DialogContent sx={{ p: 0, maxHeight: { xs: "60vh", sm: 460 } }}>
          {allowEmpty && !search && (
            <>
              <ListItemButton selected={!value} onClick={() => choose("")} sx={{ px: 2, py: 1.25 }}>
                <Typography sx={{ flex: 1 }} color="text.secondary">{emptyLabel}</Typography>
                {!value && <CheckIcon color="primary" fontSize="small" />}
              </ListItemButton>
              <Divider />
            </>
          )}
          {search ? (
            matches.length === 0 ? (
              <Typography sx={{ p: 3, textAlign: "center" }} color="text.secondary">
                Nothing matched “{search}”.
              </Typography>
            ) : (
              matches.map(row)
            )
          ) : sections.length === 0 ? (
            <Typography sx={{ p: 3, textAlign: "center" }} color="text.secondary">
              No accounts yet. Add one on the Accounts page.
            </Typography>
          ) : (
            sections.map((section) => (
              <Box key={section.name}>
                <ListSubheader
                  sx={{
                    px: 2,
                    py: 0.5,
                    lineHeight: 2,
                    fontWeight: 700,
                    fontSize: 12,
                    letterSpacing: 0.4,
                    textTransform: "uppercase",
                    color: "text.secondary",
                    bgcolor: "action.hover",
                  }}
                >
                  {section.name}
                </ListSubheader>
                {section.rows.map(row)}
              </Box>
            ))
          )}
        </DialogContent>
      </Dialog>
    </Box>
  );
}
