"use client";

import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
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
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import ListItemButton from "@mui/material/ListItemButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import SearchIcon from "@mui/icons-material/Search";
import SubdirectoryArrowRightIcon from "@mui/icons-material/SubdirectoryArrowRight";
import CategoryIcon from "@mui/icons-material/Category";

import {
  useArchiveCategory, useCategories, useCreateCategory, useRestoreCategory,
  useUpdateCategory,
} from "@/hooks/queries";
import type { Category, FlowKind } from "@/lib/types";
import { CategoryAvatar, EmptyState, ListSkeleton } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useKeyboardAware } from "@/hooks/useKeyboardAware";
import { registerPrimaryAction } from "@/components/fab-store";

const SWATCHES = [
  "#F97316", "#8B5CF6", "#0EA5E9", "#3B82F6", "#EC4899", "#EF4444",
  "#A855F7", "#F59E0B", "#14B8A6", "#D946EF", "#78716C", "#16A34A",
  "#0D9488", "#0891B2", "#7C3AED", "#64748B",
];

interface EditorState {
  id?: string;
  name: string;
  kind: FlowKind;
  parentId: string | null;
  color: string;
}

export default function CategoriesPage() {
  // Spending is what people come here to organise; income is a handful of
  // categories that rarely change, so it waits behind its own tab.
  const [tab, setTab] = useState<FlowKind>("expense");
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const { data: categories = [], isLoading } = useCategories(showArchived);

  const create = useCreateCategory();
  const update = useUpdateCategory();
  const archive = useArchiveCategory();
  const restore = useRestoreCategory();
  const toast = useToast();

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [menu, setMenu] = useState<{ el: HTMLElement; item: Category } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // One parent open at a time: the list is a list of headings until you ask a
  // particular one what is inside it.
  const [expanded, setExpanded] = useState<string | null>(null);

  const needle = search.trim().toLowerCase();
  const searching = needle.length > 0;

  const tree = useMemo(() => {
    const inKind = categories.filter((c) => c.kind === tab);
    return inKind
      .filter((c) => !c.parentId)
      .map((parent) => ({
        parent,
        children: inKind.filter((c) => c.parentId === parent.id),
      }));
  }, [categories, tab]);

  /**
   * A search is answered flat.
   *
   * Nesting a result under a heading you did not search for buries it; when
   * you have typed "fuel" you want the row itself, with the parent named
   * underneath so you still know where it lives.
   */
  const matches = useMemo(() => {
    if (!searching) return [];
    const inKind = categories.filter((c) => c.kind === tab);
    const nameOf = new Map(inKind.map((c) => [c.id, c.name]));
    return inKind
      .filter((c) => c.name.toLowerCase().includes(needle))
      .map((item) => ({
        item,
        parentName: item.parentId ? (nameOf.get(item.parentId) ?? null) : null,
      }));
  }, [categories, tab, needle, searching]);

  const openNew = (parentId: string | null = null) =>
    setEditor({ name: "", kind: tab, parentId, color: SWATCHES[0] });

  // The floating + on this page makes a category, not a transaction.
  useEffect(() => registerPrimaryAction({ label: "New category", run: () => openNew() }), [tab]);

  const openEdit = (item: Category) =>
    setEditor({
      id: item.id,
      name: item.name,
      kind: item.kind,
      parentId: item.parentId,
      color: item.color ?? SWATCHES[0],
    });

  const save = async () => {
    if (!editor) return;
    setError(null);
    if (!editor.name.trim()) return setError("Give the category a name");
    try {
      if (editor.id) {
        await update.mutateAsync({
          id: editor.id,
          input: { name: editor.name.trim(), color: editor.color },
        });
        toast.show("Category updated", "success");
      } else {
        await create.mutateAsync({
          name: editor.name.trim(),
          kind: editor.kind,
          parentId: editor.parentId,
          color: editor.color,
        });
        toast.show("Category added", "success");
      }
      setEditor(null);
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

  const parentOptions = categories.filter(
    (c) => !c.parentId && c.kind === (editor?.kind ?? tab) && !c.archivedAt,
  );

  const scrollRef = useKeyboardAware(!!editor);

  /** The three-dot menu, identical on a parent and on a subcategory. */
  const overflow = (item: Category, small = false) => (
    <IconButton
      edge="end"
      size={small ? "small" : "medium"}
      aria-label={`Options for ${item.name}`}
      onClick={(e) => {
        e.stopPropagation();
        setMenu({ el: e.currentTarget, item });
      }}
    >
      <MoreVertIcon fontSize={small ? "small" : "medium"} />
    </IconButton>
  );

  return (
    <Stack spacing={2}>
      <Card>
        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v)}
          sx={{ borderBottom: 1, borderColor: "divider" }}
        >
          <Tab value="expense" label="Spending" />
          <Tab value="income" label="Income" />
        </Tabs>

        <CardContent sx={{ pb: 1 }}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", alignItems: "center" }}>
            <TextField
              size="small"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search categories"
              fullWidth={false}
              sx={{ flex: "1 1 200px" }}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>
                  ),
                },
              }}
            />
            <FormControlLabel
              control={
                <Switch checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              }
              label="Archived"
            />
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => openNew()}>
              New category
            </Button>
          </Stack>
        </CardContent>

        <Divider />

        {isLoading ? (
          <ListSkeleton rows={8} />
        ) : (searching ? matches.length : tree.length) === 0 ? (
          <EmptyState
            icon={<CategoryIcon />}
            title={searching ? "Nothing matched" : "No categories yet"}
            description={searching ? "Try a different search." : undefined}
            action={
              !searching && <Button variant="contained" onClick={() => openNew()}>Add one</Button>
            }
          />
        ) : searching ? (
          matches.map(({ item, parentName }) => (
            <ListItemButton
              key={item.id}
              onClick={() => openEdit(item)}
              sx={{
                px: 2, py: 1.25, gap: 1.5, minHeight: 56,
                opacity: item.archivedAt ? 0.5 : 1,
                borderBottom: "1px solid",
                borderColor: "divider",
              }}
            >
              <CategoryAvatar color={item.color} label={item.name} size={parentName ? 32 : 40} />
              <Stack sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <Typography noWrap sx={{ fontWeight: parentName ? 500 : 600 }}>
                    {item.name}
                  </Typography>
                  {item.archivedAt && <Chip size="small" label="Archived" />}
                </Stack>
                {parentName && (
                  <Typography variant="caption" color="text.secondary" noWrap>
                    in {parentName}
                  </Typography>
                )}
              </Stack>
              {overflow(item)}
            </ListItemButton>
          ))
        ) : (
          tree.map(({ parent, children }) => {
            const open = expanded === parent.id;
            return (
              <Box key={parent.id}>
                {/* Tapping the heading opens it rather than editing it: what
                    people want from a parent is nearly always what is inside
                    it. Renaming stays one tap away, in the overflow. */}
                <ListItemButton
                  onClick={() => setExpanded(open ? null : parent.id)}
                  aria-expanded={open}
                  sx={{ px: 2, py: 1.5, gap: 1.5, opacity: parent.archivedAt ? 0.5 : 1 }}
                >
                  <CategoryAvatar color={parent.color} label={parent.name} />
                  <Stack sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                      <Typography noWrap sx={{ fontWeight: 600 }}>{parent.name}</Typography>
                      {parent.archivedAt && <Chip size="small" label="Archived" />}
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      {children.length > 0
                        ? `${children.length} subcategor${children.length === 1 ? "y" : "ies"}`
                        : "No subcategories"}
                    </Typography>
                  </Stack>
                  {overflow(parent)}
                  <ExpandMoreIcon
                    sx={{
                      color: "text.disabled",
                      transition: "transform 150ms",
                      transform: open ? "rotate(180deg)" : "none",
                    }}
                  />
                </ListItemButton>

                <Collapse in={open} unmountOnExit>
                  {children.map((child) => (
                    <ListItemButton
                      key={child.id}
                      onClick={() => openEdit(child)}
                      sx={{ pl: 6, pr: 2, py: 1, gap: 1.5, minHeight: 44, opacity: child.archivedAt ? 0.5 : 1 }}
                    >
                      <SubdirectoryArrowRightIcon fontSize="small" sx={{ color: "text.disabled" }} />
                      <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
                        {child.name}
                      </Typography>
                      {child.archivedAt && <Chip size="small" label="Archived" />}
                      {overflow(child, true)}
                    </ListItemButton>
                  ))}

                  {!parent.archivedAt && (
                    <ListItemButton
                      onClick={() => openNew(parent.id)}
                      sx={{ pl: 6, pr: 2, py: 1, gap: 1.5, minHeight: 44, color: "interactive" }}
                    >
                      <AddIcon fontSize="small" />
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        Add subcategory
                      </Typography>
                    </ListItemButton>
                  )}
                </Collapse>
                <Divider />
              </Box>
            );
          })
        )}
      </Card>

      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem
          onClick={() => {
            openEdit(menu!.item);
            setMenu(null);
          }}
        >
          Rename / recolour
        </MenuItem>
        {menu?.item.archivedAt ? (
          <MenuItem
            onClick={() => {
              const id = menu!.item.id;
              setMenu(null);
              void act(() => restore.mutateAsync(id), "Category restored");
            }}
          >
            Restore
          </MenuItem>
        ) : (
          <MenuItem
            onClick={() => {
              const id = menu!.item.id;
              setMenu(null);
              void act(() => archive.mutateAsync(id), "Category archived");
            }}
          >
            Archive
          </MenuItem>
        )}
      </Menu>

      <Dialog open={!!editor} onClose={() => setEditor(null)} fullWidth maxWidth="xs">
        <DialogTitle>
          {editor?.id ? "Edit category" : editor?.parentId ? "New subcategory" : "New category"}
        </DialogTitle>
        <DialogContent ref={scrollRef} dividers>
          <Stack spacing={2.25} sx={{ pt: 0.5 }}>
            <TextField
              label="Name"
              value={editor?.name ?? ""}
              onChange={(e) => setEditor((s) => (s ? { ...s, name: e.target.value } : s))}
            />

            {!editor?.id && (
              <TextField
                select
                label="Inside"
                value={editor?.parentId ?? ""}
                onChange={(e) =>
                  setEditor((s) => (s ? { ...s, parentId: e.target.value || null } : s))
                }
                helperText="Leave as top level, or nest it under an existing category."
              >
                <MenuItem value="">Top level</MenuItem>
                {parentOptions.map((c) => (
                  <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>
                ))}
              </TextField>
            )}

            <Box>
              <Typography variant="caption" color="text.secondary">Colour</Typography>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mt: 1 }}>
                {SWATCHES.map((c) => (
                  <Box
                    key={c}
                    role="button"
                    aria-label={`Colour ${c}`}
                    onClick={() => setEditor((s) => (s ? { ...s, color: c } : s))}
                    sx={{
                      width: 32, height: 32, borderRadius: "50%", bgcolor: c,
                      cursor: "pointer",
                      outline: editor?.color === c ? "3px solid" : "none",
                      outlineColor: "text.primary",
                      outlineOffset: 2,
                    }}
                  />
                ))}
              </Stack>
            </Box>

            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setEditor(null)}>Cancel</Button>
          <Button variant="contained" onClick={save} disabled={create.isPending || update.isPending}>
            {editor?.id ? "Save" : "Add"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
