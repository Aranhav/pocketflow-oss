"use client";

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import UndoIcon from "@mui/icons-material/Undo";

import {
  useArchiveCategory, useCategories, useCreateCategory, useRestoreCategory,
} from "@/hooks/queries";
import { CategoryAvatar, SectionHeader } from "./ui";
import { useToast } from "./Toast";
import type { FlowKind } from "@/lib/types";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";

export function CategoryManager() {
  const [showArchived, setShowArchived] = useState(false);
  const { data: categories = [] } = useCategories(showArchived);
  const create = useCreateCategory();
  const archive = useArchiveCategory();
  const restore = useRestoreCategory();
  const toast = useToast();

  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FlowKind>("expense");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const tree = useMemo(() => {
    const parents = categories.filter((c) => !c.parentId);
    return parents.map((parent) => ({
      parent,
      children: categories.filter((c) => c.parentId === parent.id),
    }));
  }, [categories]);

  const submit = async () => {
    setError(null);
    if (!name.trim()) return setError("Give the category a name");
    try {
      await create.mutateAsync({
        name: name.trim(),
        kind,
        parentId: parentId || null,
      });
      toast.show("Category added", "success");
      setOpen(false);
      setName("");
      setParentId("");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const act = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      toast.show(message, "success");
    } catch (e) {
      toast.show((e as Error).message, "error");
    }
  };

  const scrollRef = useKeyboardAware(open);
  return (
    <Card>
      <CardContent>
        <SectionHeader
          title="Categories"
          action={
            <Stack direction="row" spacing={0.5}>
              <Button size="small" startIcon={<AddIcon />} onClick={() => setOpen(true)}>
                Add
              </Button>
              <IconButton
                onClick={() => setExpanded((v) => !v)}
                aria-label={expanded ? "Collapse categories" : "Expand categories"}
                sx={{ transform: expanded ? "rotate(180deg)" : "none", transition: "0.2s" }}
              >
                <ExpandMoreIcon />
              </IconButton>
            </Stack>
          }
        />

        <Collapse in={expanded}>
          <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}>
            <Button size="small" onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? "Hide archived" : "Show archived"}
            </Button>
          </Stack>

          <Stack spacing={0.5}>
            {tree.map(({ parent, children }) => (
              <Box key={parent.id}>
                <Stack
                  direction="row"
                  spacing={1.5}
                  sx={{ alignItems: "center", py: 0.75, opacity: parent.archivedAt ? 0.5 : 1 }}
                >
                  <CategoryAvatar color={parent.color} label={parent.name} size={30} />
                  <Typography sx={{ fontWeight: 600, flex: 1 }} noWrap>
                    {parent.name}
                  </Typography>
                  <Chip
                    size="small"
                    label={parent.kind}
                    color={parent.kind === "income" ? "success" : "default"}
                    variant="outlined"
                  />
                  {parent.archivedAt ? (
                    <IconButton
                      size="small"
                      aria-label={`Restore ${parent.name}`}
                      onClick={() => act(() => restore.mutateAsync(parent.id), "Category restored")}
                    >
                      <UndoIcon fontSize="small" />
                    </IconButton>
                  ) : (
                    <IconButton
                      size="small"
                      aria-label={`Archive ${parent.name}`}
                      onClick={() => act(() => archive.mutateAsync(parent.id), "Category archived")}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
                {children.map((child) => (
                  <Stack
                    key={child.id}
                    direction="row"
                    spacing={1.5}
                    sx={{ alignItems: "center", py: 0.5, pl: 5.5, opacity: child.archivedAt ? 0.5 : 1 }}
                  >
                    <Typography variant="body2" sx={{ flex: 1 }} noWrap>
                      {child.name}
                    </Typography>
                    {child.archivedAt ? (
                      <IconButton
                        size="small"
                        aria-label={`Restore ${child.name}`}
                        onClick={() => act(() => restore.mutateAsync(child.id), "Category restored")}
                      >
                        <UndoIcon fontSize="small" />
                      </IconButton>
                    ) : (
                      <IconButton
                        size="small"
                        aria-label={`Archive ${child.name}`}
                        onClick={() => act(() => archive.mutateAsync(child.id), "Category archived")}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                ))}
              </Box>
            ))}
          </Stack>
        </Collapse>

        {!expanded && (
          <Typography variant="body2" color="text.secondary">
            {categories.filter((c) => !c.archivedAt).length} categories in use.
          </Typography>
        )}
      </CardContent>

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>New category</DialogTitle>
        <DialogContent ref={scrollRef} dividers>
          <Stack spacing={2.25} sx={{ pt: 0.5 }}>
            <ToggleButtonGroup
              exclusive fullWidth value={kind}
              onChange={(_, v) => {
                if (!v) return;
                setKind(v);
                setParentId("");
              }}
            >
              <ToggleButton value="expense">Expense</ToggleButton>
              <ToggleButton value="income">Income</ToggleButton>
            </ToggleButtonGroup>
            <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            <TextField
              select label="Inside (optional)" value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              helperText="Leave empty for a top-level category."
            >
              <MenuItem value="">None</MenuItem>
              {categories
                .filter((c) => !c.parentId && c.kind === kind && !c.archivedAt)
                .map((c) => (
                  <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>
                ))}
            </TextField>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={submit} disabled={create.isPending}>Add</Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
