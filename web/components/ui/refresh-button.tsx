"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Check, RefreshCw } from "lucide-react";
import { Button } from "./button";
import { cn } from "@/lib/utils";

export interface RefreshButtonProps {
  onRefresh: () => void | Promise<unknown>;
  loading?: boolean;
  label?: string;
  loadingLabel?: string;
  doneLabel?: string;
  iconOnly?: boolean;
  ariaLabel?: string;
  variant?: "default" | "outline" | "secondary" | "ghost";
  size?: "default" | "sm" | "icon" | "icon-sm";
  disabled?: boolean;
  className?: string;
}

/**
 * Animated refresh button with smooth spring spin and brief "Updated" confirmation
 * so even near-instant refreshes provide clear tactile feedback.
 */
export function RefreshButton({
  onRefresh,
  loading = false,
  label = "Refresh",
  loadingLabel = "Refreshing…",
  doneLabel = "Updated",
  iconOnly = false,
  ariaLabel,
  variant = "outline",
  size = iconOnly ? "icon-sm" : "sm",
  disabled = false,
  className,
}: RefreshButtonProps) {
  const [animating, setAnimating] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const [spinCount, setSpinCount] = useState(0);
  const doneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  const isBusy = loading || animating;

  async function handleClick() {
    if (isBusy || disabled) return;
    if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    setJustDone(false);
    setAnimating(true);
    setSpinCount((c) => c + 1);

    const minDelay = new Promise<void>((resolve) => {
      window.setTimeout(resolve, 480);
    });

    try {
      await Promise.all([Promise.resolve(onRefresh()), minDelay]);
      setJustDone(true);
      doneTimerRef.current = window.setTimeout(() => {
        setJustDone(false);
      }, 950);
    } finally {
      setAnimating(false);
    }
  }

  const effectiveVariant = justDone && !isBusy && variant === "default" ? "success" : variant;

  return (
    <Button
      type="button"
      variant={effectiveVariant}
      size={size}
      disabled={disabled || isBusy}
      aria-label={ariaLabel ?? (iconOnly ? label : undefined)}
      onClick={() => void handleClick()}
      className={cn(
        "transition-colors",
        justDone && !isBusy && variant !== "default" && "border-success/50 text-success",
        className,
      )}
    >
      {justDone && !isBusy ? (
        <motion.span
          key="done"
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 24 }}
          className="inline-flex"
        >
          <Check
            className={cn("h-3.5 w-3.5", variant === "default" ? "text-white" : "text-success")}
          />
        </motion.span>
      ) : (
        <motion.span
          key={`spin-${spinCount}`}
          animate={isBusy ? { rotate: 360 } : { rotate: 0 }}
          transition={
            isBusy
              ? { repeat: Infinity, duration: 0.72, ease: "linear" }
              : { duration: 0.2 }
          }
          className="inline-flex"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </motion.span>
      )}
      {!iconOnly && (
        <span>{isBusy ? loadingLabel : justDone ? doneLabel : label}</span>
      )}
    </Button>
  );
}
