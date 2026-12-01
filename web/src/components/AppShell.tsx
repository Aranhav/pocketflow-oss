"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import NextLink from "next/link";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { StartScreenRedirect } from "@/components/StartScreenRedirect";
import AppBar from "@mui/material/AppBar";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import BottomNavigation from "@mui/material/BottomNavigation";
import BottomNavigationAction from "@mui/material/BottomNavigationAction";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Drawer from "@mui/material/Drawer";
import Fab from "@mui/material/Fab";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";

import AddIcon from "@mui/icons-material/Add";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import CloudDoneIcon from "@mui/icons-material/CloudDone";
import DashboardIcon from "@mui/icons-material/SpaceDashboard";
import DarkModeIcon from "@mui/icons-material/DarkMode";
import LightModeIcon from "@mui/icons-material/LightMode";
import LogoutIcon from "@mui/icons-material/Logout";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import PhoneIphoneIcon from "@mui/icons-material/PhoneIphone";
import PieChartIcon from "@mui/icons-material/PieChart";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import RepeatIcon from "@mui/icons-material/Repeat";
import SettingsIcon from "@mui/icons-material/Settings";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import CalculateIcon from "@mui/icons-material/Calculate";
import CategoryIcon from "@mui/icons-material/Category";
import GroupsIcon from "@mui/icons-material/Groups";
import SavingsIcon from "@mui/icons-material/Savings";
import UploadFileIcon from "@mui/icons-material/UploadFile";

import { useApp } from "@/lib/app-context";
import { useColorScheme } from "@mui/material/styles";
import { TransactionDialog } from "./TransactionDialog";
import { SyncStatus } from "./SyncStatus";
import { ConflictDialog } from "./ConflictDialog";
import { useNavigate } from "@/hooks/useNavigate";
import { usePrimaryAction } from "./fab-store";

// Activity first, because recording and reviewing spending is the daily job;
// the dashboard is where you go to reflect, not to act. Four tabs rather than
// five leaves each one comfortably wide on a small phone.
const PRIMARY = [
  { href: "/", label: "Activity", icon: <ReceiptLongIcon /> },
  { href: "/dashboard", label: "Dashboard", icon: <DashboardIcon /> },
  { href: "/accounts", label: "Accounts", icon: <AccountBalanceWalletIcon /> },
];

// Everything that is not already a bottom tab. Investments moved under
// Accounts and Reports merged into the dashboard, so neither is listed —
// both routes still work, they just no longer need a door of their own.
// Household and Import are now sections of Settings rather than destinations.
const SECONDARY = [
  { href: "/budgets", label: "Budgets", icon: <SavingsIcon /> },
  { href: "/categories", label: "Categories", icon: <CategoryIcon /> },
  { href: "/recurring", label: "Recurring", icon: <RepeatIcon /> },
  { href: "/calculators", label: "Calculators", icon: <CalculateIcon /> },
  { href: "/settings", label: "Settings", icon: <SettingsIcon /> },
];

// The desktop sidebar is the whole map: it has no bottom bar to carry the
// three primary destinations.
const DESKTOP_NAV = [...PRIMARY, ...SECONDARY];

// Titles still have to resolve for the routes that left the menus, or landing
// on one from a link would show "PocketFlow".
const ALL = [
  ...DESKTOP_NAV,
  { href: "/investments", label: "Investments", icon: <TrendingUpIcon /> },
  { href: "/reports", label: "Reports", icon: <PieChartIcon /> },
  { href: "/import", label: "Import", icon: <UploadFileIcon /> },
  { href: "/household", label: "Household", icon: <GroupsIcon /> },
];

// Pages with nothing to add. A + that opens an unrelated form is worse than
// no + at all.
const NO_FAB = ["/settings", "/household", "/import", "/calculators"];

function ModeChip() {
  const { mode } = useApp();
  return (
    <Chip
      size="small"
      variant="outlined"
      icon={mode === "cloud" ? <CloudDoneIcon /> : <PhoneIphoneIcon />}
      label={mode === "cloud" ? "Cloud" : "On this device"}
      sx={{ fontWeight: 600 }}
    />
  );
}

