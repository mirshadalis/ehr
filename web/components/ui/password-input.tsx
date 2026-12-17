"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion, useAnimate, useReducedMotion } from "framer-motion";
import { Field, fieldClass, fieldId } from "./input";
import { cn } from "@/lib/utils";

export interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "type"> {
  label?: string;
  error?: string;
  hint?: string;
  icon?: React.ReactNode;
}

const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

export function PasswordInput({
  className,
  label,
  error,
  hint,
  id,
  icon,
  disabled,
  ...props
}: PasswordInputProps) {
  const inputId = fieldId(id, label);
  const inputRef = useRef<HTMLInputElement>(null);
  const [textScope, animateText] = useAnimate<HTMLDivElement>();
  const reduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [toggleTick, setToggleTick] = useState(0);

  function handleToggle() {
    if (disabled) return;
    const nextVisible = !visible;
    const el = inputRef.current;
    const wasFocused = typeof document !== "undefined" && document.activeElement === el;
    const start = el?.selectionStart ?? null;
    const end = el?.selectionEnd ?? null;

    setVisible(nextVisible);
    setToggleTick((prev) => prev + 1);

    if (!reduceMotion && textScope.current) {
      void animateText(
        textScope.current,
        {
          opacity: [0.45, 1],
          filter: ["blur(4px)", "blur(0px)"],
          y: [nextVisible ? -2 : 2, 0],
        },
        { duration: 0.28, ease: EASE_OUT_EXPO },
      );
    }

    if (wasFocused && el) {
      requestAnimationFrame(() => {
        el.focus();
        if (start !== null && end !== null) {
          try {
            el.setSelectionRange(start, end);
          } catch {
            // Some browsers ignore selection ranges immediately after type swap
          }
        }
      });
    }
  }

  return (
    <Field id={inputId} label={label} error={error} hint={hint}>
      <div className="relative overflow-hidden rounded-lg">
        {icon && (
          <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-muted-foreground">
            {icon}
          </span>
        )}

        {/* Directional light sweep across the input surface on reveal / hide */}
        <AnimatePresence mode="popLayout">
          {toggleTick > 0 && !reduceMotion && (
            <motion.span
              key={`sweep-${toggleTick}`}
              aria-hidden="true"
              initial={{
                x: visible ? "-105%" : "105%",
                opacity: 0.8,
              }}
              animate={{
                x: visible ? "105%" : "-105%",
                opacity: 0,
              }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.42, ease: EASE_OUT_EXPO }}
              className={cn(
                "pointer-events-none absolute inset-y-0 left-0 z-10 w-2/3",
                visible
                  ? "bg-gradient-to-r from-transparent via-primary/20 to-transparent"
                  : "bg-gradient-to-l from-transparent via-muted-foreground/18 to-transparent",
              )}
            />
          )}
        </AnimatePresence>

        {/* Stable mounted input wrapper animated imperatively via useAnimate (never drops focus) */}
        <div ref={textScope}>
          <input
            ref={inputRef}
            id={inputId}
            type={visible ? "text" : "password"}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            className={cn(
              fieldClass,
              "flex h-9 px-3 py-1 pr-9",
              icon && "pl-9",
              visible ? "tracking-normal" : "tracking-[0.06em]",
              "transition-[letter-spacing,border-color,box-shadow] duration-200",
              error && "border-destructive focus-visible:ring-destructive/30",
              className,
            )}
            {...props}
          />
        </div>

        <motion.button
          type="button"
          disabled={disabled}
          onClick={handleToggle}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          whileHover={reduceMotion ? undefined : { scale: 1.08 }}
          whileTap={reduceMotion ? undefined : { scale: 0.86 }}
          transition={{ type: "spring", stiffness: 500, damping: 26 }}
          className="absolute right-2 top-1/2 z-20 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-40"
        >
          <motion.svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.85}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
            aria-hidden="true"
          >
            {/* Outer eye contour */}
            <motion.path
              d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"
              initial={false}
              animate={{
                scaleY: visible ? 1 : 0.86,
                opacity: visible ? 1 : 0.78,
              }}
              style={{ transformOrigin: "12px 12px" }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 420, damping: 26 }
              }
            />
            {/* Pupil */}
            <motion.circle
              cx={12}
              cy={12}
              r={3}
              initial={false}
              animate={{
                scale: visible ? 1 : 0.5,
                opacity: visible ? 1 : 0.38,
              }}
              style={{ transformOrigin: "12px 12px" }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 440, damping: 24 }
              }
            />
            {/* Knockout halo behind diagonal slash for crisp separation */}
            <motion.path
              d="M3.5 3.5L20.5 20.5"
              stroke="var(--card)"
              strokeWidth={3.6}
              initial={false}
              animate={{
                pathLength: visible ? 0 : 1,
                opacity: visible ? 0 : 1,
              }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.24, ease: EASE_OUT_EXPO }
              }
            />
            {/* Visible slash drawn across eye when password is hidden */}
            <motion.path
              d="M3.5 3.5L20.5 20.5"
              initial={false}
              animate={{
                pathLength: visible ? 0 : 1,
                opacity: visible ? 0 : 1,
              }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.24, ease: EASE_OUT_EXPO }
              }
            />
          </motion.svg>
        </motion.button>
      </div>
    </Field>
  );
}
