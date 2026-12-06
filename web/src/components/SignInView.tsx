"use client";

import { useRouter } from "next/navigation";
import NextLink from "next/link";
import { useState } from "react";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Divider from "@mui/material/Divider";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import SavingsIcon from "@mui/icons-material/Savings";
import PhoneIphoneIcon from "@mui/icons-material/PhoneIphone";

import { useApp } from "@/lib/app-context";
import { captureEvent, markSignedIn } from "@/lib/posthog";
import { readViewPrefs } from "@/lib/view-prefs";

export function SignInView() {
  const { signIn, setMode } = useApp();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email.trim(), password);
      captureEvent("login_completed");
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
            <Typography variant="h1">PocketFlow</Typography>
            <Typography variant="body2" color="text.secondary">
              Sign in to reach your data on any device.
            </Typography>
          </Stack>

          <Stack component="form" spacing={2} onSubmit={submit}>
            <TextField
              className="ph-no-capture"
              label="Email" type="email" value={email} autoComplete="email"
              onChange={(e) => setEmail(e.target.value)} required autoFocus
            />
            <TextField
              label="Password" type="password" value={password} autoComplete="current-password"
              onChange={(e) => setPassword(e.target.value)} required
            />
            {error && <Alert severity="error" className="ph-no-capture">{error}</Alert>}
            <Button type="submit" variant="contained" size="large" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </Stack>

          <Typography variant="body2" sx={{ mt: 2, textAlign: "center" }}>
            New here? <Link component={NextLink} href="/sign-up">Create an account</Link>
          </Typography>

          <Divider sx={{ my: 2.5 }}>or</Divider>

          <Button
            fullWidth
            variant="outlined"
            startIcon={<PhoneIphoneIcon />}
            onClick={() => {
              setMode("local");
              router.replace(readViewPrefs().startScreen);
            }}
          >
            Use without an account
          </Button>
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1, textAlign: "center" }}>
            Everything stays in this browser. You can move it to an account later.
          </Typography>
        </CardContent>
      </Card>
    </Box>
  );
}