function ThemeToggle() {
  const { mode, setMode } = useColorScheme();
  const next = mode === "dark" ? "light" : "dark";
  return (
    <IconButton onClick={() => setMode(next)} aria-label={`Switch to ${next} mode`}>
      {mode === "dark" ? <LightModeIcon /> : <DarkModeIcon />}
    </IconButton>
  );
}

/**
 * The add-transaction dialog. It reads the query string, which would force the
 * whole shell out of server rendering, so it sits behind its own Suspense
 * boundary and the public pages can still be rendered with the shell.
 */
function AddTransactionHost({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  // The installed app's shortcuts land on ?new=expense / ?new=income; without
  // this they would open the page and do nothing.
  const shortcutKind = searchParams.get("new");
  return (
    <TransactionDialog
      open={open || shortcutKind === "expense" || shortcutKind === "income"}
      initialKind={shortcutKind === "income" ? "income" : "expense"}
      onClose={() => {
        onClose();
        if (shortcutKind) router.replace(pathname);
      }}
    />
  );
}

export function AppShell({
  children,
  signedOut = false,
}: {
  children: React.ReactNode;
  /** A public page — the calculators — being read by someone with no account. */
  signedOut?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const navigate = useNavigate();

  // A tab tap should not wait on the network: warm every primary route once,
  // after the first paint, so the router already holds their payloads.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 300));
    const handle = idle(() => {
      for (const item of PRIMARY) if (item.href.startsWith("/")) router.prefetch(item.href);
    });
    return () => {
      (window.cancelIdleCallback ?? window.clearTimeout)(handle as number);
    };
  }, [router]);

  // Session recording is on for the public pages and must never see the app: balances,
  // payees, notes and names all render in here. The shell root below carries
  // `ph-no-capture`, but dialogs, menus, drawers and toasts are portalled to <body>,
  // outside it, so <body> is blocked for as long as the signed-in shell is mounted.
  useEffect(() => {
    if (signedOut) return;
    document.body.classList.add("ph-no-capture");
    return () => document.body.classList.remove("ph-no-capture");
  }, [signedOut]);

  const { session, mode, signOut } = useApp();
  // The route fade is for navigations. On the first render the page arrives in
  // the server HTML, and fading it in from opacity 0 delays its first paint --
  // and so the largest contentful paint -- by the length of the animation.
  const entryPath = useRef(pathname);
  const navigated = useRef(false);
  if (pathname !== entryPath.current) navigated.current = true;
  const [moreOpen, setMoreOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  // The "More" sheet is hidden by CSS from md up, but a Modal keeps its scroll
  // lock and focus trap while mounted open. Close it if the viewport crosses
  // the md breakpoint (900px, the MUI default) while it is open.
  useEffect(() => {
    const mq = window.matchMedia("(min-width:900px)");
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) setMoreOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null);

  const active = useMemo(() => {
    const match = ALL.filter((n) => n.href !== "/" && pathname.startsWith(n.href))
      .sort((a, b) => b.href.length - a.href.length)[0];
    return match?.href ?? "/";
  }, [pathname]);

  const title = ALL.find((n) => n.href === active)?.label ?? "PocketFlow";
  const bottomValue = PRIMARY.some((p) => p.href === active) ? active : "more";

  const primaryAction = usePrimaryAction();
  const fabLabel = primaryAction?.label ?? "Add transaction";
  // Nothing to add when there is nowhere to add it to.
  const showFab = !signedOut && !NO_FAB.some((href) => pathname.startsWith(href));

  const navList = (items: typeof ALL) => (
    <List sx={{ px: 1 }}>
      {items.map((item) => (
        <ListItemButton
          key={item.href}
          component={NextLink}
          href={item.href}
          selected={active === item.href}
          onClick={() => setMoreOpen(false)}
          sx={{ borderRadius: 2, mb: 0.5 }}
        >
          <ListItemIcon sx={{ minWidth: 42 }}>{item.icon}</ListItemIcon>
          <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: 600 } } }} />
        </ListItemButton>
      ))}
    </List>
  );

  return (
    <Box
      // Blocks the whole signed-in app from session recordings and autocapture.
      className={signedOut ? undefined : "ph-no-capture"}
      sx={{ display: "flex", minHeight: "100dvh", bgcolor: "background.default" }}
    >
      {!signedOut && <StartScreenRedirect />}
      {/* The mobile/desktop split is CSS, not useMediaQuery: that hook is false on
          the server and on the first client render, so a desktop visitor was
          served the phone layout and the sidebar popped in after hydration,
          shoving the page sideways (CLS). Both variants are in the HTML and the
          breakpoint picks one before first paint. */}
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: "none", md: "block" },
          width: 248,
          flexShrink: 0,
          "& .MuiDrawer-paper": {
            width: 248,
            boxSizing: "border-box",
            borderRight: "1px solid var(--mui-palette-divider)",
            bgcolor: "background.paper",
          },
        }}
      >
        <Toolbar sx={{ gap: 1.25 }}>
          <Avatar sx={{ bgcolor: "primary.main", width: 32, height: 32 }}>
            <SavingsIcon fontSize="small" />
          </Avatar>
          <Typography variant="h3">PocketFlow</Typography>
        </Toolbar>
        <Divider />
        {navList(DESKTOP_NAV)}
        <Box sx={{ mt: "auto", p: 2 }}>
          <ModeChip />
        </Box>
      </Drawer>

      <Box sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        <AppBar position="sticky">
          <Toolbar sx={{ gap: 1 }}>
            {/* Signed out the bar carries the product, not the page: whoever
                arrived here from a search has no idea what app they are in. */}
            {signedOut && (
              <Avatar sx={{ display: { md: "none" }, bgcolor: "primary.main", width: 28, height: 28 }}>
                <SavingsIcon sx={{ fontSize: 17 }} />
              </Avatar>
            )}
            <Typography
              variant="h2"
              noWrap
              sx={{ flex: 1, minWidth: 0, fontSize: { xs: "1.15rem", sm: "1.375rem" } }}
            >
              {signedOut ? "PocketFlow" : title}
            </Typography>
            {/* The chip is the first thing to go when space is tight; the
                same state is always visible in Settings. */}
            {!signedOut && (
              <Box sx={{ display: { xs: "none", sm: "block", md: "none" } }}>
                <ModeChip />
              </Box>
            )}
            {!signedOut && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => setAddOpen(true)}
                sx={{ display: { xs: "none", md: "inline-flex" }, mr: 0.5 }}
              >
                Add
              </Button>
            )}
            <ThemeToggle />
            {signedOut ? (
              <Button variant="contained" component={NextLink} href="/sign-in">
                Sign in
              </Button>
            ) : (
              <IconButton onClick={(e) => setMenuAnchor(e.currentTarget)} aria-label="Account">
                <Avatar
                  sx={{
                    width: 32, height: 32, fontSize: 14,
                    bgcolor: "primary.main",
                    // Orange disc, white initial, as the site sets its own logo.
                    color: "primary.contrastText",
                    fontWeight: 700,
                  }}
                >
                  {(session?.user.name ?? "Me").slice(0, 1).toUpperCase()}
                </Avatar>
              </IconButton>
            )}
            <Menu
              anchorEl={menuAnchor}
              open={!!menuAnchor}
              onClose={() => setMenuAnchor(null)}
              slotProps={{ paper: { sx: { minWidth: 220 } } }}
            >
              <Box sx={{ px: 2, py: 1.25 }}>
                <Typography variant="subtitle1" noWrap sx={{ fontWeight: 700 }}>
                  {session?.user.name ?? "Local profile"}
                </Typography>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {session?.user.email ?? "Data stays on this device"}
                </Typography>
              </Box>
              <Divider />
              <MenuItem
                onClick={() => {
                  setMenuAnchor(null);
                  navigate("/settings");
                }}
              >
                <ListItemIcon><SettingsIcon fontSize="small" /></ListItemIcon>
                Settings
              </MenuItem>
              {mode === "cloud" && session && (
                <MenuItem
                  onClick={async () => {
                    setMenuAnchor(null);
                    await signOut();
                    navigate("/sign-in");
                  }}
                >
                  <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon>
                  Sign out
                </MenuItem>
              )}
            </Menu>
          </Toolbar>
        </AppBar>

        <SyncStatus />
        <ConflictDialog />

        <Box
          component="main"
          // Remounting on the pathname is what re-triggers the fade: an
          // animation only runs when the element is new. Search-param changes
          // keep the same key, so filtering a list does not flash.
          key={pathname}
          className={navigated.current ? "pf-route-fade" : undefined}
          sx={{
            flex: 1,
            // Edge to edge on a phone: the cards are flat and full-bleed there,
            // so a gutter here would inset every hairline by 12px and undo it.
            px: { xs: 0, sm: 3 },
            pt: { xs: 2, sm: 3 },
            // A flick past the end of the list must not drag the page off the
            // bottom bar and expose bare canvas underneath it.
            overscrollBehaviorY: "contain",
            // Room for the bottom bar and the FAB above it on phones.
            // Leaves room for the bottom bar on phones and the FAB on desktop.
            pb: { xs: "calc(96px + env(safe-area-inset-bottom))", md: 5 },
            maxWidth: 1180,
            width: "100%",
            mx: "auto",
          }}
        >
          {children}
        </Box>
      </Box>

      {/* One + that means "add the thing this page is about". The glyph
          never changes -- only what it does, and what it says it does. */}
      {showFab && (
        <Fab
          color="primary"
          aria-label={fabLabel}
          onClick={() => (primaryAction ? primaryAction.run() : setAddOpen(true))}
          sx={{
            display: { md: "none" },
            position: "fixed",
            right: 16,
            bottom: "calc(76px + env(safe-area-inset-bottom))",
            zIndex: (t) => t.zIndex.appBar + 1,
          }}
        >
          <AddIcon />
        </Fab>
      )}

      {/* A visitor who is not signed in has nowhere for these tabs to
          go but the sign-in page, so the bar stays hidden until they are. */}
      {!signedOut && (
      <Paper
        elevation={0}
        sx={{
          display: { md: "none" },
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          borderTop: "1px solid var(--mui-palette-divider)",
          pb: "env(safe-area-inset-bottom)",
          zIndex: (t) => t.zIndex.appBar,
        }}
      >
        <BottomNavigation
          value={bottomValue}
          showLabels
          onChange={(_, value) => {
            if (value === "more") setMoreOpen(true);
            else navigate(value);
          }}
        >
          {PRIMARY.map((item) => (
            <BottomNavigationAction
              key={item.href}
              value={item.href}
              label={item.label}
              icon={item.icon}
            />
          ))}
          <BottomNavigationAction value="more" label="More" icon={<MoreHorizIcon />} />
        </BottomNavigation>
      </Paper>
      )}

      <Drawer
        anchor="bottom"
        open={moreOpen}
        sx={{ display: { md: "none" } }}
        onClose={() => setMoreOpen(false)}
        slotProps={{ paper: { sx: { borderRadius: "18px 18px 0 0", pb: "env(safe-area-inset-bottom)" } } }}
      >
        <Box sx={{ width: 40, height: 4, bgcolor: "divider", borderRadius: 2, mx: "auto", mt: 1.5 }} />
        {navList(SECONDARY)}
      </Drawer>

      {/* Mounted even while closed, because it warms the accounts and
          categories it needs — which is exactly why it stays out of the way
          when there is no account to read them from. */}
      {!signedOut && (
        <Suspense fallback={null}>
          <AddTransactionHost open={addOpen} onClose={() => setAddOpen(false)} />
        </Suspense>
      )}
    </Box>
  );
}
