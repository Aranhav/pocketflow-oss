"use client";

import { useRouter } from "next/navigation";
import NextLink from "next/link";
import { useRef, useState } from "react";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import SavingsIcon from "@mui/icons-material/Savings";

import { useApp } from "@/lib/app-context";
import { captureEvent, markSignedIn } from "@/lib/posthog";
import { readViewPrefs } from "@/lib/view-prefs";

export function SignUpView() {
  const { signUp } = useApp();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    setBusy(true);
    try {
      await signUp(email.trim(), password, name.trim());
      captureEvent("signup_completed");
      markSignedIn();
      router.replace(readViewPrefs().startScreen);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ display: "grid", placeItems: "center", minHeight: "100dvh", p: 2 }}>
      <Card sx={{ width: "100%", maxWidth: 400 }}>
        <CardContent sx={{ p: 3 }}>
          <Stack spacing={1} sx={{ alignItems: "center", mb: 3 }}>
            <Avatar sx={{ bgcolor: "primary.main", width: 52, height: 52 }}>
              <SavingsIcon />
            </Avatar>
            <Typography variant="h1">Create your account</Typography>
          </Stack>

          <Stack
            component="form"
            spacing={2}
            onSubmit={submit}
            // Input bubbles in React, so this fires on the first real keystroke or paste in
            // any field, once. Not on focus: the Name field is autoFocus.
            onInput={() => {
              if (started.current) return;
              started.current = true;
              captureEvent("signup_started");
            }}
          >
            <TextField
              className="ph-no-capture"
              label="Name" value={name} autoComplete="name"
              onChange={(e) => setName(e.target.value)} required autoFocus
            />
            <TextField
              className="ph-no-capture"
              label="Email" type="email" value={email} autoComplete="email"
              onChange={(e) => setEmail(e.target.value)} required
            />
            <TextField
              label="Password" type="password" value={password} autoComplete="new-password"
              onChange={(e) => setPassword(e.target.value)} required
              helperText="At least 8 characters."
            />
            {error && <Alert severity="error" className="ph-no-capture">{error}</Alert>}
            <Button type="submit" variant="contained" size="large" disabled={busy}>
              {busy ? "Creating…" : "Create account"}
            </Button>
          </Stack>

          <Typography variant="body2" sx={{ mt: 2, textAlign: "center" }}>
            Already have one? <Link component={NextLink} href="/sign-in">Sign in</Link>
          </Typography>
        </CardContent>
      </Card>
    </Box>
  );
}
