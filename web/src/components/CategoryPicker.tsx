"use client";

import { useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import ListItemButton from "@mui/material/ListItemButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CheckIcon from "@mui/icons-material/Check";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import SearchIcon from "@mui/icons-material/Search";

import { useCategories } from "@/hooks/queries";
import type { Category, FlowKind } from "@/lib/types";
import { CategoryAvatar } from "./ui";

interface Resolved {
  category: Category;
  parent: Category | null;
  label: string;
  archived: boolean;
}

/**
 * Two-step category picker: choose the category, then the subcategory.
 *
 * A flat dropdown of ~56 entries mixes both levels into one long scroll and
 * makes the hierarchy invisible. Drilling in shows the structure, keeps each
 * list short enough to scan, and matches how people think about their own
 * spending — "food, then groceries".
 *
 * Picking the parent itself stays possible, because plenty of spending does
 * not belong to any subcategory.
 */
export function CategoryPicker({
  value,
  onChange,
  kind,
  label = "Category",
  parentsOnly = false,
  helperText,
  error,
  variant = "outlined",
}: {
  value: string;
  onChange: (categoryId: string) => void;
  kind: FlowKind;
  label?: string;
  /** Budgets apply to a whole category, so they never drill in. */
  parentsOnly?: boolean;
  helperText?: string;
  error?: boolean;
  /** "bare" drops the box so it can sit on a form row line. */
  variant?: "outlined" | "bare";
}) {
  // Archived categories are included so an older transaction still shows what
  // it was filed under; they are just never offered for a new selection.
  const { data: categories = [] } = useCategories(true);

  const [open, setOpen] = useState(false);
  const [drilled, setDrilled] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const byId = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const resolve = (id: string): Resolved | null => {
    const category = byId.get(id);
    if (!category) return null;
    const parent = category.parentId ? (byId.get(category.parentId) ?? null) : null;
    return {
      category,
      parent,
      label: parent ? `${parent.name} › ${category.name}` : category.name,
      archived: !!category.archivedAt || !!parent?.archivedAt,
    };
  };

  const selected = value ? resolve(value) : null;

  const inKind = useMemo(
    () => categories.filter((c) => c.kind === kind),
    [categories, kind],
  );

  const parents = useMemo(
    () => inKind.filter((c) => !c.parentId && !c.archivedAt),
    [inKind],
  );

  const childrenOf = (parentId: string) =>
    inKind.filter((c) => c.parentId === parentId && !c.archivedAt);

  // Searching flattens both levels: when you know the name, drilling is friction.
  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return [];
    return inKind
      .filter((c) => !c.archivedAt && c.name.toLowerCase().includes(needle))
      .filter((c) => (parentsOnly ? !c.parentId : true))
      .slice(0, 40);
  }, [inKind, search, parentsOnly]);

  const close = () => {
    setOpen(false);
    // Reset on close so the next open starts at the top level.
    setDrilled(null);
    setSearch("");
  };

  const choose = (id: string) => {
    onChange(id);
    close();
  };

  // Opening on an existing subcategory should land where that item lives.
  useEffect(() => {
    if (!open) return;
    if (parentsOnly) return;
    const current = value ? resolve(value) : null;
    setDrilled(current?.parent?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const drilledCategory = drilled ? byId.get(drilled) : null;
  const drilledChildren = drilled ? childrenOf(drilled) : [];

  return (
    <Box>
      <TextField
        label={variant === "bare" ? undefined : label}
        variant={variant === "bare" ? "standard" : "outlined"}
        value={selected ? selected.label : ""}
        placeholder="Choose a category"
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
            startAdornment: selected ? (
              <InputAdornment position="start">
                <CategoryAvatar
                  color={selected.parent?.color ?? selected.category.color}
                  label={selected.category.name}
                  size={24}
                />
              </InputAdornment>
            ) : undefined,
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
      {(helperText || selected?.archived) && (
        <FormHelperText error={error}>
          {selected?.archived
            ? "This category is archived. Pick another to change it."
            : helperText}
        </FormHelperText>
      )}

      <Dialog open={open} onClose={close} fullWidth maxWidth="xs">
        <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1, py: 1.5 }}>
          {drilledCategory && !search ? (
            <>
              <IconButton onClick={() => setDrilled(null)} aria-label="Back to all categories">
                <ArrowBackIcon />
              </IconButton>
              <Typography variant="h3" noWrap>{drilledCategory.name}</Typography>
            </>
          ) : (
            <Typography variant="h3">{label}</Typography>
          )}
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
          {search ? (
            matches.length === 0 ? (
              <Typography sx={{ p: 3, textAlign: "center" }} color="text.secondary">
                Nothing matched “{search}”.
              </Typography>
            ) : (
              matches.map((c) => {
                const parent = c.parentId ? byId.get(c.parentId) : null;
                return (
                  <ListItemButton
                    key={c.id}
                    selected={c.id === value}
                    onClick={() => choose(c.id)}
                    sx={{ px: 2, py: 1.25, gap: 1.5 }}
                  >
                    <CategoryAvatar color={parent?.color ?? c.color} label={c.name} size={32} />
                    <Stack sx={{ flex: 1, minWidth: 0 }}>
                      <Typography noWrap>{c.name}</Typography>
                      {parent && (
                        <Typography variant="caption" color="text.secondary" noWrap>
                          in {parent.name}
                        </Typography>
                      )}
                    </Stack>
                    {c.id === value && <CheckIcon color="primary" fontSize="small" />}
                  </ListItemButton>
                );
              })
            )
          ) : drilledCategory ? (
            <>
              {/* Recording against the category itself, with no subcategory. */}
              <ListItemButton
                selected={drilledCategory.id === value}
                onClick={() => choose(drilledCategory.id)}
                sx={{ px: 2, py: 1.25, gap: 1.5 }}
              >
                <CategoryAvatar
                  color={drilledCategory.color}
                  label={drilledCategory.name}
                  size={32}
                />
                <Typography sx={{ flex: 1, minWidth: 0 }} noWrap>
                  Just {drilledCategory.name}
                </Typography>
                {drilledCategory.id === value && <CheckIcon color="primary" fontSize="small" />}
              </ListItemButton>
              <Divider />
              {drilledChildren.map((c) => (
                <ListItemButton
                  key={c.id}
                  selected={c.id === value}
                  onClick={() => choose(c.id)}
                  sx={{ px: 2, py: 1.25, gap: 1.5, pl: 3 }}
                >
                  <Typography sx={{ flex: 1, minWidth: 0 }} noWrap>{c.name}</Typography>
                  {c.id === value && <CheckIcon color="primary" fontSize="small" />}
                </ListItemButton>
              ))}
            </>
          ) : (
            parents.map((parent) => {
              const children = parentsOnly ? [] : childrenOf(parent.id);
              const selectedHere =
                parent.id === value || children.some((c) => c.id === value);
              return (
                <ListItemButton
                  key={parent.id}
                  selected={selectedHere}
                  // A category with no subcategories has nothing to drill into,
                  // so tapping it selects straight away.
                  onClick={() =>
                    children.length > 0 ? setDrilled(parent.id) : choose(parent.id)
                  }
                  sx={{ px: 2, py: 1.25, gap: 1.5 }}
                >
                  <CategoryAvatar color={parent.color} label={parent.name} size={32} />
                  <Stack sx={{ flex: 1, minWidth: 0 }}>
                    <Typography noWrap sx={{ fontWeight: selectedHere ? 600 : 400 }}>
                      {parent.name}
                    </Typography>
                    {children.length > 0 && (
                      <Typography variant="caption" color="text.secondary">
                        {children.length} subcategor{children.length === 1 ? "y" : "ies"}
                      </Typography>
                    )}
                  </Stack>
                  {parent.id === value && <CheckIcon color="primary" fontSize="small" />}
                  {children.length > 0 && (
                    <ChevronRightIcon fontSize="small" sx={{ color: "text.disabled" }} />
                  )}
                </ListItemButton>
              );
            })
          )}

          {!search && !drilledCategory && parents.length === 0 && (
            <Typography sx={{ p: 3, textAlign: "center" }} color="text.secondary">
              No {kind} categories yet. Add one on the Categories page.
            </Typography>
          )}
        </DialogContent>

        {selected && (
          <>
            <Divider />
            <Box sx={{ px: 2, py: 1.25 }}>
              <Chip
                size="small"
                label={`Selected: ${selected.label}`}
                onDelete={() => {
                  onChange("");
                  close();
                }}
              />
            </Box>
          </>
        )}
      </Dialog>
    </Box>
  );
}
