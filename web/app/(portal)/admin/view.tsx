"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatEther } from "viem";
import type { Address } from "viem";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  Check,
  Coins,
  Download,
  FileText,
  Gavel,
  KeyRound,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Stethoscope,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { SessionGate } from "@/components/ehr/session-gate";
import { AddressChip, TxLink } from "@/components/ehr/tx-badge";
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
  EmptyState,
  EntitySelect,
  Input,
  MotionFade,
  KpiMetricCard,
  RefreshButton,
  SkeletonTable,
  useConfirm,
  useSuccessFeedback,
} from "@/components/ui";
import type { EntityOption } from "@/components/ui";
import { axisTick, tooltipProps } from "@/lib/chart-theme";
import { appointmentKey, isLegacyEscrow } from "@/lib/ehr/appointment-wallet";
import type { Appointment } from "@/lib/ehr/appointment-wallet";
import {
  ADMIN_DOCTOR_STATS,
  ADMIN_INCOME_BY_TREATMENT,
  ADMIN_TOP_DEPARTMENTS,
  findDoctorMeta,
  getAdminAppointmentTrend,
} from "@/lib/ehr/clinical-types";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

type AdminDoctor = {
  wallet: Address;
  name: string;
  registrationNumber: string | null;
  status: string;
};

type AdminUserGroup = {
  role: string;
  status: string;
  count: number;
};

type AdminAuditEvent = {
  action: string;
  doctor: Address;
  transactionHash: string;
};

type AdminStatsResponse = {
  asOf: string;
  totals: {
    users: number;
    activePatients: number;
    activeDoctors: number;
    pendingDoctors: number;
    suspendedDoctors: number;
    recordsStored: number;
    appointmentsTotal: number;
    appointmentsCompleted: number;
    appointmentsBooked: number;
    appointmentsCancelled: number;
    appointmentsClaimed: number;
    openDisputes: number;
    escrowVolumeWei: string;
  };
  appointmentsByStatus: Record<"BOOKED" | "COMPLETED" | "CANCELLED" | "CLAIMED" | "DISPUTED", number>;
  dailyAppointments: {
    date: string;
    day: string;
    completed: number;
    booked: number;
    cancelled: number;
    claimed: number;
    disputed: number;
    volumeWei: string;
  }[];
  doctorMetrics: {
    wallet: string;
    openSlots: number;
    totalAppointments: number;
    completedAppointments: number;
    bookedAppointments?: number;
    cancelledAppointments?: number;
    disputedAppointments?: number;
    uniquePatients?: number;
    feeWei: string | null;
    settledWei: string;
  }[];
};

type AdminReportsData = {
  doctors: AdminDoctor[];
  users: AdminUserGroup[];
  audit: AdminAuditEvent[];
  disputes: Appointment[];
  appointments: Appointment[];
  stats: AdminStatsResponse | null;
};

const DOCTOR_STATUS_OPTIONS: EntityOption[] = [
  { value: "", label: "All Statuses", badge: "All", badgeVariant: "secondary" },
  { value: "PENDING", label: "Pending Review", subtitle: "Awaiting admin verification", badge: "Pending", badgeVariant: "warning" },
  { value: "ACTIVE", label: "Active / Verified", subtitle: "Approved clinicians", badge: "Active", badgeVariant: "success" },
  { value: "SUSPENDED", label: "Suspended", subtitle: "Revoked clinical access", badge: "Suspended", badgeVariant: "destructive" },
];

export function AdminView() {
  return (
    <SessionGate allowedRoles={["ADMIN"]}>
      <AdminWorkspace />
    </SessionGate>
  );
}

