"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { AnimatedCheckIcon } from "./motion";

export type SuccessEventInput = {
  title: string;
  subtitle?: string;
  badge?: string;
  confetti?: boolean;
  durationMs?: number;
};

type ActiveSuccessEvent = SuccessEventInput & { id: number };

interface SuccessFeedbackContextValue {
  celebrate: (event: SuccessEventInput) => void;
  dismiss: () => void;
}

const SuccessFeedbackContext = createContext<SuccessFeedbackContextValue>({
  celebrate: () => {},
  dismiss: () => {},
});

let feedbackSeq = 0;

export function SuccessFeedbackProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveSuccessEvent | null>(null);
  const timerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setActive(null);
  }, []);

  const celebrate = useCallback((event: SuccessEventInput) => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    feedbackSeq += 1;
    setActive({ ...event, id: feedbackSeq });

    const duration = event.durationMs ?? 2500;
    timerRef.current = window.setTimeout(() => {
      setActive(null);
      timerRef.current = null;
    }, duration);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [dismiss]);

  return (
    <SuccessFeedbackContext.Provider value={{ celebrate, dismiss }}>
      {children}

      <AnimatePresence>
        {active && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed inset-0 z-[80] flex items-start justify-center px-4 pt-16 sm:pt-20"
          >
            <motion.div
              key={active.id}
              initial={{ opacity: 0, scale: 0.92, y: -14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -8 }}
              transition={{ type: "spring", stiffness: 460, damping: 32 }}
              className="pointer-events-auto relative w-full max-w-sm overflow-hidden rounded-lg border border-border bg-card p-5 shadow-modal"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-success"
              />

              <button
                type="button"
                onClick={dismiss}
                aria-label="Dismiss confirmation"
                className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="flex flex-col items-center text-center">
                <div className="relative mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-success/10 text-success">
                  <motion.span
                    initial={{ scale: 0.85, opacity: 0.55 }}
                    animate={{ scale: 1.45, opacity: 0 }}
                    transition={{ duration: 0.85, ease: "easeOut" }}
                    className="pointer-events-none absolute inset-0 rounded-full border-2 border-success/45"
                  />
                  <AnimatedCheckIcon size={40} className="text-success" />
                </div>

                {active.badge && (
                  <span className="mb-1.5 inline-flex items-center rounded border border-success/35 bg-success/10 px-2 py-0.5 text-2xs font-semibold text-success">
                    {active.badge}
                  </span>
                )}

                <h3 className="text-base font-semibold tracking-tight text-foreground">
                  {active.title}
                </h3>

                {active.subtitle && (
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {active.subtitle}
                  </p>
                )}

                <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-muted">
                  <motion.div
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: (active.durationMs ?? 2500) / 1000, ease: "linear" }}
                    style={{ transformOrigin: "left" }}
                    className="h-full w-full rounded-full bg-success"
                  />
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </SuccessFeedbackContext.Provider>
  );
}

export function useSuccessFeedback() {
  return useContext(SuccessFeedbackContext);
}
