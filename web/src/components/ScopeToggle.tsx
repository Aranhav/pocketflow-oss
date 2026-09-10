"use client";

import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import PersonIcon from "@mui/icons-material/Person";
import GroupsIcon from "@mui/icons-material/Groups";

import { useHousehold } from "@/hooks/queries";
import type { ViewScope } from "@/lib/types";

/**
 * Renders nothing at all unless the user is in a household AND allowed to see
 * everyone. Someone using PocketFlow alone never sees this control, which is
 * what keeps the individual experience identical to before.
 */
export function ScopeToggle({
  value,
  onChange,
}: {
  value: ViewScope;
  onChange: (scope: ViewScope) => void;
}) {
  const { data } = useHousehold();
  const household = data?.household;
  if (!household?.canViewAll) return null;

  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={value}
      onChange={(_, v) => v && onChange(v)}
      aria-label="Whose data to show"
    >
      <ToggleButton value="self" sx={{ px: 1.5 }}>
        <PersonIcon fontSize="small" sx={{ mr: 0.75 }} />
        Just me
      </ToggleButton>
      <ToggleButton value="household" sx={{ px: 1.5 }}>
        <GroupsIcon fontSize="small" sx={{ mr: 0.75 }} />
        {household.name}
      </ToggleButton>
    </ToggleButtonGroup>
  );
}
