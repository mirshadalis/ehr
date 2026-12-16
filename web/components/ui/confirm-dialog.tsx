"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  ShieldAlert,
  X,
} from "lucide-react";
import { Badge } from "./badge";
import { Button } from "./button";
import { cn } from "@/lib/utils";

export type ConfirmTone = "danger" | "warning" | "primary" | "success";

export interface ConfirmDetail {
  label: string;
  value: string;
  mono?: boolean;
}

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  badge?: string;
  details?: ConfirmDetail[];
}

interface ActiveConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null);

function ToneIcon({ tone }: { tone: ConfirmTone }) {
  switch (tone) {
    case "danger":
      return <ShieldAlert className="h-5 w-5" />;
    case "warning":
      return <AlertTriangle className="h-5 w-5" />;
    case "success":
      return <CheckCircle2 className="h-5 w-5" />;
    default:
      return <HelpCircle className="h-5 w-5" />;
  }
}

const TONE_ICON_STYLES: Record<ConfirmTone, string> = {
  danger:
    "bg-[#FEECEC] text-[#EF1E1E] ring-4 ring-[#EF1E1E]/10 dark:bg-[#330A0A] dark:text-[#FF7B7B] dark:ring-[#EF1E1E]/15",
  warning:
    "bg-[#FEF5E7] text-[#C89614] ring-4 ring-[#E2B93B]/15 dark:bg-[#2E2408] dark:text-[#F5CC5C] dark:ring-[#E2B93B]/15",
  success:
    "bg-[#EBF9F1] text-[#27AE60] ring-4 ring-[#27AE60]/10 dark:bg-[#052315] dark:text-[#4ADE80] dark:ring-[#27AE60]/15",
  primary:
    "bg-[#ECEDF7] text-[#2E37A4] ring-4 ring-[#2E37A4]/10 dark:bg-[#090C2A] dark:text-[#98A2FF] dark:ring-[#3538CD]/20",
};

const TONE_BADGE_VARIANT: Record<
  ConfirmTone,
  "destructive" | "warning" | "success" | "default"
> = {
  danger: "destructive",
  warning: "warning",
  success: "success",
  primary: "default",
};

export function ConfirmDialogProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<ActiveConfirm | null>(null);
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  const settle = useCallback((result: boolean) => {
    setActive((prev) => {
      if (prev) prev.resolve(result);
      return null;
    });
  }, []);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      setActive((prev) => {
        if (prev) prev.resolve(false);
        return { ...options, resolve };
      });
    });
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        settle(false);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);

    // Focus cancel by default on destructive actions to prevent accidental Enter deletes
    const focusTimer = window.setTimeout(() => {
      if ((active.tone ?? "primary") === "danger") {
        cancelBtnRef.current?.focus();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 30);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [active, settle]);

  const tone: ConfirmTone = active?.tone ?? "primary";
  const confirmVariant =
    tone === "danger" ? "destructive" : tone === "success" ? "success" : "default";

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <AnimatePresence>
        {active && (
          <motion.div
            key="confirm-dialog-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => settle(false)}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-[#06081F]/70 p-4 backdrop-blur-[2px]"
          >
            <motion.div
              key="confirm-dialog-panel"
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 6 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-card shadow-modal"
            >
              {/* Top tone bar */}
              <div
                className={cn(
                  "h-1 w-full",
                  tone === "danger"
                    ? "bg-[#EF1E1E]"
                    : tone === "warning"
                      ? "bg-[#E2B93B]"
                      : tone === "success"
                        ? "bg-[#27AE60]"
                        : "bg-[#2E37A4]",
                )}
              />

              <div className="p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    <span
                      className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                        TONE_ICON_STYLES[tone],
                      )}
                    >
                      <ToneIcon tone={tone} />
                    </span>
                    <div className="min-w-0">
                      {active.badge && (
                        <Badge variant={TONE_BADGE_VARIANT[tone]} className="mb-1.5">
                          {active.badge}
                        </Badge>
                      )}
                      <h2
                        id={titleId}
                        className="text-base font-bold leading-snug text-foreground"
                      >
                        {active.title}
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close confirmation dialog"
                    onClick={() => settle(false)}
                    className="rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <p
                  id={descId}
                  className="mt-3 text-sm leading-relaxed text-muted-foreground"
                >
                  {active.description}
                </p>

                {active.details && active.details.length > 0 && (
                  <div className="mt-4 space-y-2 rounded-lg border border-border bg-muted/40 p-3 dark:bg-[#090C2A]">
                    {active.details.map((row) => (
                      <div
                        key={row.label}
                        className="flex items-start justify-between gap-3 text-xs"
                      >
                        <span className="shrink-0 font-medium text-muted-foreground">
                          {row.label}
                        </span>
                        <span
                          className={cn(
                            "min-w-0 break-all text-right font-semibold text-foreground",
                            row.mono && "font-mono text-2xs",
                          )}
                        >
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-5 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                  <Button
                    ref={cancelBtnRef}
                    type="button"
                    variant="outline"
                    onClick={() => settle(false)}
                    className="sm:min-w-[96px]"
                  >
                    {active.cancelLabel ?? "Cancel"}
                  </Button>
                  <Button
                    ref={confirmBtnRef}
                    type="button"
                    variant={confirmVariant}
                    onClick={() => settle(true)}
                    className="sm:min-w-[120px]"
                  >
                    {active.confirmLabel ?? "Confirm"}
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used inside <ConfirmDialogProvider>");
  return ctx.confirm;
}