function AdminWorkspace() {
  const {
    isDemo,
    ownerClient,
    appointmentWallet,
    requestJson,
    trackTx,
    canWriteChain,
    sessionVersion,
    handleApiError,
  } = useEhr();
  const confirm = useConfirm();
  const { celebrate } = useSuccessFeedback();

  const [reports, setReports] = useState<AdminReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [submittedKeys, setSubmittedKeys] = useState<Record<string, string>>({});

  const [apptSeries, setApptSeries] = useState<"all" | "completed" | "booked" | "cancelled">("all");
  const [doctorStatusFilter, setDoctorStatusFilter] = useState("");
  const [doctorSearch, setDoctorSearch] = useState("");
  const [auditFilter, setAuditFilter] = useState("");

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const [doctors, users, audit, disputes, appointments, stats] = await Promise.all([
        requestJson<AdminDoctor[]>("/admin/doctors"),
        requestJson<AdminUserGroup[]>("/admin/users"),
        requestJson<AdminAuditEvent[]>("/admin/audit"),
        requestJson<Appointment[]>("/admin/appointments/disputes"),
        requestJson<Appointment[]>("/admin/appointments").catch(() => []),
        isDemo
          ? Promise.resolve(null)
          : requestJson<AdminStatsResponse>("/admin/stats").catch(() => null),
      ]);
      setReports((previous) => {
        if (previous) {
          setSubmittedKeys((pending) => {
            const next = { ...pending };
            for (const key of Object.keys(next)) {
              const prevDoc = previous.doctors.find((d) => d.wallet === key);
              if (prevDoc) {
                const unchanged = doctors.some(
                  (d) => d.wallet === key && d.status === prevDoc.status,
                );
                if (!unchanged) delete next[key];
              } else {
                const stillDisputed = disputes.some((d) => appointmentKey(d) === key);
                if (!stillDisputed) delete next[key];
              }
            }
            return next;
          });
        }
        return { doctors, users, audit, disputes, appointments, stats };
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setLoading(false);
    }
  }, [isDemo, requestJson, handleApiError]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      requestJson<AdminDoctor[]>("/admin/doctors"),
      requestJson<AdminUserGroup[]>("/admin/users"),
      requestJson<AdminAuditEvent[]>("/admin/audit"),
      requestJson<Appointment[]>("/admin/appointments/disputes"),
      requestJson<Appointment[]>("/admin/appointments").catch(() => []),
      isDemo
        ? Promise.resolve(null)
        : requestJson<AdminStatsResponse>("/admin/stats").catch(() => null),
    ])
      .then(([doctors, users, audit, disputes, appointments, stats]) => {
        if (!cancelled) setReports({ doctors, users, audit, disputes, appointments, stats });
      })
      .catch((err) => {
        if (!cancelled) toast.error(handleApiError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, requestJson, handleApiError, sessionVersion]);

  const metrics = useMemo(() => {
    const users = reports?.users ?? [];
    const doctors = reports?.doctors ?? [];
    const liveStats = !isDemo ? reports?.stats ?? null : null;
    const totalAccounts = users.reduce((sum, u) => sum + u.count, 0);
    const activePatients = users
      .filter((u) => u.role === "PATIENT" && u.status === "ACTIVE")
      .reduce((sum, u) => sum + u.count, 0);
    const activeDoctors = doctors.filter((d) => d.status === "ACTIVE").length;
    const pendingDoctors = doctors.filter((d) => d.status === "PENDING").length;
    const suspendedDoctors = doctors.filter((d) => d.status === "SUSPENDED").length;
    const openDisputes = reports?.disputes.length ?? 0;
    const auditEvents = reports?.audit.length ?? 0;

    const demoTrend = isDemo ? getAdminAppointmentTrend() : [];
    const appointmentTrend = isDemo
      ? demoTrend
      : (liveStats?.dailyAppointments ?? []).map((d) => ({
          day: d.day,
          completed: d.completed,
          booked: d.booked,
          cancelled: d.cancelled,
          revenueEth: Number(formatEther(BigInt(d.volumeWei || "0"))),
        }));

    const totalCompleted = isDemo
      ? demoTrend.reduce((s, d) => s + d.completed, 0)
      : (liveStats?.totals.appointmentsCompleted ?? 0);
    const totalBooked = isDemo
      ? demoTrend.reduce((s, d) => s + d.booked, 0)
      : (liveStats?.totals.appointmentsBooked ?? 0);
    const totalCancelled = isDemo
      ? demoTrend.reduce((s, d) => s + d.cancelled, 0)
      : (liveStats?.totals.appointmentsCancelled ?? 0);
    const totalAppointments = isDemo
      ? totalCompleted + totalBooked + totalCancelled
      : (liveStats?.totals.appointmentsTotal ?? 0);
    const totalRevenueEth = isDemo
      ? ADMIN_INCOME_BY_TREATMENT.reduce((s, t) => s + t.revenueEth, 0)
      : Number(formatEther(BigInt(liveStats?.totals.escrowVolumeWei ?? "0")));

    const breakdownSlices = isDemo
      ? ADMIN_TOP_DEPARTMENTS
      : [
          {
            name: "Completed",
            appointments: liveStats?.totals.appointmentsCompleted ?? 0,
            revenueEth: totalRevenueEth,
            color: "#00D3C7",
          },
          {
            name: "Booked",
            appointments: liveStats?.totals.appointmentsBooked ?? 0,
            revenueEth: 0,
            color: "#2E37A4",
          },
          {
            name: "Cancelled / Disputed",
            appointments:
              (liveStats?.totals.appointmentsCancelled ?? 0) +
              (liveStats?.totals.openDisputes ?? 0),
            revenueEth: 0,
            color: "#6DA6F2",
          },
        ];

    const totalDeptVisits = breakdownSlices.reduce((s, d) => s + d.appointments, 0);

    const recentApptSpark = appointmentTrend.slice(-7).map((d) => d.completed + d.booked);
    const recentRevSpark = appointmentTrend.slice(-7).map((d) => Math.round(d.revenueEth * 1000));

    return {
      totalAccounts,
      activePatients,
      activeDoctors,
      pendingDoctors,
      suspendedDoctors,
      totalDoctors: doctors.length,
      openDisputes,
      auditEvents,
      recordsStored: liveStats?.totals.recordsStored ?? null,
      totalCompleted,
      totalBooked,
      totalCancelled,
      totalAppointments,
      totalRevenueEth,
      totalDeptVisits,
      appointmentTrend,
      breakdownSlices,
      recentApptSpark,
      recentRevSpark,
    };
  }, [reports, isDemo]);

  const scheduleSummary = useMemo(() => {
    const doctors = reports?.doctors ?? [];
    const allAppts = reports?.appointments ?? [];
    const liveDoctorMetrics = !isDemo ? reports?.stats?.doctorMetrics ?? [] : [];
    const rows = doctors.map((doc) => {
      const demoStat = isDemo
        ? ADMIN_DOCTOR_STATS.find((s) => s.wallet.toLowerCase() === doc.wallet.toLowerCase())
        : undefined;
      const liveStat = !isDemo
        ? liveDoctorMetrics.find((s) => s.wallet.toLowerCase() === doc.wallet.toLowerCase())
        : undefined;
      const docAppts = allAppts.filter((a) => a.doctor.toLowerCase() === doc.wallet.toLowerCase());
      const docBooked = docAppts.filter((a) => a.status === "BOOKED").length;
      const docCompleted = docAppts.filter((a) => a.status === "COMPLETED" || a.status === "CLAIMED").length;
      const docCancelled = docAppts.filter((a) => a.status === "CANCELLED").length;
      const docDisputed = docAppts.filter((a) => a.status === "DISPUTED").length;
      const meta = isDemo ? findDoctorMeta(doc.wallet) : undefined;
      const openSlots =
        doc.status !== "ACTIVE"
          ? 0
          : isDemo
            ? (demoStat?.openSlots ?? 2)
            : (liveStat?.openSlots ?? 0);
      const availability: "Available" | "In Session" | "Pending" =
        doc.status !== "ACTIVE"
          ? "Pending"
          : isDemo
            ? (demoStat?.availability ?? "Available")
            : openSlots > 0
              ? "Available"
              : "In Session";
      const completedVisits = isDemo
        ? (demoStat?.completedVisits ?? 0) + docCompleted
        : (liveStat?.completedAppointments ?? docCompleted);
      const bookedVisits = isDemo ? docBooked : (liveStat?.bookedAppointments ?? docBooked);
      const cancelledVisits = isDemo ? docCancelled : (liveStat?.cancelledAppointments ?? docCancelled);
      const disputedVisits = isDemo ? docDisputed : (liveStat?.disputedAppointments ?? docDisputed);
      const totalAppointments = isDemo
        ? completedVisits + bookedVisits + cancelledVisits + disputedVisits
        : (liveStat?.totalAppointments ?? docAppts.length);
      return {
        ...doc,
        specialty: meta?.specialty ?? doc.registrationNumber ?? "Clinician",
        department: meta?.department ?? "Base Sepolia Registry",
        availability,
        shift:
          doc.status === "ACTIVE"
            ? isDemo
              ? (demoStat?.shift ?? "09:00 AM – 05:00 PM")
              : liveStat?.feeWei !== null && liveStat?.feeWei !== undefined
                ? `${Number(formatEther(BigInt(liveStat.feeWei))).toFixed(3)} ETH fee`
                : "Fee unset"
            : "Awaiting Verification",
        openSlots,
        totalAppointments,
        bookedVisits,
        completedVisits,
        cancelledVisits,
        disputedVisits,
        activePatients: isDemo
          ? (demoStat?.activePatients ?? 0)
          : (liveStat?.uniquePatients ?? liveStat?.totalAppointments ?? 0),
        feeEth: isDemo
          ? (demoStat?.feeEth ?? 0.005)
          : liveStat?.feeWei
            ? Number(formatEther(BigInt(liveStat.feeWei)))
            : 0,
        incomeEth: isDemo
          ? (demoStat?.incomeEth ?? 0)
          : liveStat?.settledWei
            ? Number(formatEther(BigInt(liveStat.settledWei)))
            : 0,
      };
    });
    return {
      rows,
      available: rows.filter((r) => r.availability === "Available").length,
      inSession: rows.filter((r) => r.availability === "In Session").length,
      pending: rows.filter((r) => r.availability === "Pending").length,
    };
  }, [reports, isDemo]);

  const incomeBreakdownRows = useMemo(() => {
    if (isDemo) return ADMIN_INCOME_BY_TREATMENT;
    return scheduleSummary.rows
      .filter((doc) => doc.status === "ACTIVE" || doc.completedVisits > 0)
      .sort((a, b) => b.incomeEth - a.incomeEth || b.completedVisits - a.completedVisits)
      .slice(0, 6)
      .map((doc) => ({
        treatment: doc.name,
        appointments: doc.activePatients,
        revenueEth: doc.incomeEth,
      }));
  }, [isDemo, scheduleSummary.rows]);

  const filteredDoctors = useMemo(() => {
    if (!reports) return [];
    const q = doctorSearch.trim().toLowerCase();
    return reports.doctors.filter((d) => {
      const matchesStatus = !doctorStatusFilter || d.status === doctorStatusFilter;
      const matchesQuery =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.wallet.toLowerCase().includes(q) ||
        (d.registrationNumber ?? "").toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [reports, doctorStatusFilter, doctorSearch]);

  const pendingDoctorsList = useMemo(
    () => (reports?.doctors ?? []).filter((d) => d.status === "PENDING"),
    [reports],
  );

  const auditActionOptions = useMemo<EntityOption[]>(() => {
    const actions = Array.from(new Set((reports?.audit ?? []).map((e) => e.action))).sort();
    return [
      { value: "", label: "All Audit Events", badge: `${reports?.audit.length ?? 0}`, badgeVariant: "secondary" },
      ...actions.map((action) => ({
        value: action,
        label: action,
        badge: `${(reports?.audit ?? []).filter((e) => e.action === action).length}`,
        badgeVariant: action.includes("Verified")
          ? ("success" as const)
          : action.includes("Suspended")
            ? ("destructive" as const)
            : ("secondary" as const),
      })),
    ];
  }, [reports]);

  const filteredAudit = useMemo(() => {
    if (!reports) return [];
    if (!auditFilter) return reports.audit;
    return reports.audit.filter((e) => e.action === auditFilter);
  }, [reports, auditFilter]);

  async function handleReviewDoctor(doc: AdminDoctor) {
    if (!ownerClient) return;
    const approve = doc.status !== "ACTIVE";
    const confirmed = await confirm({
      tone: approve ? "success" : "danger",
      badge: "On-Chain Registry Action",
      title: approve ? "Verify Clinician On-Chain?" : "Suspend Clinician Account?",
      description: approve
        ? "Approves this doctor on the Base Sepolia EHRRegistry so patients can grant record access and book consultations."
        : "Suspends this doctor on the EHRRegistry and removes them from the active booking directory.",
      confirmLabel: approve ? "Verify Doctor" : "Suspend Doctor",
      cancelLabel: "Cancel",
      details: [
        { label: "Clinician", value: doc.name },
        ...(doc.registrationNumber
          ? [{ label: "License #", value: doc.registrationNumber, mono: true }]
          : []),
        { label: "Wallet", value: doc.wallet, mono: true },
        { label: "Current Status", value: doc.status },
      ],
    });
    if (!confirmed) return;
    setBusyAction(`doc:${doc.wallet}`);
    try {
      const txHash = await ownerClient.reviewDoctor(doc.wallet, approve);
      if (!isDemo) {
        setSubmittedKeys((prev) => ({ ...prev, [doc.wallet]: txHash }));
      }
      trackTx(txHash, `${approve ? "Verify" : "Suspend"} ${doc.name}`, isDemo ? "synced" : "mined");
      if (isDemo) {
        await loadReports();
      }
      celebrate({
        title: approve ? "Doctor Verified" : "Doctor Suspended",
        badge: doc.registrationNumber ?? "Registry Updated",
        subtitle: approve
          ? `${doc.name} is now ACTIVE in the verified clinician directory.`
          : `${doc.name} has been suspended on the Base Sepolia EHRRegistry.`,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleResolveDispute(dispute: Appointment, payDoctor: boolean) {
    if (!appointmentWallet) return;
    const amountEth = formatEther(BigInt(dispute.amountWei));
    const confirmed = await confirm({
      tone: payDoctor ? "success" : "danger",
      badge: `Dispute #${dispute.id}`,
      title: payDoctor ? "Resolve Dispute — Pay Doctor?" : "Resolve Dispute — Refund Patient?",
      description: payDoctor
        ? "Executes the on-chain escrow settlement releasing frozen consultation funds directly to the clinician."
        : "Executes the on-chain escrow refund returning frozen consultation funds back to the patient.",
      confirmLabel: payDoctor ? "Pay Doctor" : "Refund Patient",
      cancelLabel: "Cancel",
      details: [
        { label: "Escrow Amount", value: `${amountEth} Base Sepolia ETH`, mono: true },
        { label: "Recipient", value: payDoctor ? dispute.doctor : dispute.patient, mono: true },
        { label: "Escrow Contract", value: dispute.escrow, mono: true },
      ],
    });
    if (!confirmed) return;
    const key = appointmentKey(dispute);
    setBusyAction(`dispute:${key}:${payDoctor}`);
    try {
      const txHash = await appointmentWallet.resolve(dispute, payDoctor);
      if (!isDemo) {
        setSubmittedKeys((prev) => ({ ...prev, [key]: txHash }));
      }
      trackTx(txHash, `Resolve dispute #${dispute.id}`, isDemo ? "synced" : "mined");
      if (isDemo) {
        await loadReports();
      }
      celebrate({
        title: "Dispute Resolved",
        badge: `Appointment #${dispute.id}`,
        subtitle: payDoctor
          ? `Released ${amountEth} test ETH to the clinician on escrow.`
          : `Refunded ${amountEth} test ETH back to the patient on escrow.`,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  function exportAuditCsv() {
    if (filteredAudit.length === 0) return;
    const rows = [
      ["action", "doctor_wallet", "transaction_hash"],
      ...filteredAudit.map((e) => [e.action, e.doctor, e.transactionHash]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "ehr-doctor-audit.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    celebrate({
      title: "Audit Log Exported",
      badge: `${filteredAudit.length} rows`,
      subtitle: "Downloaded ehr-doctor-audit.csv locally.",
    });
  }

  return (
    <MotionFade className="space-y-5">
      {/* Clean Page Header */}
      <PageHeader
        title="Admin Dashboard"
        actions={
          <>
            <RefreshButton
              variant="default"
              size="default"
              loading={loading}
              label="Refresh"
              onRefresh={loadReports}
            />
            <Link
              href="/roles"
              className={buttonVariants({ variant: "outline" })}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Roles &amp; Access
            </Link>
            <Link
              href="/appointments?view=calendar"
              className={buttonVariants({ variant: "outline" })}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Appointment Calendar
            </Link>
            <Link
              href="/status"
              className={buttonVariants({ variant: "outline" })}
            >
              <Server className="h-3.5 w-3.5" />
              System Health
            </Link>
          </>
        }
      />

      {/* Emergency Escalation Banner when Escrow Disputes are Locked */}
      {metrics.openDisputes > 0 && (
        <div
          role="alert"
          className="emergency-alert-card flex flex-col gap-3 rounded-[6px] bg-[#FEF4F4] px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:bg-[#330A0A]"
        >
          <div className="flex items-start gap-3">
            <span className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EF1E1E] text-white">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF1E1E] opacity-50" />
              <Siren className="relative h-4 w-4" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="emergency-flash-badge rounded bg-[#EF1E1E] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                  EMERGENCY · ACTION REQUIRED
                </span>
                <p className="text-[13px] font-bold text-[#0A1B39] dark:text-[#FFE4E4]">
                  {metrics.openDisputes} Open Escrow Dispute{metrics.openDisputes > 1 ? "s" : ""}{" "}
                  Blocking Settlement
                </p>
              </div>
              <p className="mt-0.5 text-xs text-[#6C7688] dark:text-[#E5B8B8]">
                Funds remain frozen until resolved via Pay Doctor or Refund Patient.
              </p>
            </div>
          </div>
          <a href="#priority-queue" className={buttonVariants({ size: "sm", variant: "destructive", className: "shrink-0" })}>
            <AlertTriangle className="h-3.5 w-3.5" />
            Resolve Now
          </a>
        </div>
      )}

      {/* Row 1 — Accurate 4-Column KPI Row (sparklines ONLY on real time-series metrics) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Doctors"
          value={<AnimatedCounter value={metrics.activeDoctors} />}
          icon={<Stethoscope className="h-4 w-4" />}
          tone="primary"
          trend={`+${metrics.pendingDoctors} pending`}
          periodLabel={`${metrics.totalDoctors} total`}
          footerNote={`${metrics.suspendedDoctors} suspended`}
        />
        <KpiMetricCard
          label="Patients"
          value={<AnimatedCounter value={metrics.activePatients} />}
          icon={<Users className="h-4 w-4" />}
          tone="danger"
          trend={`${metrics.totalAccounts} accounts`}
          periodLabel="active registry"
          footerNote={`${metrics.openDisputes} open dispute${metrics.openDisputes === 1 ? "" : "s"}`}
        />
        <KpiMetricCard
          label="Appointments"
          value={<AnimatedCounter value={metrics.totalAppointments} />}
          icon={<CalendarClock className="h-4 w-4" />}
          tone="cyan"
          trend={`${metrics.totalBooked} upcoming`}
          periodLabel="last 12 days"
          sparkType="bar"
          sparkData={metrics.recentApptSpark}
        />
        <KpiMetricCard
          label="Escrow Revenue"
          value={`${metrics.totalRevenueEth.toFixed(3)} ETH`}
          icon={<Coins className="h-4 w-4" />}
          tone="success"
          trend={`${metrics.totalCompleted} settled`}
          periodLabel="last 12 days"
          sparkType="area"
          sparkData={metrics.recentRevSpark}
        />
      </div>

      {/* Row 2 — 8/4 Split: Appointments Statistics + Priority Queue */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="min-w-0 overflow-hidden lg:col-span-8">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>Appointment Statistics</CardTitle>
            <div className="inline-flex rounded-[5px] border border-border bg-card p-0.5 text-xs">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "completed", label: "Completed" },
                  { id: "booked", label: "Booked" },
                  { id: "cancelled", label: "Cancelled" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setApptSeries(tab.id)}
                  className={cn(
                    "cursor-pointer rounded-[4px] px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    apptSeries === tab.id
                      ? "bg-primary text-white"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </CardHeader>

          <CardContent className="space-y-5">
            {/* 4-Box Summary Strip Above Chart */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[6px] border border-border bg-[#F5F6F8] px-3 py-2.5 text-center dark:border-[#202A36] dark:bg-[#090C2A]">
                <p className="inline-flex items-center gap-1.5 text-[12px] text-[#6C7688]">
                  <span className="h-2 w-2 rounded-full bg-[#2E37A4]" />
                  All Appointments
                </p>
                <p className="mt-1 text-lg font-bold text-[#0A1B39] dark:text-[#BCC7E1] tabular-nums">
                  {metrics.totalAppointments}
                </p>
              </div>
              <div className="rounded-[6px] border border-border bg-[#F5F6F8] px-3 py-2.5 text-center dark:border-[#202A36] dark:bg-[#090C2A]">
                <p className="inline-flex items-center gap-1.5 text-[12px] text-[#6C7688]">
                  <span className="h-2 w-2 rounded-full bg-[#00D3C7]" />
                  Completed
                </p>
                <p className="mt-1 text-lg font-bold text-[#0A1B39] dark:text-[#BCC7E1] tabular-nums">
                  {metrics.totalCompleted}
                </p>
              </div>
              <div className="rounded-[6px] border border-border bg-[#F5F6F8] px-3 py-2.5 text-center dark:border-[#202A36] dark:bg-[#090C2A]">
                <p className="inline-flex items-center gap-1.5 text-[12px] text-[#6C7688]">
                  <span className="h-2 w-2 rounded-full bg-[#2F80ED]" />
                  Booked
                </p>
                <p className="mt-1 text-lg font-bold text-[#0A1B39] dark:text-[#BCC7E1] tabular-nums">
                  {metrics.totalBooked}
                </p>
              </div>
              <div className="rounded-[6px] border border-border bg-[#F5F6F8] px-3 py-2.5 text-center dark:border-[#202A36] dark:bg-[#090C2A]">
                <p className="inline-flex items-center gap-1.5 text-[12px] text-[#6C7688]">
                  <span className="h-2 w-2 rounded-full bg-[#EF1E1E]" />
                  Cancelled
                </p>
                <p className="mt-1 text-lg font-bold text-[#0A1B39] dark:text-[#BCC7E1] tabular-nums">
                  {metrics.totalCancelled}
                </p>
              </div>
            </div>

            {/* Stacked Vertical Bar Chart */}
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.appointmentTrend} barSize={16}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="day" tick={axisTick} minTickGap={16} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip {...tooltipProps} />
                  {(apptSeries === "all" || apptSeries === "completed") && (
                    <Bar
                      dataKey="completed"
                      name="Completed"
                      stackId="a"
                      fill="#00D3C7"
                      radius={apptSeries === "completed" ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                    />
                  )}
                  {(apptSeries === "all" || apptSeries === "booked") && (
                    <Bar
                      dataKey="booked"
                      name="Booked"
                      stackId="a"
                      fill="#2F80ED"
                      radius={apptSeries === "booked" ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                    />
                  )}
                  {(apptSeries === "all" || apptSeries === "cancelled") && (
                    <Bar
                      dataKey="cancelled"
                      name="Cancelled"
                      stackId="a"
                      fill="#EF1E1E"
                      radius={[4, 4, 0, 0]}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#00D3C7]" />
                Completed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2F80ED]" />
                Booked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#EF1E1E]" />
                Cancelled
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Right 4 cols — High-Urgency Priority Queue */}
        <Card
          id="priority-queue"
          className={cn(
            "flex flex-col scroll-mt-20 lg:col-span-4",
            metrics.openDisputes > 0 && "border-[#EF1E1E]/70",
          )}
        >
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {metrics.openDisputes > 0 && (
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF1E1E] opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#EF1E1E]" />
                </span>
              )}
              <CardTitle>Priority Queue</CardTitle>
            </div>
            {metrics.openDisputes > 0 ? (
              <span className="emergency-flash-badge inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] bg-[#EF1E1E] px-2 py-1 text-[11px] font-bold text-white">
                <Siren className="h-3 w-3 shrink-0" />
                {metrics.openDisputes} URGENT
              </span>
            ) : (
              <Badge variant={metrics.pendingDoctors > 0 ? "warning" : "success"}>
                {metrics.pendingDoctors} Pending
              </Badge>
            )}
          </CardHeader>
          <CardContent className="flex flex-1 flex-col justify-between space-y-3">
            <div className="space-y-2.5">
              {/* Escalated Disputes ALWAYS First with Flashing Emergency Framing */}
              {(reports?.disputes ?? []).map((dispute) => {
                const key = appointmentKey(dispute);
                const amountEth = formatEther(BigInt(dispute.amountWei));
                return (
                  <div
                    key={key}
                    className="emergency-alert-card space-y-2.5 rounded-[6px] bg-[#FEF4F4] p-3.5 dark:bg-[#330A0A]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="relative flex h-2 w-2 shrink-0">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF1E1E] opacity-80" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF1E1E]" />
                          </span>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#EF1E1E]">
                            CRITICAL · ESCROW LOCKED
                          </span>
                        </div>
                        <p className="mt-1 text-[13px] font-bold text-[#0A1B39] dark:text-[#FFE4E4]">
                          Dispute #{dispute.id} · {amountEth} ETH
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#6C7688] dark:text-[#E5B8B8]">
                          Patient {shortAddress(dispute.patient, 4)} vs Dr.{" "}
                          {shortAddress(dispute.doctor, 4)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pt-0.5">
                      <Button
                        size="sm"
                        variant="success"
                        className="h-7 flex-1 text-[11px]"
                        disabled={!canWriteChain || busyAction !== null}
                        isLoading={busyAction === `dispute:${key}:true`}
                        onClick={() => void handleResolveDispute(dispute, true)}
                      >
                        <Check className="h-3 w-3" />
                        Pay Doctor
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        className="h-7 flex-1 text-[11px]"
                        disabled={!canWriteChain || busyAction !== null}
                        isLoading={busyAction === `dispute:${key}:false`}
                        onClick={() => void handleResolveDispute(dispute, false)}
                      >
                        <X className="h-3 w-3" />
                        Refund Patient
                      </Button>
                    </div>
                  </div>
                );
              })}

              {/* Pending Doctor Reviews */}
              {pendingDoctorsList.map((doc, idx) => (
                <div
                  key={doc.wallet}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-[6px] border border-warning/35 p-3.5",
                    idx % 2 === 0
                      ? "bg-[#FEFBF5] dark:bg-[#090C2A]"
                      : "bg-[#F4F9FE] dark:bg-[#032830]",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={doc.name} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#E2B93B]" />
                        <p className="truncate text-[13px] font-semibold text-[#0A1B39] dark:text-[#BCC7E1]">
                          {doc.name}
                        </p>
                      </div>
                      <p className="truncate text-[11px] text-[#6C7688] dark:text-[#9FACBF]">
                        {doc.registrationNumber ?? shortAddress(doc.wallet, 5)} · Needs Verification
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    className="h-7 shrink-0 px-2.5 text-[11px]"
                    disabled={!canWriteChain || busyAction !== null}
                    isLoading={busyAction === `doc:${doc.wallet}`}
                    onClick={() => void handleReviewDoctor(doc)}
                  >
                    Verify
                  </Button>
                </div>
              ))}

              {pendingDoctorsList.length === 0 && (reports?.disputes.length ?? 0) === 0 && (
                <div className="rounded-[6px] bg-muted p-6 text-center text-xs text-muted-foreground">
                  All clear — no pending doctor reviews or open escrow disputes.
                </div>
              )}
            </div>

            <Link
              href="#doctor-roster"
              className="block rounded-[5px] border border-transparent bg-[#F5F6F8] py-2 text-center text-xs font-semibold text-[#0A1B39] transition-colors hover:bg-accent hover:text-primary dark:border-[#10122C] dark:bg-[#090C2A] dark:text-[#D9DCFF] dark:hover:bg-[#031633]"
            >
              View Full Governance Queue
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Row 3 — 3-Column Analytics Row: Top 3 Departments, Doctors Schedule, Income By Treatment */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Col 1: Top 3 Departments / Escrow Status Donut */}
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>{isDemo ? "Top 3 Departments" : "Escrow Status Mix"}</CardTitle>
            <span className="text-2xs font-semibold text-muted-foreground">
              {metrics.totalRevenueEth.toFixed(3)} ETH
            </span>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative h-52 w-full">
              <div className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-center">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Consultations
                </span>
                <span className="text-xl font-bold text-foreground tabular-nums">
                  {metrics.totalDeptVisits}
                </span>
              </div>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip
                    {...tooltipProps}
                    wrapperStyle={{ zIndex: 50, pointerEvents: "none" }}
                  />
                  <Pie
                    data={metrics.breakdownSlices}
                    dataKey="appointments"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={84}
                    paddingAngle={3}
                  >
                    {metrics.breakdownSlices.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {metrics.breakdownSlices.map((dept) => (
                <div
                  key={dept.name}
                  className="rounded-[6px] border border-border bg-[#F5F6F8] p-2.5 text-center dark:border-[#202A36] dark:bg-[#090C2A]"
                >
                  <span
                    className="mx-auto mb-1 block h-2 w-2 rounded-full"
                    style={{ backgroundColor: dept.color }}
                  />
                  <p className="truncate text-[11px] font-semibold text-foreground">{dept.name}</p>
                  <p className="mt-0.5 text-sm font-bold text-foreground tabular-nums">
                    {dept.appointments}
                  </p>
                  <p className="font-mono text-[10px] text-muted-foreground">
                    {isDemo ? `${dept.revenueEth.toFixed(2)} ETH` : "Indexed"}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Col 2: Doctors Schedule (3-Counter Summary) */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Doctors Schedule</CardTitle>
            <a
              href="#doctor-roster"
              className="rounded-[5px] border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted"
            >
              View All
            </a>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 divide-x divide-border rounded-[6px] border border-border bg-[#F5F6F8] py-2.5 text-center dark:border-[#202A36] dark:bg-[#090C2A]">
              <div>
                <p className="text-[11px] text-muted-foreground">Available</p>
                <p className="mt-0.5 text-lg font-bold text-success tabular-nums">
                  {scheduleSummary.available}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">In Session</p>
                <p className="mt-0.5 text-lg font-bold text-primary tabular-nums">
                  {scheduleSummary.inSession}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-muted-foreground">Pending</p>
                <p className="mt-0.5 text-lg font-bold text-warning tabular-nums">
                  {scheduleSummary.pending}
                </p>
              </div>
            </div>

            <div className="max-h-56 space-y-2.5 overflow-y-auto pr-1">
              {scheduleSummary.rows.map((doc) => (
                <div
                  key={doc.wallet}
                  className="flex items-center justify-between gap-2.5 rounded-[6px] border border-border/60 px-2.5 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={doc.name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-foreground">
                        {doc.name}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {doc.specialty} · {doc.shift}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge
                      variant={
                        doc.availability === "Available"
                          ? "success"
                          : doc.availability === "In Session"
                            ? "info"
                            : "warning"
                      }
                    >
                      {doc.availability === "Available"
                        ? `${doc.openSlots} slots`
                        : doc.availability}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Col 3: Income By Treatment / Clinician Escrow */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>{isDemo ? "Income By Treatment" : "Escrow Volume by Clinician"}</CardTitle>
            <span className="font-mono text-xs font-bold text-primary">
              {metrics.totalRevenueEth.toFixed(3)} ETH
            </span>
          </CardHeader>
          <CardContent className="space-y-3">
            {incomeBreakdownRows.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No indexed clinician escrow volume yet.
              </p>
            ) : (
              incomeBreakdownRows.map((row) => (
                <div
                  key={row.treatment}
                  className="flex items-center justify-between border-b border-border/60 pb-2.5 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-foreground">
                      {row.treatment}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {row.appointments} Appointments
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[13px] font-bold text-foreground tabular-nums">
                    {row.revenueEth.toFixed(3)} ETH
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 4 — Per-Doctor Appointment Insights & Performance */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Stethoscope className="h-4 w-4 text-primary" />
            <div>
              <CardTitle>Doctor-Wise Appointment Insights</CardTitle>
              <CardDescription>
                Per-clinician appointment volume, completion breakdown, and escrow earnings
              </CardDescription>
            </div>
          </div>
          <Link href="/appointments?view=calendar">
            <Button size="sm" variant="outline">
              <CalendarDays className="h-3.5 w-3.5" />
              Open Full Calendar
            </Button>
          </Link>
        </CardHeader>
        <CardContent className="space-y-5">
          {scheduleSummary.rows.some((d) => d.totalAppointments > 0) && (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={scheduleSummary.rows
                    .filter((d) => d.status === "ACTIVE" || d.totalAppointments > 0)
                    .map((d) => ({
                      doctor: d.name.replace(/^Dr\.\s+/i, ""),
                      completed: d.completedVisits,
                      booked: d.bookedVisits,
                      cancelled: d.cancelledVisits + d.disputedVisits,
                    }))}
                  barSize={26}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="doctor" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip {...tooltipProps} />
                  <Bar dataKey="completed" name="Completed" stackId="doc" fill="#00D3C7" />
                  <Bar dataKey="booked" name="Booked" stackId="doc" fill="#2F80ED" />
                  <Bar
                    dataKey="cancelled"
                    name="Cancelled / Disputed"
                    stackId="doc"
                    fill="#EF1E1E"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="-mx-6 overflow-x-auto border-t border-border">
            <table className="data-table w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border">
                  <th className="px-4 py-3">Doctor</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3 text-right">Total Appts</th>
                  <th className="px-4 py-3 text-right">Booked</th>
                  <th className="px-4 py-3 text-right">Completed</th>
                  <th className="px-4 py-3 text-right">Open Slots</th>
                  <th className="px-4 py-3 text-right">Fee</th>
                  <th className="px-4 py-3 text-right">Escrow Income</th>
                  <th className="px-4 py-3 text-right">Schedule</th>
                </tr>
              </thead>
              <tbody>
                {scheduleSummary.rows.map((doc) => (
                  <tr key={doc.wallet} className="border-b border-border">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={doc.name} size="sm" />
                        <div>
                          <p className="text-[13px] font-semibold text-foreground">{doc.name}</p>
                          <p className="text-[11px] text-muted-foreground">{doc.specialty}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{doc.department}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-foreground tabular-nums">
                      {doc.totalAppointments}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#2F80ED] tabular-nums">
                      {doc.bookedVisits}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#27AE60] tabular-nums">
                      {doc.completedVisits}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {doc.openSlots}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {doc.feeEth.toFixed(3)} ETH
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold text-foreground tabular-nums">
                      {doc.incomeEth.toFixed(3)} ETH
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/appointments?doctor=${encodeURIComponent(doc.wallet)}&view=calendar`}
                      >
                        <Button size="sm" variant="outline">
                          <CalendarDays className="h-3.5 w-3.5" />
                          Calendar
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Row 5: Full-Width Doctor Applications & Roster Table */}
      <Card id="doctor-roster" className="scroll-mt-20">
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-primary" />
            <CardTitle>Doctor Applications &amp; Roster</CardTitle>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:w-[440px]">
            <Input
              placeholder="Search doctor, reg #, or 0x…"
              value={doctorSearch}
              onChange={(e) => setDoctorSearch(e.target.value)}
              icon={<Search className="h-3.5 w-3.5" />}
            />
            <EntitySelect
              placeholder="Filter by status…"
              searchPlaceholder="Search status…"
              options={DOCTOR_STATUS_OPTIONS}
              value={doctorStatusFilter}
              onChange={setDoctorStatusFilter}
              clearable
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loading && !reports ? (
            <div className="p-5">
              <SkeletonTable rows={3} />
            </div>
          ) : filteredDoctors.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<Users className="h-8 w-8" />}
                title={reports?.doctors.length ? "No matching doctors" : "No doctors registered"}
                description={
                  reports?.doctors.length
                    ? "Try clearing the search query or status filter."
                    : "Doctor applications appear here once submitted."
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-4 py-3">Doctor</th>
                    <th className="px-4 py-3">Registration #</th>
                    <th className="px-4 py-3">Wallet</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDoctors.map((doc) => {
                    const pendingTx = submittedKeys[doc.wallet];
                    const isActive = doc.status === "ACTIVE";
                    const meta = isDemo ? findDoctorMeta(doc.wallet) : undefined;
                    return (
                      <tr key={doc.wallet} className="border-b border-border">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={doc.name} size="sm" />
                            <div>
                              <p className="text-[13px] font-semibold text-foreground">{doc.name}</p>
                              {meta && (
                                <p className="text-[11px] text-muted-foreground">{meta.specialty}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                          {doc.registrationNumber ?? "—"}
                        </td>
                        <td className="px-4 py-3">
                          <AddressChip address={doc.wallet} explorer />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={
                                isActive
                                  ? "success"
                                  : doc.status === "PENDING"
                                    ? "warning"
                                    : "destructive"
                              }
                            >
                              {doc.status}
                            </Badge>
                            {pendingTx && <TxLink hash={pendingTx} />}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            size="sm"
                            variant={isActive ? "destructive" : "default"}
                            disabled={!canWriteChain || busyAction !== null || Boolean(pendingTx)}
                            isLoading={busyAction === `doc:${doc.wallet}`}
                            onClick={() => void handleReviewDoctor(doc)}
                          >
                            {isActive ? (
                              <>
                                <ShieldAlert className="h-3.5 w-3.5" />
                                Suspend
                              </>
                            ) : (
                              <>
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Verify
                              </>
                            )}
                          </Button>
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

      {/* Escrow Disputes & Governance Audit Log Side-by-Side */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Gavel className="h-4 w-4 text-destructive" />
              <CardTitle>Escrow Disputes</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading && !reports ? (
              <div className="p-5">
                <SkeletonTable rows={2} />
              </div>
            ) : !reports || reports.disputes.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<Gavel className="h-8 w-8" />}
                  title="No open disputes"
                  description="Disputed appointments requiring resolution appear here."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="px-4 py-3">Booking</th>
                      <th className="px-4 py-3">Escrow Fee</th>
                      <th className="px-4 py-3 text-right">Resolution</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.disputes.map((dispute) => {
                      const key = appointmentKey(dispute);
                      const pendingTx = submittedKeys[key];
                      return (
                        <tr key={key} className="border-b border-border">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold">#{dispute.id}</span>
                              {isLegacyEscrow(dispute.escrow) && (
                                <Badge variant="outline">Legacy</Badge>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {shortAddress(dispute.patient, 4)} → {shortAddress(dispute.doctor, 4)}
                            </p>
                            {pendingTx && <TxLink hash={pendingTx} />}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold">
                            {formatEther(BigInt(dispute.amountWei))} ETH
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="success"
                                disabled={!canWriteChain || busyAction !== null || Boolean(pendingTx)}
                                isLoading={busyAction === `dispute:${key}:true`}
                                onClick={() => void handleResolveDispute(dispute, true)}
                              >
                                Pay doctor
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!canWriteChain || busyAction !== null || Boolean(pendingTx)}
                                isLoading={busyAction === `dispute:${key}:false`}
                                onClick={() => void handleResolveDispute(dispute, false)}
                              >
                                Refund
                              </Button>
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

        <Card>
          <CardHeader className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" />
              <CardTitle>Governance Audit Log</CardTitle>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-44">
                <EntitySelect
                  placeholder="All events"
                  searchPlaceholder="Filter actions…"
                  options={auditActionOptions}
                  value={auditFilter}
                  onChange={setAuditFilter}
                  clearable
                />
              </div>
              {filteredAudit.length > 0 && (
                <Button size="sm" variant="outline" onClick={exportAuditCsv}>
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading && !reports ? (
              <div className="p-5">
                <SkeletonTable rows={2} />
              </div>
            ) : filteredAudit.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={<FileText className="h-8 w-8" />}
                  title="No matching audit events"
                  description="Finalized doctor lifecycle events appear here."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Doctor</th>
                      <th className="px-4 py-3 text-right">Transaction</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAudit.map((event, idx) => (
                      <tr key={event.transactionHash + idx} className="border-b border-border">
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              event.action.includes("Verified")
                                ? "success"
                                : event.action.includes("Suspended")
                                  ? "destructive"
                                  : "secondary"
                            }
                          >
                            {event.action}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <AddressChip address={event.doctor} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <TxLink hash={event.transactionHash} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </MotionFade>
  );
}
