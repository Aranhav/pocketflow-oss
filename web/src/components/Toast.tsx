"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Snackbar from "@mui/material/Snackbar";

type Severity = "success" | "error" | "info" | "warning";

interface ToastValue {
  show(message: string, severity?: Severity): void;
}

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<{ message: string; severity: Severity } | null>(null);

  const show = useCallback((message: string, severity: Severity = "info") => {
    setQueue({ message, severity });
  }, []);

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Snackbar
        open={!!queue}
        autoHideDuration={queue?.severity === "error" ? 6000 : 3200}
        onClose={() => setQueue(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        // Clear of the bottom navigation on phones.
        sx={{ bottom: { xs: "calc(72px + env(safe-area-inset-bottom))", sm: 24 } }}
      >
        <Alert
          onClose={() => setQueue(null)}
          severity={queue?.severity ?? "info"}
          variant="filled"
          sx={{ width: "100%", borderRadius: 2 }}
        >
          {queue?.message}
        </Alert>
      </Snackbar>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
