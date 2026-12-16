"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatEther } from "viem";
import type { Address } from "viem";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Coins,
  Eye,
  FileText,
  HeartPulse,
  Share2,
  ShieldCheck,
  Stethoscope,
  Upload,
  User,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { DocumentPreviewModal } from "@/components/ehr/document-preview-modal";
import {
  nextRecordSort,
  SortableTh,
  sortOwnerRecords,
  type RecordSortField,
  type RecordSortState,
} from "@/components/ehr/record-table-sort";
import { SessionGate } from "@/components/ehr/session-gate";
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
  MotionFade,
  PreclinicKpiCard,
  RefreshButton,
} from "@/components/ui";
import { findDemoPatient } from "@/lib/ehr/clinical-types";
import type { DecryptedPreview, OwnerRecord } from "@/lib/ehr/owner-records";
import type { Appointment } from "@/lib/ehr/appointment-wallet";
import { decodeSampleVitals, summarizeHeartRate } from "@/lib/ehr/sample-vitals";
import type { VitalsDay } from "@/lib/ehr/sample-vitals";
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

export function DashboardView() {
  return (
    <SessionGate>
      <DashboardWorkspace />
    </SessionGate>
  );
}

function DashboardWorkspace() {
  const {
    isDemo,
    isActivePatient,
    isActiveDoctor,
    isActiveAdmin,
    ownerClient,
    appointmentWallet,
    requestJson,
    canWriteChain,
    sessionVersion,
    handleApiError,
  } = useEhr();

  const [records, setRecords] = useState<OwnerRecord[] | null>(null);
  const [patients, setPatients] = useState<Address[] | null>(null);
  const [liveProfiles, setLiveProfiles] = useState<Record<string, LivePatientProfile>>({});
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [fee, setFee] = useState<{ amountWei: bigint; configured: boolean } | null>(null);
  const [patientVitals, setPatientVitals] = useState<VitalsDay[] | null>(null);
  const [vitalsMetric, setVitalsMetric] = useState<"steps" | "sleep" | "heart">("steps");
  const [refreshTick, setRefreshTick] = useState(0);
  const [recordSort, setRecordSort] = useState<RecordSortState>({ field: "date", direction: "desc" });
  const [preview, setPreview] = useState<DecryptedPreview | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const clearPreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreview(null);
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  async function handlePreviewRecord(rec: OwnerRecord) {
    if (!ownerClient) return;
    setPreviewLoadingId(rec.id);
    clearPreview();
    try {
      const res = await ownerClient.preview(rec.id);
      if (res.objectUrl) previewUrlRef.current = res.objectUrl;
      setPreview(res);
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setPreviewLoadingId(null);
    }
  }

  function handleRecordSort(field: RecordSortField) {
    setRecordSort((prev) => nextRecordSort(prev, field));
  }

  useEffect(() => {
    let cancelled = false;

    if (isActivePatient && ownerClient) {
      ownerClient
        .list()
        .then((list) => {
          if (!cancelled) setRecords(list);
        })
        .catch(() => {
          if (!cancelled) setRecords([]);
        });

      if (isDemo) {
        fetch("/samples/fitbit-vitals.json")
          .then((res) => (res.ok ? res.arrayBuffer() : null))
          .then((buf) => {
            if (!cancelled && buf) {
              setPatientVitals(decodeSampleVitals(new Uint8Array(buf)));
            }
          })
          .catch(() => {
            // Optional personal vitals preview
          });
      }
    }

    if (isActiveDoctor && ownerClient) {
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

    if ((isActivePatient || isActiveDoctor) && appointmentWallet) {
      appointmentWallet
        .appointments()
        .then((list) => {
          if (!cancelled) setAppointments(list);
        })
        .catch(() => {
          if (!cancelled) setAppointments([]);
        });

      if (isActiveDoctor && canWriteChain) {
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
  }, [
    isDemo,
    isActivePatient,
    isActiveDoctor,
    ownerClient,
    appointmentWallet,
    requestJson,
    canWriteChain,
    sessionVersion,
    refreshTick,
  ]);

  const personalVitalsChart = useMemo(() => {
    if (!patientVitals) return [];
    return patientVitals.map((day) => {
      const hr = summarizeHeartRate(day.heartRate);
      return {
        date: day.date.slice(5),
        steps: day.steps ?? null,
        sleepMin: day.sleepMinutes ?? null,
        meanBpm: hr ? Number(hr.mean.toFixed(1)) : null,
        maxBpm: hr?.maximum ?? null,
        restingBpm: hr?.restingEstimate ? Number(hr.restingEstimate.toFixed(1)) : null,
      };
    });
  }, [patientVitals]);

  const personalCategoryChart = useMemo(() => {
    if (!records || records.length === 0) return [];
    const shortLabels: Record<string, string> = {
      "lab-report": "Labs",
      prescription: "e-Rx",
      imaging: "Imaging",
      "clinical-note": "Notes",
      "sample-vitals": "Vitals",
      "discharge-summary": "Discharge",
      immunization: "Vaccines",
    };
    const map = new Map<string, { category: string; confirmed: number; pending: number }>();
    for (const r of records) {
      const label = shortLabels[r.category] ?? r.category;
      const row = map.get(label) ?? { category: label, confirmed: 0, pending: 0 };
      if (r.confirmed) row.confirmed += 1;
      else row.pending += 1;
      map.set(label, row);
    }
    return Array.from(map.values());
  }, [records]);

  const sortedRecentRecords = useMemo(
    () => (records ? sortOwnerRecords(records, recordSort).slice(0, 6) : []),
    [records, recordSort],
  );

  if (isActiveAdmin) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <CardTitle>Administration</CardTitle>
          </div>
          <CardDescription>
            Review platform analytics, doctor applications, and disputed escrow bookings.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/admin">
            <Button>
              Open Admin Dashboard
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const upcomingBookings = appointments?.filter((a) => a.status === "BOOKED") ?? [];
  const completedBookings = appointments?.filter((a) => a.status === "COMPLETED" || a.status === "CLAIMED") ?? [];

  if (isActiveDoctor) {
    return (
      <MotionFade className="space-y-5">
        <PageHeader
          title="Doctor Dashboard"
          actions={
            <>
              <RefreshButton onRefresh={() => setRefreshTick((t) => t + 1)} />
              <Link href="/doctor" className={buttonVariants()}>
                <Stethoscope className="h-3.5 w-3.5" />
                Open Patient Charts
              </Link>
              <Link href="/doctor/analytics" className={buttonVariants({ variant: "outline" })}>
                <BarChart3 className="h-3.5 w-3.5" />
                Patient Analytics
              </Link>
            </>
          }
        />

        {/* Accurate 4-Column KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <PreclinicKpiCard
            label="Active Patients"
            value={patients === null ? "—" : <AnimatedCounter value={patients.length} />}
            icon={<Users className="h-4 w-4" />}
            tone="primary"
            trend="Granted"
            footerNote="Active on-chain access"
          />
          <PreclinicKpiCard
            label="Upcoming Visits"
            value={appointments === null ? "—" : <AnimatedCounter value={upcomingBookings.length} />}
            icon={<CalendarClock className="h-4 w-4" />}
            tone="cyan"
            trend="Booked"
            footerNote="30-minute escrow slots"
          />
          <PreclinicKpiCard
            label="Completed Visits"
            value={appointments === null ? "—" : <AnimatedCounter value={completedBookings.length} />}
            icon={<CheckCircle2 className="h-4 w-4" />}
            tone="success"
            trend="Settled"
            footerNote="Completed consultations"
          />
          <PreclinicKpiCard
            label="Consultation Fee"
            value={
              fee === null
                ? "—"
                : !fee.configured
                  ? "Not set"
                  : fee.amountWei === BigInt(0)
                    ? "0 ETH"
                    : `${formatEther(fee.amountWei)} ETH`
            }
            icon={<Coins className="h-4 w-4" />}
            tone="danger"
            trend="Active"
            footerNote="Base Sepolia rate"
          />
        </div>

        {/* Preclinic 8/4 Split: Active Patients Table + Soft-Tinted Upcoming Visits */}
        <div className="grid gap-5 lg:grid-cols-12">
          <Card className="lg:col-span-8">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Active Patients</CardTitle>
                <CardDescription>Patients who granted you on-chain access</CardDescription>
              </div>
              <Link href="/doctor">
                <Button size="sm" variant="outline">
                  View All
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              {!patients || patients.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  No granted patients yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="data-table w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        <th className="px-4 py-3">Patient</th>
                        <th className="px-4 py-3">MRN / Primary</th>
                        <th className="px-4 py-3">Risk</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {patients.slice(0, 5).map((wallet) => {
                        const info = isDemo ? findDemoPatient(wallet) : undefined;
                        const liveProfile = !isDemo ? liveProfiles[wallet.toLowerCase()] : undefined;
                        const displayName = info?.name ?? liveProfile?.name ?? shortAddress(wallet, 5);
                        return (
                          <tr key={wallet} className="border-b border-border">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2.5">
                                <Avatar name={info?.name ?? liveProfile?.name ?? shortAddress(wallet, 2)} size="sm" />
                                <div>
                                  <p className="text-[13px] font-semibold text-foreground">
                                    {displayName}
                                  </p>
                                  <p className="text-[11px] text-muted-foreground">
                                    {info
                                      ? `${info.age}y, ${info.sex} · Blood ${info.bloodType}`
                                      : shortAddress(wallet, 6)}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-mono text-xs font-medium text-foreground">
                                {info?.mrn ?? (liveProfile ? `${liveProfile.confirmedCount} confirmed` : "On-chain")}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {info?.conditions[0] ?? (liveProfile ? `${liveProfile.recordCount} shared record(s)` : "Shared records")}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <Badge
                                variant={
                                  info?.riskLevel === "Elevated"
                                    ? "destructive"
                                    : info?.riskLevel === "Moderate"
                                      ? "warning"
                                      : "success"
                                }
                              >
                                {info ? `${info.riskLevel} Risk` : "Active"}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex justify-end gap-1.5">
                                <Link href={`/doctor?patient=${encodeURIComponent(wallet)}`}>
                                  <Button size="sm" variant="outline">
                                    Chart
                                  </Button>
                                </Link>
                                <Link href={`/doctor/analytics?patient=${encodeURIComponent(wallet)}`}>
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

          {/* Right 4 Cols — Preclinic Soft Pastel Appointment Blocks */}
          <Card className="flex flex-col lg:col-span-4">
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Appointments</CardTitle>
              <Badge variant="info">{upcomingBookings.length} Booked</Badge>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between space-y-3">
              <div className="space-y-2.5">
                {upcomingBookings.length === 0 ? (
                  <p className="rounded-[6px] bg-muted py-8 text-center text-xs text-muted-foreground">
                    No upcoming bookings yet.
                  </p>
                ) : (
                  upcomingBookings.slice(0, 4).map((appt, idx) => {
                    const info = isDemo ? findDemoPatient(appt.patient) : undefined;
                    const liveProfile = !isDemo ? liveProfiles[appt.patient.toLowerCase()] : undefined;
                    return (
                      <div
                        key={`${appt.escrow}:${appt.id}`}
                        className={cn(
                          "flex items-center justify-between gap-3 rounded-[6px] p-3.5",
                          idx % 3 === 0
                            ? "bg-[#F5F6F8] dark:bg-[#090C2A]"
                            : idx % 3 === 1
                              ? "bg-[#FEF4F4] dark:bg-[#330A0A]"
                              : "bg-[#F4F9FE] dark:bg-[#032830]",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-[#0A1B39] dark:text-[#BCC7E1]">
                            {info?.name ?? liveProfile?.name ?? shortAddress(appt.patient, 5)}
                          </p>
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-[#6C7688] dark:text-[#9FACBF]">
                            <CalendarClock className="h-3 w-3" />
                            {new Date(Number(appt.slotStart) * 1000).toLocaleString([], {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </p>
                          {!info && (
                            <div className="mt-1">
                              <AddressChip address={appt.patient} />
                            </div>
                          )}
                        </div>
                        <Avatar name={info?.name ?? "P"} size="sm" />
                      </div>
                    );
                  })
                )}
              </div>

              <Link
                href="/appointments"
                className="block rounded-[5px] border border-transparent bg-[#F5F6F8] py-2 text-center text-xs font-semibold text-[#0A1B39] transition-colors hover:bg-accent hover:text-primary dark:border-[#10122C] dark:bg-[#090C2A] dark:text-[#D9DCFF] dark:hover:bg-[#031633]"
              >
                View All Appointments
              </Link>
            </CardContent>
          </Card>
        </div>
      </MotionFade>
    );
  }

  // Patient Dashboard
  const confirmedCount = records?.filter((r) => r.confirmed).length ?? 0;
  const pendingCount = records?.filter((r) => !r.confirmed).length ?? 0;

  return (
    <MotionFade className="space-y-5">
      <PageHeader
        title="Patient Dashboard"
        actions={
          <>
            <RefreshButton onRefresh={() => setRefreshTick((t) => t + 1)} />
            <Link href="/appointments" className={buttonVariants()}>
              <CalendarPlus className="h-3.5 w-3.5" />
              Book Appointment
            </Link>
            <Link href="/records" className={buttonVariants({ variant: "outline" })}>
              <Upload className="h-3.5 w-3.5" />
              Upload Record
            </Link>
          </>
        }
      />

      {/* Accurate 4-Column KPI Cards (no fake graphs on static counters or status) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PreclinicKpiCard
          label="Medical Records"
          value={records === null ? "—" : <AnimatedCounter value={records.length} />}
          icon={<FileText className="h-4 w-4" />}
          tone="primary"
          trend={`${confirmedCount} verified`}
          footerNote={pendingCount > 0 ? `${pendingCount} awaiting anchor` : "All anchored"}
        />
        <PreclinicKpiCard
          label="Upcoming Visits"
          value={appointments === null ? "—" : <AnimatedCounter value={upcomingBookings.length} />}
          icon={<CalendarClock className="h-4 w-4" />}
          tone="cyan"
          trend={`${appointments?.length ?? 0} total`}
          footerNote={`${completedBookings.length} completed`}
        />
        <PreclinicKpiCard
          label="Confirmed Anchors"
          value={records === null ? "—" : <AnimatedCounter value={confirmedCount} />}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
          trend={pendingCount > 0 ? `${pendingCount} pending` : "Synced"}
          trendNegative={pendingCount > 0}
          footerNote="Base Sepolia proofs"
        />
        <PreclinicKpiCard
          label="Access Control"
          value="Encrypted"
          icon={<Share2 className="h-4 w-4" />}
          tone="danger"
          trend="X25519"
          footerNote="Patient-owned keys"
        />
      </div>

      {/* Patient Personal Health Analytics & Records Charts */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="min-w-0 overflow-hidden lg:col-span-7">
          <CardHeader className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>My Personal Health Vitals</CardTitle>
              <CardDescription>
                {vitalsMetric === "steps"
                  ? "Your daily steps trend (missing days remain blank)"
                  : vitalsMetric === "sleep"
                    ? "Your recorded sleep duration in minutes"
                    : "Your peak, mean & resting heart rate (BPM)"}
              </CardDescription>
            </div>
            <div className="inline-flex self-start rounded-[5px] border border-border bg-card p-0.5 text-xs">
              {(
                [
                  { id: "steps", label: "Steps" },
                  { id: "sleep", label: "Sleep" },
                  { id: "heart", label: "Heart Rate" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVitalsMetric(tab.id)}
                  className={cn(
                    "rounded-[4px] px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    vitalsMetric === tab.id
                      ? "bg-[#2E37A4] text-white"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="h-64">
            {personalVitalsChart.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <HeartPulse className="h-7 w-7 text-muted-foreground" />
                <p className="text-xs font-medium text-foreground">No decrypted vitals loaded yet</p>
                <p className="max-w-xs text-[11px] text-muted-foreground">
                  Open My Vitals to load and decrypt your personal Fitbit sample dataset locally.
                </p>
                <Link href="/vitals">
                  <Button size="sm" variant="outline">
                    Open My Vitals
                  </Button>
                </Link>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                {vitalsMetric === "heart" ? (
                  <LineChart data={personalVitalsChart}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} domain={[45, 110]} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipProps} />
                    <Line
                      type="monotone"
                      dataKey="maxBpm"
                      name="Peak BPM"
                      stroke="#F36C3D"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="meanBpm"
                      name="Mean BPM"
                      stroke="#2F80ED"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="restingBpm"
                      name="Resting Est."
                      stroke="#00D3C7"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls={false}
                    />
                  </LineChart>
                ) : (
                  <BarChart data={personalVitalsChart} barSize={24}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipProps} />
                    <Bar
                      dataKey={vitalsMetric === "steps" ? "steps" : "sleepMin"}
                      name={vitalsMetric === "steps" ? "Daily Steps" : "Sleep (min)"}
                      fill={vitalsMetric === "steps" ? "#00D3C7" : "#2E37A4"}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>My Records by Category</CardTitle>
              <CardDescription>Confirmed anchors vs. pending uploads</CardDescription>
            </div>
            <Link href="/vitals">
              <Button size="sm" variant="outline">
                Full Vitals
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="h-64">
            {personalCategoryChart.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-xs text-muted-foreground">
                Upload a record to see your personal vault breakdown.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={personalCategoryChart} barSize={22}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="category"
                    interval={0}
                    tick={axisTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, (max: number) => Math.max(2, max + 1)]}
                    tick={axisTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip {...tooltipProps} />
                  <Bar dataKey="confirmed" name="Confirmed" stackId="a" fill="#00D3C7" />
                  <Bar
                    dataKey="pending"
                    name="Pending"
                    stackId="a"
                    fill="#E2B93B"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Preclinic 8/4 Split: Recent Records Table + Quick Actions */}
      <DocumentPreviewModal preview={preview} onClose={clearPreview} />
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Medical Records</CardTitle>
              <CardDescription>Encrypted documents anchored on Base Sepolia</CardDescription>
            </div>
            <Link href="/records">
              <Button size="sm" variant="outline">
                View All
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="p-0">
            {!records || records.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No records yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <SortableTh
                        label="Category & ID"
                        field="category"
                        sort={recordSort}
                        onSort={handleRecordSort}
                        className="px-4 py-3"
                      />
                      <SortableTh
                        label="Uploaded"
                        field="date"
                        sort={recordSort}
                        onSort={handleRecordSort}
                        className="px-4 py-3"
                      />
                      <SortableTh
                        label="Status"
                        field="status"
                        sort={recordSort}
                        onSort={handleRecordSort}
                        className="px-4 py-3"
                      />
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRecentRecords.map((rec) => (
                      <tr key={rec.id} className="border-b border-border">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-foreground">{rec.category}</p>
                          <p className="font-mono text-2xs text-muted-foreground">
                            {rec.id.slice(0, 14)}…
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                          {new Date(rec.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={rec.confirmed ? "success" : "warning"}>
                            {rec.confirmed ? "Confirmed" : "Pending"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {rec.confirmed ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!canWriteChain || previewLoadingId !== null}
                              isLoading={previewLoadingId === rec.id}
                              onClick={() => void handlePreviewRecord(rec)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Preview
                            </Button>
                          ) : (
                            <Link
                              href="/records"
                              className={buttonVariants({ size: "sm", variant: "ghost" })}
                            >
                              Anchor
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader>
            <CardTitle>Care Shortcuts</CardTitle>
            <CardDescription>Quickly manage records &amp; visits</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {[
              { href: "/records", label: "Upload Medical Record", icon: FileText, tint: "bg-[#F5F6F8] dark:bg-[#090C2A]" },
              { href: "/access", label: "Grant Doctor Access", icon: Share2, tint: "bg-[#F4F9FE] dark:bg-[#032830]" },
              { href: "/appointments", label: "Book Consultation Slot", icon: CalendarClock, tint: "bg-[#F4FBF7] dark:bg-[#051B11]" },
              { href: "/doctors", label: "Browse Verified Doctors", icon: UserCheck, tint: "bg-[#F5F6F8] dark:bg-[#090C2A]" },
              { href: "/vitals", label: "My Personal Vitals", icon: HeartPulse, tint: "bg-[#FEF4F4] dark:bg-[#330A0A]" },
              { href: "/profile", label: "Profile & Encryption Key", icon: User, tint: "bg-[#F5F6F8] dark:bg-[#090C2A]" },
            ].map(({ href, label, icon: Icon, tint }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center justify-between rounded-[6px] px-3.5 py-2.5 text-[13px] font-semibold text-[#0A1B39] transition-colors hover:bg-accent hover:text-primary dark:text-[#D9DCFF] dark:hover:bg-[#031633] dark:hover:text-[#E2EEFF]",
                  tint,
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 text-primary" />
                  {label}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" />
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </MotionFade>
  );
}
