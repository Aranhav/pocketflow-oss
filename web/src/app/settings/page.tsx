"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import ListItemButton from "@mui/material/ListItemButton";
import MenuItem from "@mui/material/MenuItem";
import Radio from "@mui/material/Radio";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useColorScheme } from "@mui/material/styles";
import ArrowBackIcon from "@mui/icons-material/ArrowBackIosNew";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloudDoneIcon from "@mui/icons-material/CloudDone";
import PhoneIphoneIcon from "@mui/icons-material/PhoneIphone";

import { useApp } from "@/lib/app-context";
import { localFootprint, switchMode, type MigrationProgress } from "@/lib/migrate";
import type { DataMode } from "@/lib/types";
import { AccountPicker } from "@/components/AccountPicker";
import { CurrencyPanel } from "@/components/CurrencyPanel";
import { useSetDefaultAccount } from "@/components/default-account";
import { DASHBOARD_VIEWS, START_SCREENS, setViewPrefs, useViewPrefs } from "@/lib/view-prefs";
import { useHousehold } from "@/hooks/queries";
import { useToast } from "@/components/Toast";
import { HouseholdSection } from "./HouseholdSection";
import { ImportSection } from "./ImportSection";

const VERSION = "1.0.0";

const CURRENCIES = [
  "INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "SGD", "JPY", "CNY", "CHF",
  "HKD", "NZD", "ZAR", "SAR", "MYR", "THB", "IDR", "PHP", "VND", "KRW", "BRL",
  "MXN", "SEK", "NOK", "DKK", "PLN", "TRY", "LKR", "NPR", "BDT", "PKR",
];

/** Enough to cover how the app groups digits and names months. */
const LOCALES = [
  { value: "en-IN", label: "English (India)" },
  { value: "en-US", label: "English (US)" },
  { value: "en-GB", label: "English (UK)" },
  { value: "en-AU", label: "English (Australia)" },
  { value: "en-CA", label: "English (Canada)" },
  { value: "de-DE", label: "Deutsch" },
  { value: "fr-FR", label: "Français" },
  { value: "es-ES", label: "Español" },
  { value: "pt-BR", label: "Português (Brasil)" },
  { value: "ja-JP", label: "日本語" },
];

const THEMES = [
  { value: "system", label: "Match the system" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/* --------------------------------------------------------------- furniture */

/**
 * A titled block of rows, the way a phone's own settings are laid out.
 *
 * Grouping is what makes a long settings screen scannable: the heading says
 * what kind of thing is inside, so nobody reads twenty labels to find one.
 */
function Group({
  title,
  children,
  footer,
}: {
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Box>
      <Typography
        variant="caption"
        sx={{
          display: "block",
          px: { xs: 2, sm: 0 },
          mb: 0.75,
          color: "text.secondary",
          fontWeight: 700,
          letterSpacing: 0.6,
          textTransform: "uppercase",
        }}
      >
        {title}
      </Typography>
      <Card sx={{ overflow: "hidden" }}>{children}</Card>
      {footer && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: "block", px: { xs: 2, sm: 0 }, mt: 0.75 }}
        >
          {footer}
        </Typography>
      )}
    </Box>
  );
}

/** One line of a group: a label, whatever states or changes it, one hairline. */
function Row({
  label,
  value,
  control,
  onClick,
  danger = false,
  last = false,
}: {
  label: string;
  value?: string;
  /** A picker or switch that lives in the row rather than behind it. */
  control?: React.ReactNode;
  onClick?: () => void;
  danger?: boolean;
  last?: boolean;
}) {
  const body = (
    <>
      <Typography
        noWrap
        sx={{
          flex: control ? "0 0 auto" : 1,
          minWidth: 0,
          width: control ? 128 : undefined,
          fontWeight: 500,
          color: danger ? "negative.main" : "text.primary",
        }}
      >
        {label}
      </Typography>
      {control ? (
        <Box sx={{ flex: 1, minWidth: 0 }}>{control}</Box>
      ) : (
        value && (
          <Typography variant="body2" color="text.secondary" noWrap sx={{ maxWidth: "55%" }}>
            {value}
          </Typography>
        )
      )}
      {/* A chevron promises another screen. A row that only holds a picker
          stays where it is, so it does not get one. */}
      {onClick && !control && <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled" }} />}
    </>
  );

  const sx = {
    display: "flex",
    alignItems: "center",
    gap: 1.5,
    px: 2,
    // 44px of target on a phone, whether it is tappable or not.
    minHeight: 48,
    py: 1,
    ...(last ? {} : { borderBottom: "1px solid", borderColor: "divider" }),
  } as const;

  if (onClick) {
    return (
      <ListItemButton onClick={onClick} sx={sx}>
        {body}
      </ListItemButton>
    );
  }
  return <Box sx={sx}>{body}</Box>;
}

/** A dropdown that reads as the row's answer rather than as a form control. */
function BareSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <TextField
      select
      fullWidth
      variant="standard"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      slotProps={{
        input: { disableUnderline: true },
        // 16px, or iOS zooms the page on focus and never zooms back.
        htmlInput: { style: { fontSize: 16 }, "aria-label": label },
      }}
    >
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
      ))}
    </TextField>
  );
}

