"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";

import {
  useAccountGroups, useAccounts, useArchiveAccount, useDestroyAccount, useRestoreAccount,
} from "@/hooks/queries";
import { parseMoney } from "@/lib/money";
import type { Account } from "@/lib/types";
import { AccountDialog, ACCOUNT_KINDS } from "@/components/AccountDialog";
import { SummaryStrip } from "@/components/SummaryStrip";
import { EmptyState, ListSkeleton, Money } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useApp } from "@/lib/app-context";
import { useNavigate } from "@/hooks/useNavigate";
import { registerPrimaryAction } from "@/components/fab-store";
import { useSetDefaultAccount } from "@/components/default-account";

const LIABILITIES = new Set(["credit_card", "loan"]);

export function AccountsPanel() {
  const [showArchived, setShowArchived] = useState(false);
  const { data: accounts = [], isLoading } = useAccounts(showArchived);
  const { data: groups = [] } = useAccountGroups();
  const archive = useArchiveAccount();
  const restore = useRestoreAccount();
  const destroy = useDestroyAccount();
  const toast = useToast();
  const { settings } = useApp();
  const navigate = useNavigate();
  const setDefaultAccount = useSetDefaultAccount();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [menu, setMenu] = useState<{ el: HTMLElement; account: Account } | null>(null);

  // The shell's + belongs to this page while it is on screen.
  useEffect(
    () =>
      registerPrimaryAction({
        label: "Add account",
        run: () => {
          setEditing(null);
          setDialogOpen(true);
        },
      }),
    [],
  );

  const totals = useMemo(() => {
    let assets = 0;
    let liabilities = 0;
    for (const a of accounts) {
      if (a.archivedAt) continue;
      // A base-converted figure when there is one, so mixed currencies add up.
      const balance = parseMoney(a.baseBalance ?? a.currentBalance);
      if (LIABILITIES.has(a.kind)) liabilities -= balance;
      else assets += balance;
    }
    return { assets, liabilities, net: assets - liabilities };
  }, [accounts]);

  /**
   * Sectioned by the user's own account groups where they exist, and by
   * account type otherwise. A flat list of forty accounts is unusable; the
   * grouping is the thing that makes it scannable.
   */
  const sections = useMemo(() => {
    const groupOf = new Map<string, string>();
    for (const g of groups) for (const id of g.accountIds) groupOf.set(id, g.name);

    const buckets = new Map<string, Account[]>();
    for (const a of accounts) {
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
        rows: rows.sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || a.sortOrder - b.sortOrder),
        total: rows.reduce(
          (sum, a) => (a.archivedAt ? sum : sum + parseMoney(a.baseBalance ?? a.currentBalance)),
          0,
        ),
        // A card section shows the statement pair instead of one balance.
        hasCards: rows.some((a) => a.kind === "credit_card" && !a.archivedAt),
        payable: rows.reduce(
          (sum, a) => (a.archivedAt ? sum : sum + parseMoney(a.billed)),
          0,
        ),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [accounts, groups]);

  const act = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      toast.show(message, "success");
    } catch (e) {
      toast.show((e as Error).message, "error");
    }
  };

  return (
    <Stack spacing={1.5}>
      <SummaryStrip
        loading={isLoading}
        items={[
          { label: "Assets", value: totals.assets, tone: "positive" },
          { label: "Owed", value: totals.liabilities, tone: "negative" },
          { label: "Net worth", value: totals.net, tone: "auto" },
        ]}
      />

      <Stack
        direction="row"
        useFlexGap
        spacing={1}
        sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}
      >
        <FormControlLabel
          control={<Switch checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />}
          label="Show closed"
        />
        {/* On a phone the floating + already says "add account"; a second
            button beside the switch would only repeat it. */}
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
          sx={{ display: { xs: "none", sm: "inline-flex" } }}
        >
          Add account
        </Button>
      </Stack>

      <Card sx={{ overflow: "hidden" }}>
        {isLoading ? (
          <ListSkeleton />
        ) : accounts.length === 0 ? (
          <EmptyState
            icon={<AccountBalanceWalletIcon />}
            title="No accounts yet"
            description="Add a wallet, bank account or card to start tracking."
            action={<Button variant="contained" onClick={() => setDialogOpen(true)}>Add account</Button>}
          />
        ) : (
          sections.map((section) => (
            <Box key={section.name}>
              <Stack
                direction="row"
                sx={{
                  px: 2,
                  py: 0.75,
                  gap: 1,
                  alignItems: "center",
                  bgcolor: "action.hover",
                  borderBottom: "1px solid",
                  borderColor: "divider",
                }}
              >
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                  {section.name}
                </Typography>
                <Box sx={{ flex: 1 }} />
                {section.hasCards ? (
                  <>
                    {/* Twin columns are a desktop luxury; a phone has no room
                        for them beside a name, so the pair stacks instead. */}
                    <Box sx={{ display: { xs: "none", sm: "block" }, width: 110, textAlign: "right" }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                        Payable
                      </Typography>
                      <Money value={section.payable} variant="caption" bold />
                    </Box>
                    <Box sx={{ minWidth: 90, textAlign: "right" }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                        Outstanding
                      </Typography>
                      <Money
                        value={-section.total}
                        variant="caption"
                        bold
                        sx={{ color: section.total < 0 ? "negative.main" : undefined }}
                      />
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: { xs: "block", sm: "none" }, lineHeight: 1.2 }}
                      >
                        payable <Money value={section.payable} variant="caption" />
                      </Typography>
                    </Box>
                  </>
                ) : (
                  <Money value={section.total} variant="caption" bold colored />
                )}
              </Stack>

              {section.rows.map((account) => (
                <Stack
                  key={account.id}
                  direction="row"
                  sx={{
                    alignItems: "center",
                    borderBottom: "1px solid",
                    borderColor: "divider",
                    opacity: account.archivedAt ? 0.55 : 1,
                  }}
                >
                  <ButtonBase
                    onClick={() => navigate(`/accounts/${account.id}`)}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      display: "flex",
                      textAlign: "left",
                      pl: 2,
                      pr: 1,
                      py: 1.5,
                      gap: 1.5,
                      "&:hover": { bgcolor: "action.hover" },
                    }}
                  >
                    <Stack sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                        <Typography
                          sx={{
                            minWidth: 0,
                            // Two lines beats an ellipsis: "HDFC Regalia" and
                            // "HDFC Millennia" are otherwise both "HD…".
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            lineHeight: 1.3,
                          }}
                        >
                          {account.name}
                        </Typography>
                        {/* Says where a new entry will land before you open
                            the form and wonder why it picked this one. */}
                        {settings.defaultAccountId === account.id && (
                          <Chip
                            size="small"
                            label="Default"
                            color="primary"
                            variant="outlined"
                            sx={{ height: 18, flexShrink: 0 }}
                          />
                        )}
                        {account.archivedAt && <Chip size="small" label="Closed" sx={{ height: 18 }} />}
                      </Stack>
                      {(account.currency !== settings.defaultCurrency || account.dueDate) && (
                        <Typography variant="caption" color="text.secondary" noWrap>
                          {[
                            account.currency !== settings.defaultCurrency ? account.currency : null,
                            account.dueDate && parseMoney(account.billed) > 0
                              ? `pay by ${new Date(`${account.dueDate}T00:00:00`).toLocaleDateString(
                                  undefined,
                                  { day: "numeric", month: "short" },
                                )}`
                              : account.statementDate
                                ? "nothing due"
                                : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </Typography>
                      )}
                    </Stack>
                    {account.kind === "credit_card" && account.statementDate ? (
                      <>
                        <Box
                          sx={{
                            display: { xs: "none", sm: "block" },
                            width: 110,
                            textAlign: "right",
                            flexShrink: 0,
                          }}
                        >
                          <Money value={account.billed} bold />
                        </Box>
                        <Box sx={{ textAlign: "right", flexShrink: 0 }}>
                          <Money
                            value={-parseMoney(account.currentBalance)}
                            bold
                            sx={{
                              color:
                                parseMoney(account.currentBalance) < 0 ? "negative.main" : undefined,
                            }}
                          />
                          {/* On a phone the payable figure rides under the
                              outstanding one rather than stealing a column. */}
                          {parseMoney(account.billed) > 0 && (
                            <Typography
                              variant="caption"
                              color="text.secondary"
                              sx={{ display: { xs: "block", sm: "none" }, lineHeight: 1.2 }}
                            >
                              payable{" "}
                              <Money value={account.billed} variant="caption" />
                            </Typography>
                          )}
                        </Box>
                      </>
                    ) : (
                      <Money
                        value={account.currentBalance}
                        bold
                        colored={LIABILITIES.has(account.kind) || parseMoney(account.currentBalance) < 0}
                        sx={{ flexShrink: 0 }}
                      />
                    )}
                  </ButtonBase>
                  <IconButton
                    aria-label={`Options for ${account.name}`}
                    onClick={(e) => setMenu({ el: e.currentTarget, account })}
                    sx={{ mr: 0.5 }}
                  >
                    <MoreVertIcon />
                  </IconButton>
                </Stack>
              ))}
            </Box>
          ))
        )}
      </Card>

      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        {!menu
          ? null
          : menu.account.archivedAt
            ? [
                <MenuItem
                  key="restore"
                  onClick={() => {
                    const a = menu!.account;
                    setMenu(null);
                    void act(() => restore.mutateAsync(a.id), "Account reopened");
                  }}
                >
                  Reopen
                </MenuItem>,
                <MenuItem
                  key="delete"
                  onClick={() => {
                    const a = menu!.account;
                    setMenu(null);
                    void act(() => destroy.mutateAsync(a.id), "Account deleted");
                  }}
                >
                  Delete permanently
                </MenuItem>,
              ]
            : [
                <MenuItem
                  key="edit"
                  onClick={() => {
                    setEditing(menu!.account);
                    setMenu(null);
                    setDialogOpen(true);
                  }}
                >
                  Edit
                </MenuItem>,
                <MenuItem
                  key="default"
                  disabled={settings.defaultAccountId === menu.account.id}
                  onClick={() => {
                    const a = menu!.account;
                    setMenu(null);
                    void act(() => setDefaultAccount(a.id), `New entries start on ${a.name}`);
                  }}
                >
                  Make default
                </MenuItem>,
                <MenuItem
                  key="archive"
                  onClick={() => {
                    const a = menu!.account;
                    setMenu(null);
                    void act(() => archive.mutateAsync(a.id), "Account closed");
                  }}
                >
                  Close account
                </MenuItem>,
              ]}
      </Menu>

      <AccountDialog open={dialogOpen} onClose={() => setDialogOpen(false)} existing={editing} />
    </Stack>
  );
}
