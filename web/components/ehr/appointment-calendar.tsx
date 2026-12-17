"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatEther } from "viem";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Filter,
  Search,
  Stethoscope,
  X,
} from "lucide-react";
import { AddressChip, TxLink } from "@/components/ehr/tx-badge";
import { Avatar, Badge, Button } from "@/components/ui";
import { appointmentKey, isLegacyEscrow } from "@/lib/ehr/appointment-wallet";
import type { Appointment, Slot } from "@/lib/ehr/appointment-wallet";
import { findDemoPatient, findDoctorMeta } from "@/lib/ehr/clinical-types";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

export type CalendarDoctorOption = {
  wallet: string;
  name: string;
};

type CalendarViewMode = "month" | "week" | "day" | "agenda";

type CalendarItem =
  | {
      kind: "appointment";
      key: string;
      startSec: number;
      status: string;
      appointment: Appointment;
    }
  | {
      kind: "slot";
      key: string;
      startSec: number;
      status: "OPEN_SLOT";
      slot: Slot;
      doctorWallet: string;
    };

export interface AppointmentCalendarProps {
  role: "PATIENT" | "DOCTOR" | "ADMIN";
  isDemo: boolean;
  appointments: Appointment[];
  openSlots?: Slot[];
  ownerDoctorWallet?: string | null;
  doctors: CalendarDoctorOption[];
  initialDoctorFilter?: string;
  canWriteChain: boolean;
  busyAction: string | null;
  nowSec: number;
  onSettle?: (action: "complete" | "cancel" | "claim" | "dispute", booking: Appointment) => void;
  onResolveDispute?: (booking: Appointment, payDoctor: boolean) => void;
  onWithdrawSlot?: (slot: Slot) => void;
}

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return next;
}