/** A section opened from the list: a back chevron, a title, then the page. */
function SubView({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack: () => void;
  children: React.ReactNode;
}) {
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", px: { xs: 0.5, sm: 0 } }}>
        <IconButton onClick={onBack} aria-label="Back to settings" edge="start">
          <ArrowBackIcon fontSize="small" />
        </IconButton>
        <Typography variant="h2" sx={{ minWidth: 0 }} noWrap>{title}</Typography>
      </Stack>
      {children}
    </Stack>
  );
}

/* ------------------------------------------------------------------- pages */

function MainSettings({ open }: { open: (section: string) => void }) {
  const { mode, setMode, settings, applySettings, session, repo, signOut } = useApp();
  const { mode: scheme, setMode: setScheme } = useColorScheme();
  const toast = useToast();
  const setDefaultAccount = useSetDefaultAccount();
  const prefs = useViewPrefs();
  const household = useHousehold().data?.household;

  const [name, setName] = useState(session?.user.name ?? "");
  const [editingName, setEditingName] = useState<string | null>(null);

  const [switchTo, setSwitchTo] = useState<DataMode | null>(null);
  const [copyData, setCopyData] = useState(true);
  const [progress, setProgress] = useState<MigrationProgress | null>(null);
  const [footprint, setFootprint] = useState({ accounts: 0, transactions: 0, categories: 0 });

  useEffect(() => setName(session?.user.name ?? ""), [session]);
  useEffect(() => {
    void localFootprint().then(setFootprint);
  }, [mode, switchTo]);

  /** Preferences save themselves. There is nothing here to validate, and a
   *  Save button only invites you to leave without pressing it. */
  const patch = async (input: Parameters<typeof repo.updateSettings>[0], said: string) => {
    try {
      applySettings(await repo.updateSettings(input));
      toast.show(said, "success");
    } catch (e) {
      toast.show((e as Error).message, "error");
    }
  };

  const runSwitch = async () => {
    if (!switchTo) return;
    setProgress({ step: "starting", done: 0, total: 1 });
    try {
      const result = await switchMode(switchTo, copyData, setProgress);
      setMode(switchTo);
      if (result) {
        toast.show(
          `Moved ${result.transactions} transactions and ${result.accounts} accounts`,
          result.skipped.length > 0 ? "warning" : "success",
        );
      } else {
        toast.show(`Now using ${switchTo === "cloud" ? "cloud" : "this device"}`, "success");
      }
      setSwitchTo(null);
    } catch (e) {
      toast.show((e as Error).message, "error");
    } finally {
      setProgress(null);
    }
  };

  return (
    <Stack spacing={2.5}>
      {/* Who you are, said once at the top, the way a phone opens its own
          settings with the account rather than with a preference. */}
      <Card sx={{ overflow: "hidden" }}>
        <ListItemButton
          onClick={() => setEditingName(name)}
          sx={{ px: 2, py: 2, gap: 1.75, alignItems: "center" }}
        >
          <Avatar
            sx={{
              width: 48, height: 48, fontSize: 20, fontWeight: 700,
              bgcolor: "primary.main", color: "primary.contrastText",
            }}
          >
            {(name || "Me").slice(0, 1).toUpperCase()}
          </Avatar>
          <Stack sx={{ flex: 1, minWidth: 0 }}>
            <Typography noWrap sx={{ fontWeight: 700, fontSize: "1.05rem" }}>
              {name || "Local profile"}
            </Typography>
            <Typography variant="body2" color="text.secondary" noWrap>
              {session?.user.email ?? "Data stays on this device"}
            </Typography>
          </Stack>
          <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled" }} />
        </ListItemButton>
      </Card>

      <Group
        title="Preferences"
        footer="New entries open on the default account, and every total is shown in the base currency. Accounts keep their own."
      >
        <Row
          label="Currency"
          control={
            <BareSelect
              label="Base currency"
              value={settings.defaultCurrency}
              onChange={(v) => void patch({ defaultCurrency: v }, "Currency saved")}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
          }
        />
        <Row
          label="Default account"
          control={
            // The picker is a standard TextField; without this it wears an
            // underline the rows around it do not have.
            <Box sx={{ "& .MuiInput-root::before, & .MuiInput-root::after": { display: "none" } }}>
              <AccountPicker
                label="Default account for new entries"
                value={settings.defaultAccountId ?? ""}
                onChange={async (accountId) => {
                  try {
                    await setDefaultAccount(accountId || null);
                    toast.show("Default account saved", "success");
                  } catch (e) {
                    toast.show((e as Error).message, "error");
                  }
                }}
                allowEmpty
                emptyLabel="First account"
                variant="bare"
              />
            </Box>
          }
        />
        <Row
          label="Theme"
          control={
            <BareSelect
              label="Theme"
              value={scheme ?? "system"}
              onChange={(v) => {
                setScheme(v as "light" | "dark" | "system");
                void patch({ theme: v as "light" | "dark" | "system" }, "Theme saved");
              }}
              options={THEMES}
            />
          }
        />
        <Row
          label="Language"
          last
          control={
            <BareSelect
              label="Locale"
              value={settings.locale}
              onChange={(v) => void patch({ locale: v }, "Language saved")}
              options={
                LOCALES.some((l) => l.value === settings.locale)
                  ? LOCALES
                  : [...LOCALES, { value: settings.locale, label: settings.locale }]
              }
            />
          }
        />
      </Group>

      <Group
        title="Default view"
        footer="How the app opens on this device. Each screen still remembers what you change while you use it."
      >
        <Row
          label="Open on"
          control={
            <BareSelect
              label="Screen the app opens on"
              value={prefs.startScreen}
              onChange={(v) => {
                setViewPrefs({ startScreen: v as typeof prefs.startScreen });
                toast.show("Saved", "success");
              }}
              options={START_SCREENS}
            />
          }
        />
        <Row
          label="Dashboard view"
          last={!household?.canViewAll}
          control={
            <BareSelect
              label="How long a window the dashboard opens on"
              value={prefs.viewType}
              onChange={(v) => {
                setViewPrefs({ viewType: v as typeof prefs.viewType });
                try {
                  // The dashboard remembers where it was paged to on its own; a
                  // new default should win over that memory, not lose to it.
                  window.localStorage.removeItem("pocketflow.dashboard.period");
                } catch {
                  /* nothing to clear */
                }
                toast.show("Saved", "success");
              }}
              options={DASHBOARD_VIEWS}
            />
          }
        />
        {household?.canViewAll && (
          <Row
            label="Whose data"
            last
            control={
              <BareSelect
                label="Whose data screens open on"
                value={prefs.scope}
                onChange={(v) => {
                  setViewPrefs({ scope: v === "household" ? "household" : "self" });
                  toast.show("Saved", "success");
                }}
                options={[
                  { value: "self", label: "Just me" },
                  { value: "household", label: household.name },
                ]}
              />
            }
          />
        )}
      </Group>

      <Group
        title="Data"
        footer={
          mode === "local"
            ? `${footprint.transactions} transactions and ${footprint.accounts} accounts are stored on this device.`
            : "Synced to your account and available on every device you sign in on."
        }
      >
        <Row
          label="Cloud"
          onClick={mode === "cloud" ? undefined : () => setSwitchTo("cloud")}
          control={
            <Stack direction="row" sx={{ alignItems: "center", justifyContent: "flex-end" }}>
              <CloudDoneIcon fontSize="small" sx={{ color: "text.disabled" }} />
              <Radio
                checked={mode === "cloud"}
                slotProps={{ input: { readOnly: true, "aria-label": "Keep data in the cloud" } }}
              />
            </Stack>
          }
        />
        <Row
          label="This device"
          last
          onClick={mode === "local" ? undefined : () => setSwitchTo("local")}
          control={
            <Stack direction="row" sx={{ alignItems: "center", justifyContent: "flex-end" }}>
              <PhoneIphoneIcon fontSize="small" sx={{ color: "text.disabled" }} />
              <Radio
                checked={mode === "local"}
                slotProps={{ input: { readOnly: true, "aria-label": "Keep data on this device only" } }}
              />
            </Stack>
          }
        />
      </Group>

      <CurrencyPanel />

      <Group title="More">
        <Row label="Household" value="Share a combined view" onClick={() => open("household")} />
        <Row label="Import & backup" value="Money Manager, CSV" onClick={() => open("import")} last />
      </Group>

      <Group title="About">
        <Row label="Version" value={VERSION} last={!session} />
        {session && (
          <Row label="Sign out" danger last onClick={() => void signOut()} />
        )}
      </Group>

      <Dialog open={editingName !== null} onClose={() => setEditingName(null)} fullWidth maxWidth="xs">
        <DialogTitle>Your name</DialogTitle>
        <DialogContent dividers>
          <TextField
            fullWidth
            label="Name"
            value={editingName ?? ""}
            onChange={(e) => setEditingName(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setEditingName(null)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={async () => {
              const next = (editingName ?? "").trim();
              if (!next) return;
              setName(next);
              setEditingName(null);
              await patch({ name: next }, "Name saved");
            }}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={!!switchTo}
        onClose={progress ? undefined : () => setSwitchTo(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>Switch to {switchTo === "cloud" ? "cloud" : "this device"}?</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {switchTo === "cloud" ? (
              <Typography variant="body2">
                Your {footprint.transactions} local transactions can be copied up to your
                account. Accounts and categories are matched by name, so nothing is duplicated.
              </Typography>
            ) : (
              <Typography variant="body2">
                Your cloud data will be copied onto this device. The local store is replaced,
                not merged, so nothing gets counted twice.
              </Typography>
            )}

            <FormControlLabel
              control={
                <Checkbox checked={copyData} onChange={(e) => setCopyData(e.target.checked)} />
              }
              label="Copy my data across"
            />

            {!copyData && (
              <Alert severity="warning">
                Switching without copying leaves the other store exactly as it is — nothing
                is deleted, but the two will diverge.
              </Alert>
            )}

            {progress && (
              <Box>
                <Typography variant="caption" color="text.secondary">
                  {progress.step}: {progress.done} / {progress.total}
                </Typography>
                <LinearProgress
                  variant={progress.total > 1 ? "determinate" : "indeterminate"}
                  value={progress.total > 1 ? (progress.done / progress.total) * 100 : undefined}
                  sx={{ mt: 0.5 }}
                />
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setSwitchTo(null)} disabled={!!progress}>Cancel</Button>
          <Button variant="contained" onClick={runSwitch} disabled={!!progress}>Switch</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

function Settings() {
  const router = useRouter();
  const params = useSearchParams();
  const section = params.get("section");

  // The section lives in the URL, so the back gesture leaves the sub-view
  // rather than the app, and /settings?section=import can be linked to.
  const open = (next: string) => router.push(`/settings?section=${next}`);
  const back = () => {
    if (typeof window !== "undefined" && window.history.length > 1) router.back();
    else router.replace("/settings");
  };

  if (section === "household") {
    return (
      <SubView title="Household" onBack={back}>
        <HouseholdSection />
      </SubView>
    );
  }

  if (section === "import") {
    return (
      <SubView title="Import & backup" onBack={back}>
        <ImportSection />
      </SubView>
    );
  }

  return <MainSettings open={open} />;
}

export default function SettingsPage() {
  // useSearchParams needs a boundary to suspend against during prerender.
  return (
    <Suspense fallback={null}>
      <Settings />
    </Suspense>
  );
}
