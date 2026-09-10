"use client";

import { useState } from "react";
import Chip from "@mui/material/Chip";
import ListItemIcon from "@mui/material/ListItemIcon";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import GroupsIcon from "@mui/icons-material/Groups";
import PersonIcon from "@mui/icons-material/Person";

import { useHousehold } from "@/hooks/queries";
import type { ViewScope } from "@/lib/types";

/**
 * Whose data a screen shows: just me, or everyone in the household.
 *
 * Drawn as one more chip in the filter row -- same height, same shape, one
 * line -- rather than the two-button toggle it used to be, which wrapped its
 * label, stood taller than its neighbours and ran off the edge of a phone.
 * Renders nothing unless the user is in a household and allowed to see
 * everyone, so someone using PocketFlow alone never sees it.
 */
export function ScopeChip({
  value,
  onChange,
}: {
  value: ViewScope;
  onChange: (scope: ViewScope) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { data } = useHousehold();
  const household = data?.household;
  if (!household?.canViewAll) return null;

  const everyone = value === "household";
  const label = everyone ? household.name : "Just me";

  return (
    <>
      <Chip
        icon={everyone ? <GroupsIcon /> : <PersonIcon />}
        label={label}
        onClick={(e) => setAnchor(e.currentTarget)}
        onDelete={(e) => setAnchor(e.currentTarget)}
        deleteIcon={<ArrowDropDownIcon />}
        // Filled when it widens the view to the household, outlined when it is
        // the ordinary "just me" -- the same rule the other chips follow.
        variant={everyone ? "filled" : "outlined"}
        aria-label="Whose data to show"
        sx={{
          height: { xs: 32, sm: 36 },
          flexShrink: 0,
          maxWidth: 200,
          fontWeight: everyone ? 600 : 400,
          "& .MuiChip-label": { whiteSpace: "nowrap" },
          ...(everyone && {
            bgcolor: "text.primary",
            color: "background.paper",
            "& .MuiChip-icon, & .MuiChip-deleteIcon": { color: "background.paper", opacity: 0.85 },
            "&:hover": { bgcolor: "text.primary" },
          }),
        }}
      />
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        <MenuItem
          selected={!everyone}
          onClick={() => {
            onChange("self");
            setAnchor(null);
          }}
        >
          <ListItemIcon><PersonIcon fontSize="small" /></ListItemIcon>
          Just me
        </MenuItem>
        <MenuItem
          selected={everyone}
          onClick={() => {
            onChange("household");
            setAnchor(null);
          }}
        >
          <ListItemIcon><GroupsIcon fontSize="small" /></ListItemIcon>
          {household.name}
        </MenuItem>
      </Menu>
    </>
  );
}
