"use client";

import { useState } from "react";
import Alert from "@mui/material/Alert";
import AlertTitle from "@mui/material/AlertTitle";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import ListItem from "@mui/material/ListItem";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Avatar from "@mui/material/Avatar";
import GroupsIcon from "@mui/icons-material/Groups";
import MoreVertIcon from "@mui/icons-material/MoreVert";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";

import { useApp } from "@/lib/app-context";
import {
  useCreateHousehold, useHousehold, useInviteToHousehold, useJoinHousehold,
  useLeaveHousehold, useRemoveMember, useSetMemberRole,
} from "@/hooks/queries";
import type { HouseholdMember, HouseholdRole } from "@/lib/types";
import { EmptyState, SectionHeader } from "@/components/ui";
import { useToast } from "@/components/Toast";

const ROLE_LABEL: Record<HouseholdRole, string> = {
  owner: "Owner",
  adult: "Adult",
  child: "Child",
};

const ROLE_HINT: Record<HouseholdRole, string> = {
  owner: "Sees everyone, and manages the household",
  adult: "Sees everyone's spending",
  child: "Sees only their own spending",
};

/**
 * The household screen, now a section of Settings rather than a destination.
 *
 * Sharing a ledger is something you set up once and then forget about, which
 * made a permanent slot in the navigation an odd price to pay for it.
 */
