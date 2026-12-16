"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatEther } from "viem";
import type { Address } from "viem";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Coins,
  Percent,
  Stethoscope,
  TrendingUp,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { AddressChip } from "@/components/ehr/tx-badge";
import {
  AnimatedCounter,
  Avatar,
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  KpiMetricCard,
  MotionFade,
  RefreshButton,
} from "@/components/ui";
import type { Appointment } from "@/lib/ehr/appointment-wallet";
import { findDemoPatient } from "@/lib/ehr/clinical-types";
import type { DoctorInsightsResponse } from "@/lib/ehr/insights-types";
import { axisTick, tooltipProps } from "@/lib/chart-theme";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

type LivePatientProfile = {
  wallet: Address;
  name: string | null;
  recordCount: number;
  confirmedCount: number;
  lastRecordAt: string | null;
};

function statusBadgeVariant(
  status: string,
): "success" | "info" | "warning" | "destructive" | "secondary" {
  switch (status) {
    case "BOOKED":
      return "info";
    case "COMPLETED":
    case "CLAIMED":
      return "success";
    case "DISPUTED":
      return "destructive";
    case "CANCELLED":
      return "secondary";
    default:
      return "warning";
  }
}

export function DoctorDashboardSection() {
  const {
    isDemo,
    ownerClient,
    appointmentWallet,
    requestJson,
    canWriteChain,
    sessionVersion,
  } = useEhr();

  const [patients, setPatients] = useState<Address[] | null>(null);
  const [liveProfiles, setLiveProfiles] = useState<Record<string, LivePatientProfile>>({});
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [insights, setInsights] = useState<DoctorInsightsResponse | null>(null);
  const [fee, setFee] = useState<{ amountWei: bigint; configured: boolean } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;

    requestJson<DoctorInsightsResponse>("/doctor/insights")
      .then((data) => {
        if (!cancelled) setInsights(data);
      })
      .catch(() => {
        if (!cancelled) setInsights(null);
      });

    if (ownerClient) {
      if (isDemo) {
        ownerClient
          .patients()
          .then((page) => {
            if (!cancelled) setPatients(page.patients);
          })
          .catch(() => {
            if (!cancelled) setPatients([]);
          });
      } else {
        requestJson<{ patients: LivePatientProfile[]; nextCursor: Address | null }>(
          "/doctor/patients/profiles",
        )
          .then((page) => {
            if (cancelled) return;
            setPatients(page.patients.map((p) => p.wallet));
            const map: Record<string, LivePatientProfile> = {};
            for (const p of page.patients) map[p.wallet.toLowerCase()] = p;
            setLiveProfiles(map);
          })
          .catch(() =>
            ownerClient
              .patients()
              .then((page) => {
                if (!cancelled) setPatients(page.patients);
              })
              .catch(() => {
                if (!cancelled) setPatients([]);
              }),
          );
      }
    }

    if (appointmentWallet) {
      appointmentWallet
        .appointments()
        .then((list) => {
          if (!cancelled) setAppointments(list);
        })
        .catch(() => {
          if (!cancelled) setAppointments([]);
        });

      if (canWriteChain) {
        appointmentWallet
          .getFee()
          .then((res) => {
            if (!cancelled) setFee(res);
          })
          .catch(() => {
            if (!cancelled) setFee(null);
          });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [isDemo, ownerClient, appointmentWallet, requestJson, canWriteChain, sessionVersion, refreshTick]);

  const upcomingBookings = useMemo(
    () =>
      (appointments ?? [])
        .filter((a) => a.status === "BOOKED")
        .sort((a, b) => Number(a.slotStart) - Number(b.slotStart)),
    [appointments],
  );

  const nextUpcoming = upcomingBookings[0] ?? null;

  const totals = useMemo(() => {
    if (insights) return insights.totals;
    const list = appointments ?? [];
    const booked = list.filter((a) => a.status === "BOOKED").length;
    const completed = list.filter((a) => a.status === "COMPLETED" || a.status === "CLAIMED").length;
    const cancelled = list.filter((a) => a.status === "CANCELLED").length;
    const disputed = list.filter((a) => a.status === "DISPUTED").length;
    const settledWei = list
      .filter((a) => a.status === "COMPLETED" || a.status === "CLAIMED")
      .reduce((acc, a) => acc + BigInt(a.amountWei || "0"), BigInt(0));
    const uniquePatients = new Set(list.map((a) => a.patient.toLowerCase())).size;
    return {
      totalAppointments: list.length,
      booked,
      completed,
      claimed: 0,
      cancelled,
      disputed,
      openSlots: 0,
      uniquePatients,
      settledWei: settledWei.toString(),
      feeWei: fee?.configured ? fee.amountWei.toString() : null,
      completionRate: list.length > 0 ? Math.round((completed / list.length) * 100) : 0,
    };
  }, [insights, appointments, fee]);

  const feeDisplay = useMemo(() => {
    const rawWei = fee?.configured ? fee.amountWei : totals.feeWei ? BigInt(totals.feeWei) : null;
    if (rawWei === null) return "Not set";
    if (rawWei === BigInt(0)) return "0 ETH";
    return `${formatEther(rawWei)} ETH`;
  }, [fee, totals.feeWei]);

  const settledEth = useMemo(
    () => Number(formatEther(BigInt(totals.settledWei || "0"))).toFixed(3),
    [totals.settledWei],
  );

  const monthlyTrend = useMemo(() => insights?.monthlyTrend ?? [], [insights]);
  const totalSpark = useMemo(() => monthlyTrend.map((m) => m.total), [monthlyTrend]);
  const completedSpark = useMemo(() => monthlyTrend.map((m) => m.completed), [monthlyTrend]);

  const statusSlices = useMemo(
    () => [
      { name: "Completed", value: totals.completed, color: "#27AE60" },
      { name: "Booked", value: totals.booked, color: "#2F80ED" },
      { name: "Cancelled", value: totals.cancelled, color: "#9DA4B0" },
      { name: "Disputed", value: totals.disputed, color: "#EF1E1E" },
    ],
    [totals],
  );

  const nonZeroStatusSlices = useMemo(
    () => statusSlices.filter((s) => s.value > 0),
    [statusSlices],
  );

  const resolvePatientName = (wallet: string) => {
    const demoInfo = isDemo ? findDemoPatient(wallet) : undefined;
    const live = !isDemo ? liveProfiles[wallet.toLowerCase()] : undefined;
    return demoInfo?.name ?? live?.name ?? shortAddress(wallet, 5);
  };

  return (
    <MotionFade className="space-y-5">
      <PageHeader
        title="Doctor Dashboard"
        actions={
          <>
            <RefreshButton onRefresh={() => setRefreshTick((t) => t + 1)} />
            <Link href="/appointments?view=calendar" className={buttonVariants({ size: "sm" })}>
              <CalendarDays className="h-3.5 w-3.5" />
              Appointment Calendar
            </Link>
            <Link href="/appointments?view=list" className={buttonVariants({ size: "sm", variant: "outline" })}>
              <CalendarPlus className="h-3.5 w-3.5" />
              Schedule Availability
            </Link>
            <Link href="/doctor/analytics" className={buttonVariants({ size: "sm", variant: "outline" })}>
              <BarChart3 className="h-3.5 w-3.5" />
              Patient Analytics
            </Link>
          </>
        }
      />

      {/* Row 1 — Top 4 KPI Cards with Real Monthly Sparklines */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Total Appointments"
          value={appointments === null && insights === null ? "—" : <AnimatedCounter value={totals.totalAppointments} />}
          icon={<CalendarClock className="h-4 w-4" />}
          tone="primary"
          trend={`${totals.completionRate}% done`}
          periodLabel="6-month trend"
          sparkType="bar"
          sparkData={totalSpark.length >= 2 ? totalSpark : undefined}
        />
        <KpiMetricCard
          label="Upcoming Visits"
          value={appointments === null && insights === null ? "—" : <AnimatedCounter value={totals.booked} />}
          icon={<Clock className="h-4 w-4" />}
          tone="cyan"
          trend={`${totals.openSlots} open`}
          footerNote="Active 30-min escrow slots"
        />
        <KpiMetricCard
          label="Completed Visits"
          value={appointments === null && insights === null ? "—" : <AnimatedCounter value={totals.completed} />}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
          trend={`${settledEth} ETH`}
          periodLabel="settled escrow"
          sparkType="area"
          sparkData={completedSpark.length >= 2 ? completedSpark : undefined}
        />
        <KpiMetricCard
          label="Cancelled / Disputed"
          value={
            appointments === null && insights === null ? (
              "—"
            ) : (
              <AnimatedCounter value={totals.cancelled + totals.disputed} />
            )
          }
          icon={<XCircle className="h-4 w-4" />}
          tone="danger"
          trend={totals.disputed > 0 ? `${totals.disputed} disputed` : "0 disputes"}
          trendNegative={totals.disputed > 0}
          footerNote={`${totals.cancelled} cancelled`}
        />
      </div>

      {/* Row 2 — 6-Metric Compact Insight Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {
            label: "Granted Patients",
            value: patients === null ? "—" : String(patients.length),
            icon: Users,
            tone: "bg-[#2E37A4] text-white",
          },
          {
            label: "Booked Patients",
            value: String(totals.uniquePatients),
            icon: UserCheck,
            tone: "bg-[#06AED4] text-white",
          },
          {
            label: "Open Slots",
            value: String(totals.openSlots),
            icon: CalendarPlus,
            tone: "bg-[#27AE60] text-white",
          },
          {
            label: "Consultation Fee",
            value: feeDisplay,
            icon: Coins,
            tone: "bg-[#F36C3D] text-white",
          },
          {
            label: "Settled Revenue",
            value: `${settledEth} ETH`,
            icon: TrendingUp,
            tone: "bg-[#2F80ED] text-white",
          },
          {
            label: "Completion Rate",
            value: `${totals.completionRate}%`,
            icon: Percent,
            tone: "bg-[#0E9384] text-white",
          },
        ].map((metric) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.label}
              className="flex items-center gap-2.5 rounded-[6px] border border-border bg-card p-3 shadow-card"
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px]",
                  metric.tone,
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[11px] text-muted-foreground">{metric.label}</p>
                <p className="truncate text-sm font-bold text-foreground tabular-nums">
                  {metric.value}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Row 3 — 8/4 Split: Appointments Combo Chart + Next Upcoming Appointment Highlight */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="min-w-0 overflow-hidden lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Appointments Overview</CardTitle>
              <CardDescription>Total vs. completed consultations over the past 6 months</CardDescription>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2E37A4]" />
                Total
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#00D3C7]" />
                Completed
              </span>
            </div>
          </CardHeader>
          <CardContent className="h-72">
            {monthlyTrend.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                Publish slots and receive bookings to populate monthly trends.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={monthlyTrend} barSize={24}>
                  <defs>
                    <linearGradient id="doctor-completed-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00D3C7" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#00D3C7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="month" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip {...tooltipProps} />
                  <Bar
                    dataKey="total"
                    name="Total Appointments"
                    fill="#2E37A4"
                    radius={[4, 4, 0, 0]}
                  />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    name="Completed Appointments"
                    stroke="#00D3C7"
                    strokeWidth={2.5}
                    fill="url(#doctor-completed-grad)"
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        {/* Right 4 Cols — Upcoming Appointment Highlight */}
        <Card className="flex flex-col lg:col-span-4">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Next Appointment</CardTitle>
            <Badge variant="info">{upcomingBookings.length} Booked</Badge>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between space-y-4">
            {!nextUpcoming ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-[6px] bg-muted/40 p-6 text-center">
                <CalendarClock className="h-7 w-7 text-muted-foreground" />
                <p className="mt-2 text-xs font-semibold text-foreground">No upcoming bookings</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Publish 30-minute escrow slots so patients can book consultations.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-[6px] border border-primary/25 bg-[#F4F9FE] p-3.5 dark:border-[#2F80ED]/40 dark:bg-[#032830]/60">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={resolvePatientName(nextUpcoming.patient)} size="md" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-foreground">
                          {resolvePatientName(nextUpcoming.patient)}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          #AP-{nextUpcoming.id} · {formatEther(BigInt(nextUpcoming.amountWei))} ETH
                        </p>
                      </div>
                    </div>
                    <Badge variant="info">BOOKED</Badge>
                  </div>

                  <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <CalendarClock className="h-3.5 w-3.5 text-primary" />
                    <span>
                      {new Date(Number(nextUpcoming.slotStart) * 1000).toLocaleString([], {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Link
                      href={`/doctor?patient=${encodeURIComponent(nextUpcoming.patient)}`}
                      className={buttonVariants({ size: "sm", className: "w-full" })}
                    >
                      <Stethoscope className="h-3.5 w-3.5" />
                      Open Chart
                    </Link>
                    <Link
                      href={`/doctor/analytics?patient=${encodeURIComponent(nextUpcoming.patient)}`}
                      className={buttonVariants({ size: "sm", variant: "outline", className: "w-full" })}
                    >
                      Analytics
                    </Link>
                  </div>
                </div>

                {upcomingBookings.slice(1, 3).map((appt) => (
                  <div
                    key={`${appt.escrow}:${appt.id}`}
                    className="flex items-center justify-between gap-2 rounded-[6px] border border-border/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {resolvePatientName(appt.patient)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(Number(appt.slotStart) * 1000).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      #{appt.id}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            <Link
              href="/appointments?view=calendar"
              className="block rounded-[5px] border border-border bg-muted/50 py-2 text-center text-xs font-semibold text-foreground transition-colors hover:bg-accent hover:text-primary"
            >
              Open Full Appointment Calendar
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Row 4 — 3-Column Doctor Insights Row: Availability, Appointment Statistics Donut, Top Patients */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Col 1: Weekly Availability */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Availability Schedule</CardTitle>
              <CardDescription>Open 30-min slots by weekday</CardDescription>
            </div>
            <Link href="/appointments?view=list">
              <Button size="sm" variant="outline">
                Edit Slots
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="flex-1 space-y-2">
            {(insights?.weeklySchedule ?? [
              { day: "Mon", slotsCount: 0, nextSlotStart: null },
              { day: "Tue", slotsCount: 0, nextSlotStart: null },
              { day: "Wed", slotsCount: 0, nextSlotStart: null },
              { day: "Thu", slotsCount: 0, nextSlotStart: null },
              { day: "Fri", slotsCount: 0, nextSlotStart: null },
              { day: "Sat", slotsCount: 0, nextSlotStart: null },
              { day: "Sun", slotsCount: 0, nextSlotStart: null },
            ]).map((row) => (
              <div
                key={row.day}
                className="flex items-center justify-between border-b border-border/60 py-1.5 text-xs last:border-0"
              >
                <span className="font-semibold text-foreground">{row.day}</span>
                {row.slotsCount > 0 ? (
                  <div className="flex items-center gap-2">
                    {row.nextSlotStart && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {new Date(Number(row.nextSlotStart) * 1000).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    )}
                    <Badge variant="success">
                      {row.slotsCount} slot{row.slotsCount === 1 ? "" : "s"}
                    </Badge>
                  </div>
                ) : (
                  <span className="text-[11px] text-muted-foreground">No open slots</span>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Col 2: Appointment Statistics Donut */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Appointment Statistics</CardTitle>
              <CardDescription>Breakdown by escrow status</CardDescription>
            </div>
            <Badge variant="secondary">{totals.totalAppointments} total</Badge>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between space-y-3">
            <div className="relative h-48 w-full">
              <div className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-center">
                <span className="text-[11px] text-muted-foreground">Total</span>
                <span className="text-xl font-bold text-foreground tabular-nums">
                  {totals.totalAppointments}
                </span>
              </div>
              {nonZeroStatusSlices.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip {...tooltipProps} wrapperStyle={{ zIndex: 50, pointerEvents: "none" }} />
                    <Pie
                      data={nonZeroStatusSlices}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {nonZeroStatusSlices.map((slice) => (
                        <Cell key={slice.name} fill={slice.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  No bookings yet
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-[6px] border border-border bg-muted/40 py-2">
                <p className="text-[11px] text-muted-foreground">Completed</p>
                <p className="mt-0.5 text-base font-bold text-[#27AE60] tabular-nums">
                  {totals.completed}
                </p>
              </div>
              <div className="rounded-[6px] border border-border bg-muted/40 py-2">
                <p className="text-[11px] text-muted-foreground">Booked</p>
                <p className="mt-0.5 text-base font-bold text-[#2F80ED] tabular-nums">
                  {totals.booked}
                </p>
              </div>
              <div className="rounded-[6px] border border-border bg-muted/40 py-2">
                <p className="text-[11px] text-muted-foreground">Cancelled</p>
                <p className="mt-0.5 text-base font-bold text-[#EF1E1E] tabular-nums">
                  {totals.cancelled}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Col 3: Top Patients by Appointments */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Top Patients</CardTitle>
              <CardDescription>Ranked by booked consultations</CardDescription>
            </div>
            <Link href="/doctor">
              <Button size="sm" variant="outline">
                Roster
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="flex-1 space-y-2.5">
            {!insights || insights.topPatients.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">
                Patient visit rankings will appear once appointments are booked.
              </p>
            ) : (
              insights.topPatients.map((p) => {
                const display = p.name ?? resolvePatientName(p.wallet);
                return (
                  <Link
                    key={p.wallet}
                    href={`/doctor?patient=${encodeURIComponent(p.wallet)}`}
                    className="flex items-center justify-between gap-2.5 rounded-[6px] border border-border/70 px-3 py-2 transition-colors hover:border-primary/40 hover:bg-muted/35"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={display} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-foreground">
                          {display}
                        </p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {shortAddress(p.wallet, 5)}
                        </p>
                      </div>
                    </div>
                    <Badge variant="info" className="shrink-0">
                      {p.appointments} Appt{p.appointments === 1 ? "" : "s"}
                    </Badge>
                  </Link>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 5 — Recent Appointments Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Appointments</CardTitle>
            <CardDescription>Latest consultations across Base Sepolia escrow</CardDescription>
          </div>
          <Link href="/appointments?view=calendar">
            <Button size="sm" variant="outline">
              View Calendar
            </Button>
          </Link>
        </CardHeader>
        <CardContent className="p-0">
          {!appointments || appointments.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              No appointments recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Date &amp; Time</th>
                    <th className="px-4 py-3">Consultation Fee</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.slice(0, 6).map((appt) => {
                    const patName = resolvePatientName(appt.patient);
                    return (
                      <tr key={`${appt.escrow}:${appt.id}`} className="border-b border-border">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={patName} size="sm" />
                            <div>
                              <p className="text-[13px] font-semibold text-foreground">{patName}</p>
                              <AddressChip address={appt.patient} />
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-foreground">
                          {new Date(Number(appt.slotStart) * 1000).toLocaleString([], {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold">
                          {formatEther(BigInt(appt.amountWei))} ETH
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={statusBadgeVariant(appt.status)}>{appt.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Link href={`/doctor?patient=${encodeURIComponent(appt.patient)}`}>
                              <Button size="sm" variant="outline">
                                Chart
                              </Button>
                            </Link>
                            <Link href={`/doctor/analytics?patient=${encodeURIComponent(appt.patient)}`}>
                              <Button size="sm">Analytics</Button>
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </MotionFade>
  );
}