function formatTimeShort(sec: number): string {
  return new Date(sec * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function pillTone(status: string): string {
  switch (status) {
    case "BOOKED":
      return "border-[#2F80ED]/40 bg-[#F4F9FE] text-[#1D5FCC] hover:bg-[#E7F1FD] dark:border-[#2F80ED]/60 dark:bg-[#032830] dark:text-[#7BB7FF]";
    case "COMPLETED":
    case "CLAIMED":
      return "border-[#27AE60]/40 bg-[#F4FBF7] text-[#1E874B] hover:bg-[#E5F7EC] dark:border-[#27AE60]/60 dark:bg-[#051B11] dark:text-[#4ADE80]";
    case "DISPUTED":
      return "border-[#EF1E1E]/45 bg-[#FEF4F4] text-[#D11A1A] hover:bg-[#FDE5E5] dark:border-[#EF1E1E]/60 dark:bg-[#330A0A] dark:text-[#FF7A7A]";
    case "CANCELLED":
      return "border-border bg-muted text-muted-foreground hover:bg-muted/80 dark:border-[#202A36] dark:bg-[#090C2A]";
    case "OPEN_SLOT":
      return "border-dashed border-[#00D3C7]/60 bg-[#E8FBFA]/80 text-[#0B7C70] hover:bg-[#D5F6F4] dark:border-[#00D3C7]/60 dark:bg-[#103138] dark:text-[#5CEEE4]";
    default:
      return "border-warning/45 bg-warning/10 text-warning";
  }
}

function statusBadgeVariant(
  status: string,
): "success" | "info" | "warning" | "destructive" | "secondary" | "cyan" {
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
    case "OPEN_SLOT":
      return "cyan";
    default:
      return "warning";
  }
}

function csvSafeCell(value: string): string {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function AppointmentCalendar({
  role,
  isDemo,
  appointments,
  openSlots = [],
  ownerDoctorWallet,
  doctors,
  initialDoctorFilter = "",
  canWriteChain,
  busyAction,
  nowSec,
  onSettle,
  onResolveDispute,
  onWithdrawSlot,
}: AppointmentCalendarProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [cursor, setCursor] = useState<Date>(() => startOfDay(new Date()));
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [doctorOverride, setDoctorOverride] = useState<string | null>(null);
  const doctorFilter = doctorOverride ?? initialDoctorFilter;
  const [showOpenSlots, setShowOpenSlots] = useState<boolean>(role === "DOCTOR");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<CalendarItem | null>(null);

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const doctorNameByWallet = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of doctors) map.set(d.wallet.toLowerCase(), d.name);
    return map;
  }, [doctors]);

  const resolveDoctorName = (wallet: string) =>
    doctorNameByWallet.get(wallet.toLowerCase()) ?? shortAddress(wallet, 5);

  const resolvePatientDisplay = (wallet: string) => {
    if (role === "ADMIN") return `Patient (${shortAddress(wallet, 4)})`;
    const demoInfo = isDemo ? findDemoPatient(wallet) : undefined;
    return demoInfo?.name ?? shortAddress(wallet, 5);
  };

  const allItems = useMemo<CalendarItem[]>(() => {
    const list: CalendarItem[] = appointments.map((appt) => ({
      kind: "appointment",
      key: appointmentKey(appt),
      startSec: Number(appt.slotStart),
      status: appt.status,
      appointment: appt,
    }));

    if (role === "DOCTOR" && showOpenSlots && ownerDoctorWallet) {
      for (const slot of openSlots) {
        list.push({
          kind: "slot",
          key: `slot:${slot.slotId}`,
          startSec: Number(slot.slotStart),
          status: "OPEN_SLOT",
          slot,
          doctorWallet: ownerDoctorWallet,
        });
      }
    }

    return list.sort((a, b) => a.startSec - b.startSec);
  }, [appointments, openSlots, role, showOpenSlots, ownerDoctorWallet]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (statusFilter !== "ALL") {
        if (statusFilter === "COMPLETED") {
          if (item.status !== "COMPLETED" && item.status !== "CLAIMED") return false;
        } else if (item.status !== statusFilter) {
          return false;
        }
      }
      if (doctorFilter) {
        const docWallet =
          item.kind === "appointment" ? item.appointment.doctor : item.doctorWallet;
        if (docWallet.toLowerCase() !== doctorFilter.toLowerCase()) return false;
      }
      if (q) {
        if (item.kind === "slot") {
          const docName = resolveDoctorName(item.doctorWallet).toLowerCase();
          return docName.includes(q) || "open slot".includes(q);
        }
        const a = item.appointment;
        const docName = resolveDoctorName(a.doctor).toLowerCase();
        const patName = resolvePatientDisplay(a.patient).toLowerCase();
        return (
          `#${a.id}`.includes(q) ||
          docName.includes(q) ||
          patName.includes(q) ||
          a.doctor.toLowerCase().includes(q) ||
          a.patient.toLowerCase().includes(q) ||
          a.status.toLowerCase().includes(q)
        );
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allItems, statusFilter, doctorFilter, search, doctorNameByWallet, role, isDemo]);

  const itemsByDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of filteredItems) {
      if (!Number.isFinite(item.startSec)) continue;
      const key = localDateKey(new Date(item.startSec * 1000));
      const arr = map.get(key) ?? [];
      arr.push(item);
      map.set(key, arr);
    }
    return map;
  }, [filteredItems]);

  const todayKey = localDateKey(new Date(nowSec * 1000));

  // Build 42-day Month Grid
  const monthDays = useMemo(() => {
    const firstOfMonth = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = addDays(firstOfMonth, -startOffset);
    return Array.from({ length: 42 }, (_, idx) => addDays(gridStart, idx));
  }, [cursor]);

  // Build 7-day Week Grid
  const weekDays = useMemo(() => {
    const startOffset = cursor.getDay();
    const sunday = addDays(cursor, -startOffset);
    return Array.from({ length: 7 }, (_, idx) => addDays(sunday, idx));
  }, [cursor]);

  function shiftCursor(dir: -1 | 1) {
    if (viewMode === "month") {
      setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + dir, 1));
    } else if (viewMode === "week") {
      setCursor((prev) => addDays(prev, dir * 7));
    } else {
      setCursor((prev) => addDays(prev, dir));
    }
  }

  const headerTitle = useMemo(() => {
    if (viewMode === "month" || viewMode === "agenda") {
      return `${MONTH_NAMES[cursor.getMonth()]} ${cursor.getFullYear()}`;
    }
    if (viewMode === "week") {
      const start = weekDays[0];
      const end = weekDays[6];
      return `${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }
    return cursor.toLocaleDateString(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  }, [cursor, viewMode, weekDays]);

  function handleExportCsv() {
    const rows = filteredItems
      .filter((i): i is Extract<CalendarItem, { kind: "appointment" }> => i.kind === "appointment")
      .map(({ appointment: a }) => [
        `#${a.id}`,
        new Date(Number(a.slotStart) * 1000).toISOString(),
        resolveDoctorName(a.doctor),
        a.doctor,
        resolvePatientDisplay(a.patient),
        a.patient,
        `${formatEther(BigInt(a.amountWei))} ETH`,
        a.status,
        a.transactionHash,
      ]);
    const headers = [
      "appointment_id",
      "slot_start_utc",
      "doctor",
      "doctor_wallet",
      "patient",
      "patient_wallet",
      "escrow_fee",
      "status",
      "tx_hash",
    ];
    const csv = [headers, ...rows].map((r) => r.map(csvSafeCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ehr-appointments-${localDateKey(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const statusCounts = useMemo(() => {
    let booked = 0;
    let completed = 0;
    let disputed = 0;
    let cancelled = 0;
    for (const a of appointments) {
      if (a.status === "BOOKED") booked += 1;
      else if (a.status === "COMPLETED" || a.status === "CLAIMED") completed += 1;
      else if (a.status === "DISPUTED") disputed += 1;
      else if (a.status === "CANCELLED") cancelled += 1;
    }
    return { booked, completed, disputed, cancelled };
  }, [appointments]);

  function renderEventPill(item: CalendarItem, compact = false) {
    const time = formatTimeShort(item.startSec);
    if (item.kind === "slot") {
      return (
        <button
          key={item.key}
          type="button"
          onClick={() => setSelected(item)}
          className={cn(
            "flex w-full cursor-pointer items-center gap-1.5 rounded-[5px] border px-2 py-1 text-left transition-colors",
            pillTone("OPEN_SLOT"),
          )}
        >
          <Clock className="h-3 w-3 shrink-0" />
          <span className="truncate text-[11px] font-semibold">
            {compact ? `Open · ${time}` : `Open Slot · ${time}`}
          </span>
        </button>
      );
    }

    const appt = item.appointment;
    const primaryLabel =
      role === "PATIENT"
        ? resolveDoctorName(appt.doctor)
        : role === "DOCTOR"
          ? resolvePatientDisplay(appt.patient)
          : `${resolveDoctorName(appt.doctor)} · #${appt.id}`;

    return (
      <button
        key={item.key}
        type="button"
        onClick={() => setSelected(item)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-1.5 rounded-[5px] border px-2 py-1 text-left transition-colors",
          pillTone(appt.status),
        )}
      >
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-current/15 text-[9px] font-bold">
          {primaryLabel.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{primaryLabel}</span>
        <span className="shrink-0 font-mono text-[10px] opacity-85">{time}</span>
      </button>
    );
  }

  // Modal settlement action helpers
  const selectedAppt = selected?.kind === "appointment" ? selected.appointment : null;
  const selectedActions = useMemo(() => {
    if (!selectedAppt || selectedAppt.status !== "BOOKED" || role === "ADMIN") return [];
    const start = Number(selectedAppt.slotStart);
    const list: ("complete" | "cancel" | "claim" | "dispute")[] = [];
    if (
      (role === "DOCTOR" && nowSec < start) ||
      (role === "PATIENT" && nowSec + 86400 <= start)
    ) {
      list.push("cancel");
    }
    if (role === "DOCTOR" && nowSec >= start + 259200) {
      list.push("claim");
    }
    if (role === "PATIENT") {
      list.push("complete");
      if (nowSec < start + 259200) list.push("dispute");
    }
    return list;
  }, [selectedAppt, role, nowSec]);

  return (
    <div className="space-y-4">
      {/* Top Filter & Status Strip */}
      <div className="flex flex-col gap-3 rounded-[6px] border border-border bg-card p-3.5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Navigation & Month/Range Title */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-[5px] border border-border bg-background p-0.5">
              <button
                type="button"
                aria-label="Previous period"
                onClick={() => shiftCursor(-1)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next period"
                onClick={() => shiftCursor(1)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <Button
              size="sm"
              variant="default"
              className="h-8 px-3 text-xs"
              onClick={() => setCursor(startOfDay(new Date()))}
            >
              Today
            </Button>

            <h2 className="ml-1 text-sm font-bold uppercase tracking-wide text-foreground sm:text-base">
              {headerTitle}
            </h2>
          </div>

          {/* View Mode Switcher + Export */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[5px] border border-border bg-background p-0.5 text-xs">
              {(["month", "week", "day", "agenda"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  className={cn(
                    "cursor-pointer rounded-[4px] px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors",
                    viewMode === mode
                      ? "bg-primary text-white"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode}
                </button>
              ))}
            </div>

            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={handleExportCsv}
              disabled={appointments.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
          </div>
        </div>

        {/* Filter Bar: Search, Doctor filter, Status pills */}
        <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
          <div className="relative min-w-[190px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search doctor, patient, or #ID…"
              className="h-8 w-full rounded-[5px] border border-input bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </div>

          {(role === "ADMIN" || role === "PATIENT") && doctors.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-muted-foreground" />
              <select
                aria-label="Filter by doctor"
                value={doctorFilter}
                onChange={(e) => setDoctorOverride(e.target.value)}
                className="h-8 rounded-[5px] border border-input bg-background px-2.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
              >
                <option value="">All Doctors ({doctors.length})</option>
                {doctors.map((d) => (
                  <option key={d.wallet} value={d.wallet}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "ALL", label: `All (${appointments.length})` },
                { id: "BOOKED", label: `Booked (${statusCounts.booked})` },
                { id: "COMPLETED", label: `Completed (${statusCounts.completed})` },
                { id: "DISPUTED", label: `Disputed (${statusCounts.disputed})` },
                { id: "CANCELLED", label: `Cancelled (${statusCounts.cancelled})` },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={cn(
                  "cursor-pointer rounded-[5px] border px-2 py-1 text-[11px] font-semibold transition-colors",
                  statusFilter === pill.id
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {pill.label}
              </button>
            ))}

            {role === "DOCTOR" && (
              <button
                type="button"
                onClick={() => setShowOpenSlots((prev) => !prev)}
                className={cn(
                  "cursor-pointer rounded-[5px] border border-dashed px-2 py-1 text-[11px] font-semibold transition-colors",
                  showOpenSlots
                    ? "border-[#00D3C7] bg-[#E8FBFA] text-[#0B7C70] dark:bg-[#103138] dark:text-[#5CEEE4]"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                Open Slots ({openSlots.length})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* MONTH VIEW */}
      {viewMode === "month" && (
        <div className="overflow-hidden rounded-[6px] border border-border bg-card shadow-card">
          <div className="grid grid-cols-7 border-b border-border bg-muted/60">
            {WEEKDAY_LABELS.map((day) => (
              <div
                key={day}
                className="px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-border/80">
            {monthDays.map((day) => {
              const key = localDateKey(day);
              const inMonth = day.getMonth() === cursor.getMonth();
              const isToday = key === todayKey;
              const dayItems = itemsByDay.get(key) ?? [];

              return (
                <div
                  key={key}
                  className={cn(
                    "min-h-[112px] p-1.5 transition-colors",
                    !inMonth && "bg-muted/35 opacity-60",
                    isToday && "bg-primary/[0.04] ring-1 ring-inset ring-primary/30",
                  )}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => {
                        setCursor(day);
                        setViewMode("day");
                      }}
                      className={cn(
                        "flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-xs font-semibold transition-colors",
                        isToday
                          ? "bg-primary text-white"
                          : "text-foreground hover:bg-muted",
                      )}
                    >
                      {day.getDate()}
                    </button>
                    {dayItems.length > 0 && (
                      <span className="text-[10px] font-medium text-muted-foreground">
                        {dayItems.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    {dayItems.slice(0, 3).map((item) => renderEventPill(item, true))}
                    {dayItems.length > 3 && (
                      <button
                        type="button"
                        onClick={() => {
                          setCursor(day);
                          setViewMode("day");
                        }}
                        className="w-full cursor-pointer rounded px-1.5 py-0.5 text-left text-[10px] font-semibold text-primary hover:bg-primary/10"
                      >
                        +{dayItems.length - 3} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* WEEK VIEW */}
      {viewMode === "week" && (
        <div className="grid gap-2.5 md:grid-cols-7">
          {weekDays.map((day) => {
            const key = localDateKey(day);
            const isToday = key === todayKey;
            const dayItems = itemsByDay.get(key) ?? [];
            return (
              <div
                key={key}
                className={cn(
                  "flex min-h-[260px] flex-col rounded-[6px] border border-border bg-card p-2.5 shadow-card",
                  isToday && "border-primary/50 ring-1 ring-primary/25",
                )}
              >
                <div className="mb-2 flex items-center justify-between border-b border-border/70 pb-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                      {WEEKDAY_LABELS[day.getDay()]}
                    </p>
                    <p
                      className={cn(
                        "text-sm font-bold",
                        isToday ? "text-primary" : "text-foreground",
                      )}
                    >
                      {day.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </p>
                  </div>
                  {dayItems.length > 0 && (
                    <Badge variant={isToday ? "default" : "secondary"}>{dayItems.length}</Badge>
                  )}
                </div>
                <div className="flex-1 space-y-1.5">
                  {dayItems.length === 0 ? (
                    <p className="pt-8 text-center text-[11px] text-muted-foreground">No events</p>
                  ) : (
                    dayItems.map((item) => renderEventPill(item))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* DAY VIEW */}
      {viewMode === "day" && (
        <div className="rounded-[6px] border border-border bg-card p-4 shadow-card">
          {(() => {
            const dayKey = localDateKey(cursor);
            const dayItems = itemsByDay.get(dayKey) ?? [];
            if (dayItems.length === 0) {
              return (
                <div className="py-12 text-center">
                  <CalendarIcon className="mx-auto h-8 w-8 text-muted-foreground" />
                  <p className="mt-2 text-sm font-semibold text-foreground">
                    No appointments scheduled on this day
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Switch back to Month view or navigate to another date to inspect bookings.
                  </p>
                </div>
              );
            }
            return (
              <div className="space-y-2.5">
                {dayItems.map((item) => {
                  const start = new Date(item.startSec * 1000);
                  const end = new Date((item.startSec + 1800) * 1000);
                  if (item.kind === "slot") {
                    return (
                      <div
                        key={item.key}
                        onClick={() => setSelected(item)}
                        className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-[6px] border border-dashed border-[#00D3C7]/60 bg-[#E8FBFA]/50 p-3.5 transition-colors hover:bg-[#E8FBFA] dark:bg-[#103138]/60"
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#00D3C7]/20 text-[#0E9384]">
                            <Clock className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-foreground">
                              Open 30-Minute Availability Slot
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                              {end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ·{" "}
                              {formatEther(BigInt(item.slot.amountWei))} ETH
                            </p>
                          </div>
                        </div>
                        <Badge variant="cyan">OPEN SLOT</Badge>
                      </div>
                    );
                  }

                  const appt = item.appointment;
                  const docName = resolveDoctorName(appt.doctor);
                  const patLabel = resolvePatientDisplay(appt.patient);
                  return (
                    <div
                      key={item.key}
                      onClick={() => setSelected(item)}
                      className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-[6px] border border-border bg-muted/25 p-3.5 transition-colors hover:border-primary/40 hover:bg-muted/50"
                    >
                      <div className="flex items-center gap-3">
                        <Avatar
                          name={role === "PATIENT" ? docName : patLabel}
                          size="sm"
                        />
                        <div>
                          <p className="text-sm font-semibold text-foreground">
                            {role === "PATIENT"
                              ? docName
                              : role === "DOCTOR"
                                ? patLabel
                                : `${docName} with ${patLabel}`}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            #{appt.id} ·{" "}
                            {start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                            {end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ·{" "}
                            <span className="font-mono">
                              {formatEther(BigInt(appt.amountWei))} ETH
                            </span>
                          </p>
                        </div>
                      </div>
                      <Badge variant={statusBadgeVariant(appt.status)}>{appt.status}</Badge>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* AGENDA VIEW */}
      {viewMode === "agenda" && (
        <div className="rounded-[6px] border border-border bg-card shadow-card">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No events match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filteredItems.map((item) => {
                const start = new Date(item.startSec * 1000);
                const end = new Date((item.startSec + 1800) * 1000);
                if (item.kind === "slot") {
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSelected(item)}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">
                          {start.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            Open 30-Min Escrow Slot
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                            {end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </p>
                        </div>
                      </div>
                      <Badge variant="cyan">OPEN</Badge>
                    </button>
                  );
                }

                const appt = item.appointment;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSelected(item)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground">
                        {start.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">
                          #{appt.id} · {resolveDoctorName(appt.doctor)} —{" "}
                          {resolvePatientDisplay(appt.patient)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                          {end.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ·{" "}
                          {formatEther(BigInt(appt.amountWei))} ETH
                        </p>
                      </div>
                    </div>
                    <Badge variant={statusBadgeVariant(appt.status)}>{appt.status}</Badge>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 px-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#2F80ED]" />
          Booked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#27AE60]" />
          Completed / Claimed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#EF1E1E]" />
          Disputed
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-muted-foreground/60" />
          Cancelled
        </span>
        {role === "DOCTOR" && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border border-dashed border-[#00D3C7] bg-[#00D3C7]/30" />
            Open Published Slot
          </span>
        )}
      </div>

      {/* Appointment / Slot Detail Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setSelected(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Appointment details"
            className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground">
                  {selected.kind === "slot"
                    ? "Open Availability Slot"
                    : `Appointment #${selected.appointment.id}`}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Base Sepolia Consultation Escrow
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSelected(null)}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {selected.kind === "slot" ? (
              <div className="mt-4 space-y-4">
                <div className="flex items-center gap-2">
                  <Badge variant="cyan">OPEN 30-MIN SLOT</Badge>
                  <Badge variant="outline" className="font-mono">
                    {formatEther(BigInt(selected.slot.amountWei))} ETH
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">Date</p>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {new Date(selected.startSec * 1000).toLocaleDateString(undefined, {
                        dateStyle: "medium",
                      })}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Time Window</p>
                    <p className="mt-0.5 font-semibold text-foreground">
                      {formatTimeShort(selected.startSec)} –{" "}
                      {formatTimeShort(selected.startSec + 1800)}
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={() => setSelected(null)}>
                    Close
                  </Button>
                  {role === "DOCTOR" && onWithdrawSlot && (
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={!canWriteChain || busyAction !== null}
                      isLoading={busyAction === `withdraw:${selected.slot.slotId}`}
                      onClick={() => {
                        onWithdrawSlot(selected.slot);
                        setSelected(null);
                      }}
                    >
                      Withdraw Slot
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              (() => {
                const appt = selected.appointment;
                const docName = resolveDoctorName(appt.doctor);
                const docMeta = isDemo ? findDoctorMeta(appt.doctor) : undefined;
                const patDisplay = resolvePatientDisplay(appt.patient);
                const legacy = isLegacyEscrow(appt.escrow);
                const startDate = new Date(selected.startSec * 1000);
                const key = appointmentKey(appt);

                return (
                  <div className="mt-4 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar
                          name={role === "PATIENT" ? docName : patDisplay}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-foreground">
                            {role === "PATIENT" ? docName : patDisplay}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {role === "PATIENT"
                              ? docMeta?.specialty ?? shortAddress(appt.doctor, 6)
                              : `with ${docName}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant={statusBadgeVariant(appt.status)}>{appt.status}</Badge>
                        {legacy && <Badge variant="outline">Legacy Escrow</Badge>}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3 text-xs">
                      <div>
                        <p className="text-muted-foreground">Doctor</p>
                        <p className="mt-0.5 font-semibold text-foreground">{docName}</p>
                        {docMeta && (
                          <p className="text-[11px] text-muted-foreground">{docMeta.department}</p>
                        )}
                      </div>
                      <div>
                        <p className="text-muted-foreground">Patient</p>
                        <p className="mt-0.5 font-semibold text-foreground">{patDisplay}</p>
                        <div className="mt-0.5">
                          <AddressChip address={appt.patient} />
                        </div>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Date</p>
                        <p className="mt-0.5 font-semibold text-foreground">
                          {startDate.toLocaleDateString(undefined, { dateStyle: "medium" })}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Time (30 min)</p>
                        <p className="mt-0.5 font-semibold text-foreground">
                          {formatTimeShort(selected.startSec)} –{" "}
                          {formatTimeShort(selected.startSec + 1800)}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Escrow Fee</p>
                        <p className="mt-0.5 font-mono font-semibold text-foreground">
                          {formatEther(BigInt(appt.amountWei))} ETH
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">On-Chain Proof</p>
                        <div className="mt-0.5">
                          <TxLink hash={appt.transactionHash} />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {role === "DOCTOR" && (
                        <Link
                          href={`/doctor?patient=${encodeURIComponent(appt.patient)}`}
                          className="mr-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        >
                          <Stethoscope className="h-3.5 w-3.5" />
                          Open Patient Chart
                        </Link>
                      )}

                      {role === "ADMIN" &&
                        appt.status === "DISPUTED" &&
                        onResolveDispute && (
                          <>
                            <Button
                              size="sm"
                              variant="success"
                              disabled={!canWriteChain || busyAction !== null}
                              isLoading={busyAction === `dispute:${key}:true`}
                              onClick={() => {
                                onResolveDispute(appt, true);
                                setSelected(null);
                              }}
                            >
                              Pay Doctor
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={!canWriteChain || busyAction !== null}
                              isLoading={busyAction === `dispute:${key}:false`}
                              onClick={() => {
                                onResolveDispute(appt, false);
                                setSelected(null);
                              }}
                            >
                              Refund Patient
                            </Button>
                          </>
                        )}

                      {onSettle &&
                        selectedActions.map((action) => (
                          <Button
                            key={action}
                            size="sm"
                            variant={
                              action === "complete" || action === "claim"
                                ? "success"
                                : action === "dispute"
                                  ? "destructive"
                                  : "outline"
                            }
                            disabled={!canWriteChain || busyAction !== null}
                            isLoading={busyAction === `settle:${key}:${action}`}
                            onClick={() => {
                              onSettle(action, appt);
                              setSelected(null);
                            }}
                          >
                            {action === "complete"
                              ? "Release Payment"
                              : action[0].toUpperCase() + action.slice(1)}
                          </Button>
                        ))}

                      <Button variant="outline" size="sm" onClick={() => setSelected(null)}>
                        Close
                      </Button>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
}
