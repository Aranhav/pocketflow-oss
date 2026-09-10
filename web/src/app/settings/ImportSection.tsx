"use client";

import { useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import DownloadIcon from "@mui/icons-material/Download";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";

import { useApp } from "@/lib/app-context";
import { cloudRepo } from "@/lib/cloud-repo";
import { wipeLocal } from "@/lib/migrate";
import type { ImportPreview } from "@/lib/types";
import { ACCOUNT_KINDS } from "@/components/AccountDialog";
import { EmptyState, Money, SectionHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Getting data in and getting it out, in one section of Settings.
 *
 * Import and export are the same errand from the user's side — "my data, in a
 * file" — and neither is something you do often enough to earn a tab.
 */
export function ImportSection() {
  const { mode, repo } = useApp();
  const toast = useToast();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<{ created: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File) => {
    setError(null);
    setDone(null);
    setBusy(true);
    try {
      setPreview(await cloudRepo.previewImport(file));
    } catch (e) {
      setError((e as Error).message);
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const result = await cloudRepo.commitImport(preview.batchId);
      setDone(result);
      setPreview(null);
      queryClient.clear();
      toast.show(`Imported ${result.created} transactions`, "success");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    if (!preview) return;
    await cloudRepo.discardImport(preview.batchId).catch(() => {});
    setPreview(null);
  };

  const exportCsv = async () => {
    try {
      const blob = await repo.exportCsv();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pocketflow-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.show((e as Error).message, "error");
    }
  };

  // Exporting works either way; only the parser needs a server.
  if (mode === "local") {
    return (
      <Stack spacing={2}>
        <Alert severity="info">
          <AlertTitle>Importing needs cloud mode</AlertTitle>
          Parsing a Money Manager export runs on the server. Switch to cloud in
          Settings, import your file, and switch back if you prefer to keep the data
          on this device afterwards.
        </Alert>
        <BackupCard
          onExport={exportCsv}
          onErase={async () => {
            await wipeLocal();
            toast.show("Local data erased", "success");
            window.location.reload();
          }}
        />
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <Card>
        <CardContent>
          <SectionHeader title="Import from Money Manager" />
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            In Money Manager, open <strong>More → Backup → Export excel to e-mail</strong>,
            then upload the file here. CSV, TSV and Excel all work, and the columns are
            matched by name, so a renamed or reordered export is fine.
          </Typography>

          <input
            ref={fileRef}
            type="file"
            // Deliberately unconstrained. `.mmbak` has no registered MIME type,
            // so any `accept` list greys it out in the iOS and Android pickers —
            // the file is right there and cannot be chosen. The server decides
            // what a file is from its contents (SQLite header, zip header,
            // delimiter sniffing), which is more reliable than trusting an
            // extension anyway.
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void pick(file);
              e.target.value = "";
            }}
          />
          <Button
            variant="contained"
            size="large"
            startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <UploadFileIcon />}
            onClick={() => fileRef.current?.click()}
            disabled={busy}
          >
            Choose file
          </Button>
        </CardContent>
      </Card>

      {error && <Alert severity="error">{error}</Alert>}

      {done && (
        <Alert severity="success" icon={<CheckCircleIcon />}>
          <AlertTitle>Import complete</AlertTitle>
          {done.created} transactions added
          {done.skipped > 0 && `, ${done.skipped} rows skipped`}.
        </Alert>
      )}

      {preview && (
        <>
          <Card>
            <CardContent>
              <SectionHeader title="Ready to import" />
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mb: 2 }}>
                <Chip color="primary" label={`${preview.validRows} transactions`} />
                {preview.problemRows > 0 && (
                  <Chip color="warning" label={`${preview.problemRows} rows skipped`} />
                )}
                {preview.newAccounts.length > 0 && (
                  <Chip variant="outlined" label={`${preview.newAccounts.length} new accounts`} />
                )}
                {!preview.backup && preview.newCategories.length > 0 && (
                  <Chip variant="outlined" label={`${preview.newCategories.length} new categories`} />
                )}
                {preview.dateRange && (
                  <Chip variant="outlined" label={`${preview.dateRange[0]} → ${preview.dateRange[1]}`} />
                )}
              </Stack>

              {preview.backup && (
                <Box sx={{ mb: 2 }}>
                  <Alert severity="success" sx={{ mb: 1.5 }}>
                    <AlertTitle>Full backup detected</AlertTitle>
                    Account types, groups, the category tree and repeating transactions
                    all come across — not just the transactions.
                  </Alert>
                  <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap", mb: 1.5 }}>
                    <Chip label={`${preview.backup.accountCount} accounts`} />
                    <Chip label={`${preview.backup.groupCount} groups`} />
                    <Chip label={`${preview.backup.categoryCount} categories`} />
                    <Chip label={`${preview.backup.recurringCount} repeating`} />
                    <Chip label={`Currency ${preview.backup.baseCurrency}`} />
                  </Stack>
                  <Box sx={{ overflowX: "auto" }}>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Account</TableCell>
                          <TableCell>Type</TableCell>
                          <TableCell>Group</TableCell>
                          <TableCell>Statement / due</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {preview.backup.accounts.slice(0, 12).map((a) => (
                          <TableRow key={a.name}>
                            <TableCell sx={{ whiteSpace: "nowrap" }}>
                              {a.name}
                              {a.archived && (
                                <Chip size="small" label="closed" sx={{ ml: 1 }} />
                              )}
                            </TableCell>
                            <TableCell sx={{ whiteSpace: "nowrap" }}>
                              {ACCOUNT_KINDS.find((k) => k.value === a.kind)?.label ?? a.kind}
                            </TableCell>
                            <TableCell sx={{ whiteSpace: "nowrap" }}>{a.group ?? "—"}</TableCell>
                            <TableCell sx={{ whiteSpace: "nowrap" }}>
                              {a.billDay ? `${a.billDay} / ${a.dueDay ?? "—"}` : "—"}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Box>
                  {preview.backup.accounts.length > 12 && (
                    <Typography variant="caption" color="text.secondary">
                      …and {preview.backup.accounts.length - 12} more accounts.
                    </Typography>
                  )}
                  {preview.backup.notes.length > 0 && (
                    <Alert severity="info" sx={{ mt: 1.5 }}>
                      <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                        {preview.backup.notes.map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </Box>
                    </Alert>
                  )}
                </Box>
              )}

              {!preview.backup && preview.newAccounts.length > 0 && (
                <Typography variant="body2" color="text.secondary" gutterBottom>
                  <strong>Accounts to create:</strong> {preview.newAccounts.join(", ")}
                </Typography>
              )}
              {!preview.backup && preview.newCategories.length > 0 && (
                <Typography variant="body2" color="text.secondary">
                  <strong>Categories to create:</strong>{" "}
                  {preview.newCategories.slice(0, 15).join(", ")}
                  {preview.newCategories.length > 15 && ` and ${preview.newCategories.length - 15} more`}
                </Typography>
              )}

              <Stack direction="row" spacing={1} sx={{ mt: 2.5 }}>
                <Button variant="contained" onClick={commit} disabled={busy || preview.validRows === 0}>
                  Import {preview.validRows} transactions
                </Button>
                <Button onClick={discard} disabled={busy}>Cancel</Button>
              </Stack>
            </CardContent>
          </Card>

          {preview.problems.length > 0 && (
            <Alert severity="warning">
              <AlertTitle>These rows will be skipped</AlertTitle>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {preview.problems.slice(0, 8).map((row) => (
                  <li key={row.line}>
                    Row {row.line}: {row.problem}
                  </li>
                ))}
                {preview.problems.length > 8 && <li>…and {preview.problems.length - 8} more</li>}
              </Box>
            </Alert>
          )}

          <Card>
            <CardContent sx={{ pb: 0 }}>
              <SectionHeader title="Preview" />
            </CardContent>
            <Box sx={{ overflowX: "auto" }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Account</TableCell>
                    <TableCell>Category</TableCell>
                    <TableCell>Note</TableCell>
                    <TableCell align="right">Amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {preview.sample.slice(0, 25).map((row) => (
                    <TableRow key={row.line}>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{row.occurredOn}</TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        {row.kind === "transfer" ? `${row.account} → ${row.toAccount}` : row.account}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>
                        {row.subcategory ? `${row.category} › ${row.subcategory}` : (row.category ?? "—")}
                      </TableCell>
                      <TableCell>{row.payee ?? ""}</TableCell>
                      <TableCell align="right">
                        <Money
                          value={row.kind === "income" ? row.amount : `-${row.amount}`}
                          colored={row.kind !== "transfer"}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
            <Divider />
            <CardContent>
              <Typography variant="caption" color="text.secondary">
                Showing the first {Math.min(25, preview.sample.length)} of {preview.validRows} rows.
              </Typography>
            </CardContent>
          </Card>
        </>
      )}

      {!preview && !busy && !done && (
        <Card>
          <EmptyState
            icon={<UploadFileIcon />}
            title="Nothing uploaded yet"
            description="Your file is parsed and shown for review before anything is written."
          />
        </Card>
      )}

      <BackupCard onExport={exportCsv} />
    </Stack>
  );
}

/** The way out: the same columns Money Manager writes, so it round-trips. */
function BackupCard({
  onExport,
  onErase,
}: {
  onExport: () => void;
  /** Only offered on this device, where the browser is the only copy. */
  onErase?: () => void;
}) {
  return (
    <Card>
      <CardContent>
        <SectionHeader title="Backup" />
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          <Button startIcon={<DownloadIcon />} onClick={onExport} variant="outlined">
            Export CSV
          </Button>
          {onErase && (
            <Button color="error" variant="outlined" onClick={onErase}>
              Erase local data
            </Button>
          )}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1.5 }}>
          The export uses the same column layout Money Manager does, so it can be
          imported straight back into either app.
        </Typography>
      </CardContent>
    </Card>
  );
}