export function HouseholdSection() {
  const { mode, session } = useApp();
  const { data, isLoading } = useHousehold();
  const create = useCreateHousehold();
  const invite = useInviteToHousehold();
  const join = useJoinHousehold();
  const leave = useLeaveHousehold();
  const setRole = useSetMemberRole();
  const removeMember = useRemoveMember();
  const toast = useToast();

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [inviteRole, setInviteRole] = useState<HouseholdRole>("child");
  const [issued, setIssued] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ el: HTMLElement; member: HouseholdMember } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const household = data?.household ?? null;

  const run = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      toast.show(message, "success");
    } catch (e) {
      toast.show((e as Error).message, "error");
    }
  };

  if (mode === "local") {
    return (
      <Alert severity="info">
        <AlertTitle>Households need a cloud account</AlertTitle>
        Device mode keeps one private ledger on this device, so there is nobody to
        share it with. Switch to cloud above to set up a household.
      </Alert>
    );
  }

  if (isLoading) return null;

  if (!household) {
    return (
      <Stack spacing={2}>
        <Alert severity="info" variant="outlined">
          A household lets a family see a combined picture. Nothing changes about
          your own account: your dashboard, budgets and reports stay exactly as they
          are, and a combined view only appears if you have permission to see one.
        </Alert>

        <Card>
          <CardContent>
            <SectionHeader title="Start a household" />
            <Stack spacing={2}>
              <TextField
                label="Household name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="The Singhs"
              />
              <Box>
                <Button
                  variant="contained"
                  disabled={!name.trim() || create.isPending}
                  onClick={() => run(() => create.mutateAsync(name.trim()), "Household created")}
                >
                  Create
                </Button>
              </Box>
              <Typography variant="caption" color="text.secondary">
                You become the owner and can invite others. As owner you see
                everyone&apos;s spending; you can never edit it.
              </Typography>
            </Stack>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <SectionHeader title="Join one" />
            <Stack spacing={2}>
              <TextField
                label="Invite code"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                slotProps={{ htmlInput: { maxLength: 8, style: { letterSpacing: 4 } } }}
                placeholder="ABCD2345"
              />
              <Box>
                <Button
                  variant="outlined"
                  disabled={code.trim().length < 4 || join.isPending}
                  onClick={() => run(() => join.mutateAsync(code.trim()), "You joined the household")}
                >
                  Join
                </Button>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      </Stack>
    );
  }

  return (
    <Stack spacing={2}>
      <Card>
        <CardContent>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
            <Avatar sx={{ bgcolor: "primary.main" }}><GroupsIcon /></Avatar>
            <Stack sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="h2" noWrap>{household.name}</Typography>
              <Typography variant="caption" color="text.secondary">
                You are {ROLE_LABEL[household.role].toLowerCase()} ·{" "}
                {ROLE_HINT[household.role].toLowerCase()}
              </Typography>
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Alert severity="success" variant="outlined">
        Everyone keeps their own accounts, budgets and categories.
        {household.canViewAll
          ? " You can switch between “Just me” and the combined view on the home and activity screens."
          : " Only your own spending is visible to you."}{" "}
        Nobody can edit anyone else&apos;s transactions — not even the owner.
      </Alert>

      <Card>
        <CardContent sx={{ pb: 0 }}>
          <SectionHeader title={`Members (${household.members.length})`} />
        </CardContent>
        {household.members.map((m) => (
          <Box key={m.userId}>
            <ListItem
              sx={{ px: 2, py: 1.5, gap: 1.5 }}
              secondaryAction={
                household.canManage && m.userId !== session?.user.id ? (
                  <IconButton
                    aria-label={`Options for ${m.name}`}
                    onClick={(e) => setMenu({ el: e.currentTarget, member: m })}
                  >
                    <MoreVertIcon />
                  </IconButton>
                ) : null
              }
            >
              <Avatar sx={{ width: 36, height: 36 }}>{m.name.slice(0, 1).toUpperCase()}</Avatar>
              <Stack sx={{ flex: 1, minWidth: 0, pr: 5 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                  <Typography noWrap sx={{ fontWeight: 600 }}>{m.name}</Typography>
                  {m.userId === session?.user.id && <Chip size="small" label="You" />}
                  <Chip size="small" variant="outlined" label={ROLE_LABEL[m.role]} />
                </Stack>
                <Typography variant="caption" color="text.secondary" noWrap>
                  {ROLE_HINT[m.role]}
                </Typography>
              </Stack>
            </ListItem>
            <Divider />
          </Box>
        ))}
      </Card>

      {household.canManage && (
        <Card>
          <CardContent>
            <SectionHeader title="Invite someone" />
            <Stack spacing={2}>
              <TextField
                select label="They should be able to" value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as HouseholdRole)}
              >
                <MenuItem value="child">See only their own spending</MenuItem>
                <MenuItem value="adult">See everyone&apos;s spending</MenuItem>
              </TextField>
              <Box>
                <Button
                  variant="contained"
                  disabled={invite.isPending}
                  onClick={async () => {
                    try {
                      const r = await invite.mutateAsync(inviteRole);
                      setIssued(r.code);
                    } catch (e) {
                      toast.show((e as Error).message, "error");
                    }
                  }}
                >
                  Create invite code
                </Button>
              </Box>
              {issued && (
                <Alert
                  severity="success"
                  action={
                    <IconButton
                      aria-label="Copy code"
                      onClick={() => {
                        void navigator.clipboard?.writeText(issued);
                        toast.show("Code copied", "success");
                      }}
                    >
                      <ContentCopyIcon fontSize="small" />
                    </IconButton>
                  }
                >
                  <AlertTitle sx={{ letterSpacing: 4, fontWeight: 700 }}>{issued}</AlertTitle>
                  Valid for 7 days, and usable once.
                </Alert>
              )}
            </Stack>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent>
          <SectionHeader title="Leave" />
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Your accounts and transactions stay with you. You simply stop sharing.
          </Typography>
          <Button color="error" variant="outlined" onClick={() => setConfirmLeave(true)}>
            Leave household
          </Button>
        </CardContent>
      </Card>

      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        {(["owner", "adult", "child"] as HouseholdRole[])
          .filter((r) => r !== menu?.member.role)
          .map((r) => (
            <MenuItem
              key={r}
              onClick={() => {
                const userId = menu!.member.userId;
                setMenu(null);
                void run(
                  () => setRole.mutateAsync({ userId, role: r }),
                  `Now ${ROLE_LABEL[r].toLowerCase()}`,
                );
              }}
            >
              Make {ROLE_LABEL[r].toLowerCase()}
            </MenuItem>
          ))}
        <Divider />
        <MenuItem
          onClick={() => {
            const userId = menu!.member.userId;
            setMenu(null);
            void run(() => removeMember.mutateAsync(userId), "Member removed");
          }}
        >
          Remove from household
        </MenuItem>
      </Menu>

      <Dialog open={confirmLeave} onClose={() => setConfirmLeave(false)} fullWidth maxWidth="xs">
        <DialogTitle>Leave {household.name}?</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2">
            Your own data is untouched — every account, transaction and budget stays
            exactly where it is. You will just stop appearing in the combined view.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 2 }}>
          <Button onClick={() => setConfirmLeave(false)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            onClick={async () => {
              setConfirmLeave(false);
              await run(() => leave.mutateAsync(), "You left the household");
            }}
          >
            Leave
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
