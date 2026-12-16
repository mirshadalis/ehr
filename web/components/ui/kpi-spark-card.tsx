"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { motion, useMotionTemplate, useMotionValue, useReducedMotion } from "framer-motion";
import { Area, AreaChart, Bar, BarChart, ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";

type KpiTone = "primary" | "danger" | "cyan" | "success";

const TONE_MAP: Record<
  KpiTone,
  {
    iconBg: string;
    wash: string;
    sparkColor: string;
    glow: string;
  }
> = {
  primary: {
    iconBg: "bg-[#2E37A4] text-white",
    wash: "from-[#2E37A4]/[0.06] to-transparent",
    sparkColor: "#2E37A4",
    glow: "rgb(46 55 164 / 0.13)",
  },
  danger: {
    iconBg: "bg-[#EF1E1E] text-white",
    wash: "from-[#F36C3D]/[0.07] to-transparent",
    sparkColor: "#F36C3D",
    glow: "rgb(239 30 30 / 0.12)",
  },
  cyan: {
    iconBg: "bg-[#06AED4] text-white",
    wash: "from-[#06AED4]/[0.07] to-transparent",
    sparkColor: "#06AED4",
    glow: "rgb(6 174 212 / 0.14)",
  },
  success: {
    iconBg: "bg-[#27AE60] text-white",
    wash: "from-[#0E9384]/[0.07] to-transparent",
    sparkColor: "#0E9384",
    glow: "rgb(14 147 132 / 0.14)",
  },
};

export interface PreclinicKpiCardProps {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  tone?: KpiTone;
  trend?: string;
  trendNegative?: boolean;
  periodLabel?: string;
  sparkType?: "bar" | "area";
  sparkData?: number[];
  footerNote?: string;
  className?: string;
}

export function PreclinicKpiCard({
  label,
  value,
  icon,
  tone = "primary",
  trend,
  trendNegative = false,
  periodLabel,
  sparkType = "bar",
  sparkData,
  footerNote,
  className,
}: PreclinicKpiCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const mouseX = useMotionValue(-200);
  const mouseY = useMotionValue(-200);
  const [hovered, setHovered] = useState(false);

  const styles = TONE_MAP[tone];
  const hasSpark = Array.isArray(sparkData) && sparkData.length >= 2;
  const points = hasSpark ? sparkData.map((v, idx) => ({ idx, v })) : [];
  const gradId = `spark-${tone}-${label.replace(/[^a-z0-9]/gi, "").toLowerCase()}`;
  const spotlight = useMotionTemplate`radial-gradient(220px circle at ${mouseX}px ${mouseY}px, ${styles.glow}, transparent 72%)`;

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    if (prefersReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left);
    mouseY.set(e.clientY - rect.top);
  }

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        "group relative overflow-hidden rounded-[6px] border border-border bg-card p-4 shadow-card transition-all duration-250 ease-out hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-dropdown",
        className,
      )}
    >
      {/* Subtle diagonal corner tint wash */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -left-8 -top-8 h-28 w-28 rotate-12 rounded-2xl bg-gradient-to-br dark:opacity-60",
          styles.wash,
        )}
      />

      {/* Pointer-tracking luminescence */}
      {!prefersReducedMotion && (
        <motion.div
          aria-hidden="true"
          style={{ background: spotlight }}
          className={cn(
            "pointer-events-none absolute inset-0 transition-opacity duration-300",
            hovered ? "opacity-100" : "opacity-0",
          )}
        />
      )}

      <div className="relative flex items-start justify-between gap-2">
        <span
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-full shadow-xs transition-transform duration-200 group-hover:scale-105",
            styles.iconBg,
          )}
        >
          {icon}
        </span>

        {trend && (
          <div className="text-right">
            <span
              className={cn(
                "inline-flex items-center rounded-[4px] px-1.5 py-0.5 text-[11px] font-bold leading-tight text-white",
                trendNegative ? "bg-[#EF1E1E]" : "bg-[#27AE60]",
              )}
            >
              {trend}
            </span>
            {periodLabel && (
              <p className="mt-1 text-[12px] text-[#6C7688] dark:text-[#6C7688]">{periodLabel}</p>
            )}
          </div>
        )}
      </div>

      <div className="relative mt-4 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-muted-foreground">{label}</p>
          <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-tight text-[#0A1B39] dark:text-[#BCC7E1] tabular-nums">
            {value}
          </div>
          {footerNote && (
            <p className="mt-1 truncate text-[11px] text-muted-foreground">{footerNote}</p>
          )}
        </div>

        {hasSpark && (
          <div className="h-11 w-[86px] shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              {sparkType === "bar" ? (
                <BarChart data={points} barCategoryGap={2}>
                  <Bar
                    dataKey="v"
                    fill={styles.sparkColor}
                    radius={[2, 2, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              ) : (
                <AreaChart data={points} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={styles.sparkColor} stopOpacity={0.3} />
                      <stop offset="95%" stopColor={styles.sparkColor} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="v"
                    stroke={styles.sparkColor}
                    strokeWidth={2}
                    fill={`url(#${gradId})`}
                    isAnimationActive={false}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
