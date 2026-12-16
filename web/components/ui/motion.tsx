"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

export function MotionFade({
  children,
  className,
  delay = 0,
  y = 10,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  y?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, delay, ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionStagger({
  children,
  className,
  stagger = 0.055,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
}) {
  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: stagger,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionItem({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 12 },
        visible: {
          opacity: 1,
          y: 0,
          transition: { duration: 0.34, ease: EASE_OUT },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

const SILKY_CHECK_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function AnimatedCheckIcon({
  size = 56,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <motion.circle
        cx="32"
        cy="32"
        r="27"
        fill="currentColor"
        initial={{ fillOpacity: 0 }}
        animate={{ fillOpacity: 0.1 }}
        transition={{ duration: 0.4, ease: SILKY_CHECK_EASE }}
      />
      <motion.circle
        cx="32"
        cy="32"
        r="27"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        transform="rotate(-90 32 32)"
        initial={{ pathLength: 0, opacity: 0.35 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.42, ease: SILKY_CHECK_EASE }}
      />
      <motion.path
        d="M20.5 32.8 L28.2 40.5 L44.2 24.0"
        stroke="currentColor"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{
          pathLength: { duration: 0.38, delay: 0.18, ease: SILKY_CHECK_EASE },
          opacity: { duration: 0.12, delay: 0.16 },
        }}
      />
    </motion.svg>
  );
}
