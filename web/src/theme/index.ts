"use client";

import { createTheme } from "@mui/material/styles";

// Kaiross's palette, sampled from the site itself rather than guessed at: the
// hero ground is a burnt orange, with acid yellow and cyan as accents on top
// of it and off-white for the type.
const BRAND_ORANGE = "#E8652F";
const ACID_YELLOW = "#FAFF00";
const CYAN = "#00F0FF";
const INK_BLACK = "#050505";
const COMIC_WHITE = "#F0F0F0";

// Colour still has to mean something in a ledger, so earning and spending keep
// their own greens and reds regardless of the brand. The red is pushed away
// from the orange so a loss never reads as chrome.
// Deep enough to clear 4.5:1 on the warm ground as well as on white.
const POSITIVE = "#127038";
const NEGATIVE = "#C81E1E";

/**
 * The orange belongs on things you press, and nowhere else.
 *
 * MUI tints a great deal with the primary colour by default -- links, selected
 * tabs, the checked half of a switch, the active item in the bottom bar. Those
 * are text and outlines rather than buttons, so they take the foreground
 * colour instead, leaving the orange to filled controls alone.
 */
const INTERACTIVE_LIGHT = INK_BLACK;
const INTERACTIVE_DARK = COMIC_WHITE;

declare module "@mui/material/styles" {
  interface Palette {
    positive: Palette["primary"];
    negative: Palette["primary"];
    /** The bar's own surface: the page colour, solid rather than blurred. */
    appBar: string;
    appBarText: string;
    /** A readable burnt orange: the brand used as text rather than fill. */
    interactive: string;
  }
  interface PaletteOptions {
    positive?: PaletteOptions["primary"];
    negative?: PaletteOptions["primary"];
    appBar?: string;
    appBarText?: string;
    interactive?: string;
  }
}

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: "class" },
  colorSchemes: {
    light: {
      palette: {
        // White on orange, the way the site sets its own logo and body copy.
        primary: { main: BRAND_ORANGE, contrastText: "#FFFFFF" },
        // The yellow tag from the hero, kept for accents rather than surfaces.
        secondary: { main: ACID_YELLOW, contrastText: INK_BLACK },
        info: { main: CYAN, contrastText: INK_BLACK },
        positive: { main: POSITIVE, contrastText: "#fff" },
        negative: { main: NEGATIVE, contrastText: "#fff" },
        background: { default: "#F4F4F5", paper: "#FFFFFF" },
        divider: "#E4E4E7",
        text: { primary: INK_BLACK, secondary: "#5F6368" },
        appBar: "#F4F4F5",
        appBarText: INK_BLACK,
        interactive: INTERACTIVE_LIGHT,
      },
    },
    dark: {
      palette: {
        primary: { main: BRAND_ORANGE, contrastText: "#FFFFFF" },
        secondary: { main: ACID_YELLOW, contrastText: INK_BLACK },
        info: { main: CYAN, contrastText: INK_BLACK },
        positive: { main: "#4ADE80", contrastText: "#04210F" },
        negative: { main: "#F87171", contrastText: "#2A0707" },
        // The site's own ground.
        background: { default: INK_BLACK, paper: "#141414" },
        divider: "#2A2A2A",
        text: { primary: COMIC_WHITE, secondary: "#9A9A9A" },
        appBar: INK_BLACK,
        appBarText: COMIC_WHITE,
        interactive: INTERACTIVE_DARK,
      },
    },
  },
  shape: { borderRadius: 14 },
  typography: {
    fontFamily:
      'var(--font-sans, "Inter"), system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    h1: { fontSize: "1.75rem", fontWeight: 700, letterSpacing: "-0.02em" },
    h2: { fontSize: "1.375rem", fontWeight: 700, letterSpacing: "-0.01em" },
    h3: { fontSize: "1.125rem", fontWeight: 650 },
    button: { textTransform: "none", fontWeight: 600 },
    // Amounts line up in columns only if the digits are the same width.
    subtitle2: { fontVariantNumeric: "tabular-nums" },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: (theme) => ({
        // Respect the notch and the home indicator on phones.
        "html, body": { overscrollBehaviorY: "none" },
        body: {
          paddingTop: "env(safe-area-inset-top)",
          WebkitTapHighlightColor: "transparent",
          // The page never scrolls shorter than the window, so an overscroll
          // can never expose bare canvas under the fixed bottom bar.
          minHeight: "100dvh",
        },
        ".tabular": { fontVariantNumeric: "tabular-nums" },

        /* -------------------------------------------------------------- *
         * Chrome is furniture, not text.
         *
         * On a home-screen app, a long press on the title bar or a tab label
         * pops iOS's copy/define callout and paints a blue selection over half
         * the bar — which instantly reads as "this is a web page". The fix has
         * to be an allowlist rather than a blanket `user-select: none` on the
         * body: a ledger is made of figures people genuinely need to copy, and
         * amounts, notes and every form field must stay selectable.
         * -------------------------------------------------------------- */
        [[
          ".MuiAppBar-root",
          ".MuiToolbar-root",
          ".MuiBottomNavigation-root",
          ".MuiButton-root",
          ".MuiFab-root",
          ".MuiTab-root",
          ".MuiToggleButton-root",
          ".MuiChip-root",
          ".MuiDialogTitle-root",
          ".MuiTableCell-head",
          ".MuiListSubheader-root",
          ".MuiFormLabel-root",
          ".MuiDrawer-paper .MuiListItemText-root",
        ].join(", ")]: {
          WebkitUserSelect: "none",
          userSelect: "none",
          WebkitTouchCallout: "none",
        },
        // Anything editable stays editable even if it happens to sit inside a
        // piece of chrome (a search field in a toolbar, say).
        "input, textarea, [contenteditable='true']": {
          WebkitUserSelect: "auto",
          userSelect: "auto",
          WebkitTouchCallout: "default",
        },

        /* -------------------------------------------------------------- *
         * A focus ring is for people navigating by keyboard. Showing it on a
         * finger tap leaves a stray outline sitting on the last thing touched,
         * long after the tap is over, which no native app does.
         * -------------------------------------------------------------- */
        ":focus:not(:focus-visible)": { outline: "none" },
        ":focus-visible": {
          outline: `2px solid ${theme.vars.palette.interactive}`,
          outlineOffset: 2,
        },

        /* The route cross-fade fallback for browsers without view transitions;
           the keyframes and the reduced-motion opt-out live in globals.css. */
        ".pf-route-fade": {
          animation: "pf-fade-in 180ms cubic-bezier(0.4, 0, 0.2, 1) both",
        },
      }),
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        // 44px is the smallest reliably tappable target on a phone.
        // Only the filled variant gets the yellow; a yellow label on white
        // cannot be read.
        root: ({ theme }) => ({
          minHeight: 44,
          borderRadius: 12,
          "&.MuiButton-textPrimary, &.MuiButton-outlinedPrimary": {
            color: theme.vars.palette.interactive,
          },
          "&.MuiButton-outlinedPrimary": { borderColor: theme.vars.palette.divider },
        }),
        sizeSmall: { minHeight: 36 },
      },
    },
    MuiLink: {
      styleOverrides: {
        root: ({ theme }) => ({ color: theme.vars.palette.interactive }),
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: ({ theme }) => ({
          "&.MuiIconButton-colorPrimary": { color: theme.vars.palette.interactive },
        }),
      },
    },
    MuiTab: {
      styleOverrides: {
        root: ({ theme }) => ({
          "&.Mui-selected": { color: theme.vars.palette.interactive },
        }),
      },
    },
    MuiTabs: {
      styleOverrides: {
        indicator: ({ theme }) => ({ backgroundColor: theme.vars.palette.interactive }),
      },
    },
    MuiCircularProgress: {
      styleOverrides: {
        root: ({ theme }) => ({
          "&.MuiCircularProgress-colorPrimary": { color: theme.vars.palette.interactive },
        }),
      },
    },
    MuiSwitch: {
      styleOverrides: {
        // A yellow switch track reads as "warning" rather than "on".
        root: ({ theme }) => ({
          "& .Mui-checked": { color: theme.vars.palette.interactive },
          "& .Mui-checked + .MuiSwitch-track": {
            backgroundColor: theme.vars.palette.interactive,
          },
        }),
      },
    },
    MuiCard: {
      defaultProps: { elevation: 0 },
      styleOverrides: {
        root: ({ theme }) => ({
          border: `1px solid ${theme.vars.palette.divider}`,
          backgroundImage: "none",
          // On a phone a card is not a card. Rounded corners and side borders
          // inset every list by a few pixels and cut each row into its own
          // little tile, which is exactly the fussiness that makes this feel
          // like a website next to Money Manager. Below sm the card flattens
          // into the page: full width, square, hairlines top and bottom only,
          // so a list reads as ruled paper. The card comes back at sm and up,
          // where there is room around it for one to make sense.
          [theme.breakpoints.down("sm")]: {
            borderRadius: 0,
            borderLeft: "none",
            borderRight: "none",
          },
        }),
      },
    },
    MuiListItemButton: { styleOverrides: { root: { minHeight: 48 } } },
    MuiTypography: {
      styleOverrides: {
        // 15px body on a phone: one notch tighter, which buys roughly an extra
        // row per screen. Set here rather than on the root font size, because
        // shrinking the root would drag form fields under 16px and iOS would
        // start zooming the viewport on every tap into a field.
        body1: ({ theme }) => ({
          [theme.breakpoints.down("sm")]: { fontSize: "0.9375rem" },
        }),
      },
    },
    MuiToolbar: {
      styleOverrides: {
        regular: ({ theme }) => ({
          [theme.breakpoints.down("sm")]: { minHeight: 52 },
        }),
      },
    },
    MuiBottomNavigation: {
      styleOverrides: { root: { height: 56 } },
    },
    MuiBottomNavigationAction: {
      // The ripple has to grow before the route changes, so on a tab that is
      // already mid-navigation it reads as lag rather than as feedback. The
      // selected state moves instantly instead.
      defaultProps: { disableRipple: true },
      styleOverrides: {
        // The default 80px minimum makes five items 400px wide, which overflows
        // every phone narrower than that and drags the fixed bar off-screen.
        // The selected item is a label and an icon, not a fill, so it takes
        // the readable interactive colour rather than the yellow.
        root: ({ theme }) => ({
          minWidth: 0,
          paddingLeft: 4,
          paddingRight: 4,
          "&.Mui-selected": { color: theme.vars.palette.interactive },
        }),
        label: {
          fontSize: "0.7rem",
          "&.Mui-selected": { fontSize: "0.7rem" },
        },
      },
    },
    MuiTextField: { defaultProps: { fullWidth: true, size: "medium" } },
    MuiInputBase: {
      styleOverrides: {
        // 16px stops iOS Safari zooming the viewport when a field is focused.
        // On MuiInputBase rather than MuiOutlinedInput so it also covers the
        // `standard` fields the add-transaction sheet is built from -- those
        // were inheriting body text, which the density pass has just taken to
        // 15px on phones. An `sx` on a field still wins, which is how the
        // amount keeps its 24px.
        input: { fontSize: 16 },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: ({ theme }) => ({
          [theme.breakpoints.down("sm")]: {
            margin: 0,
            width: "100%",
            maxWidth: "100%",
            borderRadius: "18px 18px 0 0",
            position: "absolute",
            bottom: 0,
            // The sheet stops short of the notch and never grows past the
            // window, so its own content area does the scrolling. That is what
            // keeps useKeyboardAware working: it pads and scrolls the dialog's
            // content element, which only helps if that element is the thing
            // that scrolls rather than the page behind it.
            maxHeight: "calc(100dvh - env(safe-area-inset-top) - 24px)",
            // Room for the grab handle above the title.
            paddingTop: 10,
            // The handle is drawn rather than rendered, so every dialog in the
            // app gets one without a single one of them knowing about it. It
            // says "this sheet is draggable-looking and dismissible", which is
            // the one bit of vocabulary a bottom sheet needs.
            "&::before": {
              content: '""',
              position: "absolute",
              top: 6,
              left: "50%",
              transform: "translateX(-50%)",
              width: 36,
              height: 4,
              borderRadius: 2,
              backgroundColor: theme.vars.palette.divider,
              pointerEvents: "none",
            },
          },
        }),
      },
    },
    MuiAppBar: {
      defaultProps: { elevation: 0, color: "inherit" },
      styleOverrides: {
        root: ({ theme }) => ({
          // Opaque, deliberately. A translucent bar has to be re-blurred
          // against the content moving underneath it on every scroll frame,
          // which is the most expensive thing on the screen during a flick.
          backgroundColor: theme.vars.palette.appBar,
          color: theme.vars.palette.appBarText,
          borderBottom: `1px solid ${theme.vars.palette.divider}`,
          // Icons follow the bar rather than their own default tint, which
          // matters in dark mode where the bar is near-black.
          "& .MuiIconButton-root": { color: "inherit" },
        }),
      },
    },
  },
});
