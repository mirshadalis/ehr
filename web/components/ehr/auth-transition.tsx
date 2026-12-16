"use client";

import { AnimatePresence, motion } from "framer-motion";
import { LogoMark } from "@/components/ui/logo";

export interface AuthTransitionState {
  active: boolean;
  stage: "authenticating" | "ready";
  userName?: string;
  destinationLabel: string;
}

const SILKY_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
const SMOOTH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function AuthTransitionOverlay({ state }: { state: AuthTransitionState | null }) {
  const isReady = state?.stage === "ready";

  return (
    <AnimatePresence>
      {state?.active && (
        <motion.div
          key="auth-transition-veil"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: SMOOTH_EASE }}
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-[#06081F]/88 p-6 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ duration: 0.32, ease: SILKY_EASE }}
            className="relative w-full max-w-[340px] overflow-hidden rounded-2xl border border-[#202A36] bg-[#03041A] px-7 py-8 text-center shadow-modal"
          >
            {/* Ambient radial glow that softly shifts indigo -> emerald */}
            <motion.div
              aria-hidden="true"
              animate={{
                backgroundColor: isReady ? "rgba(39, 174, 96, 0.22)" : "rgba(46, 55, 164, 0.28)",
              }}
              transition={{ duration: 0.5, ease: SMOOTH_EASE }}
              className="pointer-events-none absolute -top-16 left-1/2 h-44 w-44 -translate-x-1/2 rounded-full blur-3xl"
            />

            <div className="relative flex justify-center">
              <LogoMark />
            </div>

            {/* Unified 68x68 SVG Stage: Smooth Orbital Arc -> Continuous Checkmark Draw */}
            <div className="relative mx-auto mt-7 flex h-[72px] w-[72px] items-center justify-center">
              {/* Gentle emerald expansion ripple once verified */}
              {isReady && (
                <motion.span
                  aria-hidden="true"
                  initial={{ scale: 0.88, opacity: 0.5 }}
                  animate={{ scale: 1.5, opacity: 0 }}
                  transition={{ duration: 0.78, ease: SILKY_EASE }}
                  className="pointer-events-none absolute inset-1 rounded-full border border-[#27AE60]/60"
                />
              )}

              <svg
                width="72"
                height="72"
                viewBox="0 0 72 72"
                fill="none"
                aria-hidden="true"
                className="overflow-visible"
              >
                <defs>
                  <linearGradient id="auth-arc-grad" x1="0" y1="0" x2="72" y2="72" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stopColor="#00D3C7" />
                    <stop offset="100%" stopColor="#2E37A4" />
                  </linearGradient>
                </defs>

                {/* Base subtle track */}
                <circle
                  cx="36"
                  cy="36"
                  r="30"
                  stroke="#182036"
                  strokeWidth="3"
                />

                {/* Phase 1: Smooth rotating orbital arc */}
                <motion.g
                  style={{ originX: "36px", originY: "36px" }}
                  animate={
                    isReady
                      ? { opacity: 0, scale: 0.94 }
                      : { opacity: 1, rotate: 360 }
                  }
                  transition={
                    isReady
                      ? { duration: 0.2, ease: SMOOTH_EASE }
                      : { rotate: { repeat: Infinity, duration: 0.95, ease: "linear" } }
                  }
                >
                  <circle
                    cx="36"
                    cy="36"
                    r="30"
                    stroke="url(#auth-arc-grad)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeDasharray="62 130"
                  />
                </motion.g>

                {/* Phase 2: Continuous emerald circle fill + 360deg stroke draw + silky check draw */}
                {isReady && (
                  <>
                    <motion.circle
                      cx="36"
                      cy="36"
                      r="30"
                      fill="#27AE60"
                      initial={{ fillOpacity: 0 }}
                      animate={{ fillOpacity: 0.14 }}
                      transition={{ duration: 0.42, ease: SILKY_EASE }}
                    />
                    <motion.circle
                      cx="36"
                      cy="36"
                      r="30"
                      stroke="#27AE60"
                      strokeWidth="3.2"
                      strokeLinecap="round"
                      transform="rotate(-90 36 36)"
                      initial={{ pathLength: 0, opacity: 0.4 }}
                      animate={{ pathLength: 1, opacity: 1 }}
                      transition={{ duration: 0.4, ease: SILKY_EASE }}
                    />
                    <motion.path
                      d="M23.5 36.8 L32.0 45.0 L49.0 27.5"
                      stroke="#34D399"
                      strokeWidth="3.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      initial={{ pathLength: 0, opacity: 0 }}
                      animate={{ pathLength: 1, opacity: 1 }}
                      transition={{
                        pathLength: { duration: 0.38, delay: 0.16, ease: SILKY_EASE },
                        opacity: { duration: 0.12, delay: 0.14 },
                      }}
                    />
                  </>
                )}
              </svg>
            </div>

            {/* Smooth crossfading copy */}
            <div className="relative mt-5 min-h-[46px]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={state.stage}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -5 }}
                  transition={{ duration: 0.22, ease: SMOOTH_EASE }}
                >
                  <p className="text-[15px] font-bold tracking-tight text-[#E2EEFF]">
                    {isReady
                      ? state.userName
                        ? `Welcome back, ${state.userName}`
                        : "Signed in"
                      : "Signing in…"}
                  </p>
                  <p className="mt-1 text-xs text-[#9FACBF]">
                    {isReady ? state.destinationLabel : "Verifying session"}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Slim silky progress bar */}
            <div className="relative mt-5 h-1 w-full overflow-hidden rounded-full bg-[#090C2A]">
              <motion.div
                initial={{ scaleX: 0.08 }}
                animate={{ scaleX: isReady ? 1 : 0.62 }}
                transition={{ duration: isReady ? 0.55 : 0.45, ease: SILKY_EASE }}
                style={{ transformOrigin: "left" }}
                className="h-full w-full rounded-full bg-gradient-to-r from-[#2E37A4] via-[#06AED4] to-[#27AE60]"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
