"use client";

import { useMemo, useState } from "react";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import InputAdornment from "@mui/material/InputAdornment";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import Box from "@mui/material/Box";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import CancelIcon from "@mui/icons-material/Cancel";
import SearchIcon from "@mui/icons-material/Search";

export interface FilterOption {
  value: string;
  label: string;
}

/**
 * The strip a row of chips lives in.
 *
 * Lists now run edge to edge on a phone, so the chips above them would too --
 * and a chip flush against the screen edge looks like a mistake rather than a
 * decision. This gives the row back the 12px the list gave up, and lets it
 * scroll sideways when there are more filters than fit.
 */
export function FilterChipRow({ children }: { children: React.ReactNode }) {
  return (
    <Box
      sx={{
        display: "flex",
        gap: 1,
        px: { xs: 1.5, sm: 0 },
        py: 0.5,
        overflowX: "auto",
        // No scrollbar gutter on a touch device; the chips already imply it.
        scrollbarWidth: "none",
        "&::-webkit-scrollbar": { display: "none" },
      }}
    >
      {children}
    </Box>
  );
}

/**
 * One filter, as a chip that says what it is currently set to.
 *
 * Three labelled dropdowns took two rows on a phone and still only ever said
 * "Type", "Account", "Category" — the labels cost a whole line of height to
 * repeat what the values could have said themselves. A chip collapses to the
 * width of its own answer, so all three fit on one line, and an unset filter
 * takes almost no room at all.
 *
 * It also sidesteps the reason those dropdowns clipped: a chip has no floating
 * label sitting outside its own box, so a row of them can scroll horizontally
 * without cutting anything off.
 */
export function FilterChip({
  label,
  value,
  options,
  onChange,
  searchable = false,
  clearLabel = "All",
}: {
  /** Shown when nothing is chosen: "Account". */
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  /** Adds a search box, for lists too long to scan — accounts, categories. */
  searchable?: boolean;
  /**
   * What clearing the chip means, when it is not "show me everything" — the
   * dashboard's view chip is always set to something, so clearing it goes back
   * to the default rather than widening anything.
   */
  clearLabel?: string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState("");

  const active = value ? options.find((o) => o.value === value) : undefined;

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((o) => o.label.toLowerCase().includes(needle));
  }, [options, query]);

  const close = () => {
    setAnchor(null);
    setQuery("");
  };

  return (
    <>
      <Chip
        label={active ? active.label : label}
        onClick={(e) => setAnchor(e.currentTarget)}
        // Filled and dark when it is doing something, outlined when it is not,
        // so a glance down the row says which filters are on.
        variant={active ? "filled" : "outlined"}
        // The delete slot carries the caret when nothing is set and a clear
        // button when something is, which keeps the affordance in one place.
        onDelete={active ? () => onChange("") : (e) => setAnchor(e.currentTarget)}
        deleteIcon={active ? <CancelIcon /> : <ArrowDropDownIcon />}
        sx={{
          // A touch shorter on a phone, where the row sits directly above a
          // dense list and every 4px of chrome costs a visible row.
          height: { xs: 32, sm: 36 },
          flexShrink: 0,
          maxWidth: 200,
          fontWeight: active ? 600 : 400,
          ...(active && {
            bgcolor: "text.primary",
            color: "background.paper",
            "& .MuiChip-deleteIcon": {
              color: "background.paper",
              opacity: 0.7,
              "&:hover": { opacity: 1, color: "background.paper" },
            },
            "&:hover": { bgcolor: "text.primary" },
          }),
        }}
      />

      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={close}
        slotProps={{ paper: { sx: { maxHeight: 380, minWidth: 220 } } }}
      >
        {searchable && (
          <Box sx={{ px: 1.5, pt: 0.5, pb: 1 }}>
            <TextField
              size="small"
              autoComplete="off"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              // Typing must not be swallowed by the menu's own key handling,
              // which jumps to the option starting with that letter.
              onKeyDown={(e) => e.stopPropagation()}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>
                  ),
                },
              }}
            />
          </Box>
        )}

        <MenuItem
          selected={!value}
          onClick={() => {
            onChange("");
            close();
          }}
        >
          {clearLabel}
        </MenuItem>
        <Divider />

        {shown.map((o) => (
          <MenuItem
            key={o.value}
            selected={o.value === value}
            onClick={() => {
              onChange(o.value);
              close();
            }}
          >
            {o.label}
          </MenuItem>
        ))}

        {shown.length === 0 && (
          <MenuItem disabled>Nothing matched “{query}”</MenuItem>
        )}
      </Menu>
    </>
  );
}
