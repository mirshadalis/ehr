"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatEther } from "viem";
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
  Activity,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Download,
  Eye,
  FileText,
  Gauge,
  HeartPulse,
  Plus,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import {
  ClinicalVitalsStrip,
  RecordVitalsModal,
} from "@/components/ehr/clinical-vitals-panel";
import { DocumentPreviewModal } from "@/components/ehr/document-preview-modal";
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
import { filterAndProjectLogs, type ActivityLogEntry } from "@/lib/ehr/activity-logs";
import type { Appointment } from "@/lib/ehr/appointment-wallet";
import { findDoctorMeta } from "@/lib/ehr/clinical-types";
import type { DecryptedPreview, OwnerRecord } from "@/lib/ehr/owner-records";
import { decodeSampleVitals, summarizeHeartRate } from "@/lib/ehr/sample-vitals";
import type { VitalsDay } from "@/lib/ehr/sample-vitals";
import type { ClinicalVitalsResponse } from "@/lib/ehr/vitals-types";
import { axisTick, tooltipProps } from "@/lib/chart-theme";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

type DoctorEntry = { wallet: string; name: string };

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

export function PatientDashboardSection() {
  const {
    isDemo,
    ownerClient,
    appointmentWallet,
    requestJson,
    getDemoLogs,
    sessionWallet,
    canWriteChain,
    sessionVersion,
    logVersion,
    handleApiError,
  } = useEhr();

  const [records, setRecords] = useState<OwnerRecord[] | null>(null);
  const [appointments, setAppointments] = useState<Appointment[] | null>(null);
  const [doctors, setDoctors] = useState<DoctorEntry[]>([]);
  const [clinicalVitals, setClinicalVitals] = useState<ClinicalVitalsResponse | null>(null);
  const [loadingVitals, setLoadingVitals] = useState(true);
  const [vitalsModalOpen, setVitalsModalOpen] = useState(false);
  const [liveLogs, setLiveLogs] = useState<ActivityLogEntry[]>([]);
  const [patientVitals, setPatientVitals] = useState<VitalsDay[] | null>(null);
  const [vitalsMetric, setVitalsMetric] = useState<"clinical" | "steps" | "sleep" | "heart">("clinical");
  const [refreshTick, setRefreshTick] = useState(0);
  const [preview, setPreview] = useState<DecryptedPreview | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [downloadLoadingId, setDownloadLoadingId] = useState<string | null>(null);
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

  const refreshVitalsOnly = useCallback(async () => {
    setLoadingVitals(true);
    try {
      const data = await requestJson<ClinicalVitalsResponse>("/vitals");
      setClinicalVitals(data);
    } catch {
      // Optional
    } finally {
      setLoadingVitals(false);
    }
  }, [requestJson]);

  useEffect(() => {
    let cancelled = false;

    requestJson<ClinicalVitalsResponse>("/vitals")
      .then((data) => {
        if (!cancelled) setClinicalVitals(data);
      })
      .catch(() => {
        // Optional when offline
      })
      .finally(() => {
        if (!cancelled) setLoadingVitals(false);
      });

    requestJson<DoctorEntry[]>("/doctors")
      .then((list) => {
        if (!cancelled) setDoctors(list);
      })
      .catch(() => {
        if (!cancelled) setDoctors([]);
      });

    if (ownerClient) {
      ownerClient
        .list()
        .then((list) => {
          if (!cancelled) setRecords(list);
        })
        .catch(() => {
          if (!cancelled) setRecords([]);
        });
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
    }

    if (!isDemo) {
      requestJson<ActivityLogEntry[]>("/logs")
        .then((list) => {
          if (!cancelled) setLiveLogs(list);
        })
        .catch(() => {
          if (!cancelled) setLiveLogs([]);
        });
    }

    if (isDemo) {
      fetch("/samples/fitbit-vitals.json")
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => {
          if (!cancelled && buf) {
            setPatientVitals(decodeSampleVitals(new Uint8Array(buf)));
          }
        })
        .catch(() => {
          // Optional sample preview
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isDemo, ownerClient, appointmentWallet, requestJson, sessionVersion, refreshTick]);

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

  async function handleDownloadRecord(rec: OwnerRecord) {
    if (!ownerClient) return;
    setDownloadLoadingId(rec.id);
    try {
      await ownerClient.saveDownload(rec.id);
      toast.success("Decrypted record downloaded.");
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setDownloadLoadingId(null);
    }
  }

  const upcomingBookings = useMemo(
    () => appointments?.filter((a) => a.status === "BOOKED") ?? [],
    [appointments],
  );
  const completedBookings = useMemo(
    () => appointments?.filter((a) => a.status === "COMPLETED" || a.status === "CLAIMED") ?? [],
    [appointments],
  );
  const confirmedCount = records?.filter((r) => r.confirmed).length ?? 0;
  const pendingCount = records?.filter((r) => !r.confirmed).length ?? 0;

  // Per-doctor booking counts for "My Doctors"
  const doctorNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of doctors) map.set(d.wallet.toLowerCase(), d.name);
    return map;
  }, [doctors]);

  const myDoctors = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of appointments ?? []) {
      const key = a.doctor.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return doctors
      .map((doc) => ({
        ...doc,
        meta: isDemo ? findDoctorMeta(doc.wallet) : undefined,
        bookings: counts.get(doc.wallet.toLowerCase()) ?? 0,
      }))
      .sort((a, b) => b.bookings - a.bookings || a.name.localeCompare(b.name))
      .slice(0, 5);
  }, [doctors, appointments, isDemo]);

  const prescriptionsAndRecords = useMemo(() => {
    if (!records) return [];
    const sorted = [...records].sort((a, b) => {
      const aRx = a.category === "prescription" ? 1 : 0;
      const bRx = b.category === "prescription" ? 1 : 0;
      if (aRx !== bRx) return bRx - aRx;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return sorted.slice(0, 5);
  }, [records]);

  const recentActivity = useMemo(() => {
    const raw = isDemo ? getDemoLogs() : liveLogs;
    return filterAndProjectLogs(raw, "PATIENT", sessionWallet).slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo, getDemoLogs, liveLogs, sessionWallet, logVersion]);

  const bpSpark = useMemo(() => {
    const hist = [...(clinicalVitals?.history ?? [])].reverse();
    return hist.map((h) => h.systolic).filter((v): v is number => v !== null);
  }, [clinicalVitals]);

  const hrSpark = useMemo(() => {
    const hist = [...(clinicalVitals?.history ?? [])].reverse();
    return hist.map((h) => h.heartRate).filter((v): v is number => v !== null);
  }, [clinicalVitals]);

  const clinicalTrendChart = useMemo(() => {
    const hist = [...(clinicalVitals?.history ?? [])].reverse();
    return hist.map((h) => ({
      date: new Date(h.recordedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      systolic: h.systolic,
      diastolic: h.diastolic,
      heartRate: h.heartRate,
      spo2: h.spo2,
    }));
  }, [clinicalVitals]);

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

  const summary = clinicalVitals?.summary ?? null;

  return (
    <MotionFade className="space-y-5">
      <PageHeader
        title="Patient Dashboard"
        actions={
          <>
            <RefreshButton onRefresh={() => setRefreshTick((t) => t + 1)} />
            <Button size="sm" variant="outline" onClick={() => setVitalsModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Log Vitals
            </Button>
            <Link href="/appointments" className={buttonVariants({ size: "sm" })}>
              <CalendarPlus className="h-3.5 w-3.5" />
              New Appointment
            </Link>
            <Link href="/records" className={buttonVariants({ size: "sm", variant: "outline" })}>
              <Upload className="h-3.5 w-3.5" />
              Upload Record
            </Link>
          </>
        }
      />

      <RecordVitalsModal
        open={vitalsModalOpen}
        onClose={() => setVitalsModalOpen(false)}
        requestJson={requestJson}
        handleApiError={handleApiError}
        onSaved={() => void refreshVitalsOnly()}
      />
      <DocumentPreviewModal preview={preview} onClose={clearPreview} />

      {/* Row 1 — 4 KPI Cards (Appointments, Records, Blood Pressure, Heart Rate) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Total Appointments"
          value={appointments === null ? "—" : <AnimatedCounter value={appointments.length} />}
          icon={<CalendarClock className="h-4 w-4" />}
          tone="primary"
          trend={`${upcomingBookings.length} booked`}
          footerNote={`${completedBookings.length} completed`}
        />
        <KpiMetricCard
          label="Medical Records"
          value={records === null ? "—" : <AnimatedCounter value={records.length} />}
          icon={<FileText className="h-4 w-4" />}
          tone="success"
          trend={`${confirmedCount} verified`}
          trendNegative={pendingCount > 0}
          footerNote={pendingCount > 0 ? `${pendingCount} awaiting anchor` : "All anchored on-chain"}
        />
        <KpiMetricCard
          label="Blood Pressure"
          value={
            summary?.systolic != null && summary?.diastolic != null
              ? `${summary.systolic}/${summary.diastolic}`
              : "—"
          }
          icon={<Gauge className="h-4 w-4" />}
          tone="cyan"
          trend={summary?.systolic != null ? "mmHg" : undefined}
          sparkType="area"
          sparkData={bpSpark.length >= 2 ? bpSpark : undefined}
          footerNote={
            summary?.systolic != null
              ? summary.systolic < 130 && (summary.diastolic ?? 0) < 85
                ? "Within target range"
                : "Monitor regularly"
              : "Log your first reading"
          }
        />
        <KpiMetricCard
          label="Heart Rate"
          value={summary?.heartRate != null ? `${summary.heartRate} bpm` : "—"}
          icon={<HeartPulse className="h-4 w-4" />}
          tone="danger"
          trend={summary?.spo2 != null ? `SpO2 ${summary.spo2}%` : undefined}
          sparkType="area"
          sparkData={hrSpark.length >= 2 ? hrSpark : undefined}
          footerNote={
            summary?.temperatureC != null
              ? `Temp ${summary.temperatureC} °C`
              : "Resting pulse tracking"
          }
        />
      </div>

      {/* Row 2 — 6-Card Clinical Vitals Horizontal Strip */}
      <ClinicalVitalsStrip
        summary={summary}
        loading={loadingVitals}
        onLogClick={() => setVitalsModalOpen(true)}
        showFullLink
      />

      {/* Row 3 — 3-Column Row: My Doctors, Prescriptions & Records, Recent Activity */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Col 1: My Doctors */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>My Doctors</CardTitle>
              <CardDescription>Verified clinicians &amp; your booking count</CardDescription>
            </div>
            <Link href="/doctors">
              <Button size="sm" variant="outline">
                Directory
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="flex-1 space-y-2.5">
            {myDoctors.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No verified clinicians listed yet.
              </p>
            ) : (
              myDoctors.map((doc) => (
                <div
                  key={doc.wallet}
                  className="flex items-center justify-between gap-2.5 rounded-[6px] border border-border/70 px-3 py-2.5 transition-colors hover:border-primary/35 hover:bg-muted/30"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={doc.name} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-foreground">
                        {doc.name}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {doc.meta?.specialty ?? shortAddress(doc.wallet, 5)}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/appointments?doctor=${encodeURIComponent(doc.wallet)}`}
                    className="shrink-0"
                  >
                    <Badge variant={doc.bookings > 0 ? "destructive" : "default"}>
                      {doc.bookings > 0
                        ? `${doc.bookings} Booking${doc.bookings === 1 ? "" : "s"}`
                        : "Book"}
                    </Badge>
                  </Link>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Col 2: Prescriptions & Records */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Prescriptions &amp; Records</CardTitle>
              <CardDescription>Encrypted vault files &amp; e-Rx documents</CardDescription>
            </div>
            <Link href="/records">
              <Button size="sm" variant="outline">
                All Files
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="flex-1 space-y-2.5">
            {prescriptionsAndRecords.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No records uploaded yet.
              </p>
            ) : (
              prescriptionsAndRecords.map((rec) => (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-2 rounded-[6px] border border-border/70 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                      <FileText className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold capitalize text-foreground">
                        {rec.category.replace(/-/g, " ")}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(rec.createdAt).toLocaleDateString(undefined, {
                          dateStyle: "medium",
                        })}
                        {!rec.confirmed && " · Pending"}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {rec.confirmed ? (
                      <>
                        <Button
                          size="icon-sm"
                          variant="outline"
                          aria-label="Preview record"
                          disabled={!canWriteChain || previewLoadingId !== null}
                          isLoading={previewLoadingId === rec.id}
                          onClick={() => void handlePreviewRecord(rec)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon-sm"
                          variant="outline"
                          aria-label="Download record"
                          disabled={!canWriteChain || downloadLoadingId !== null}
                          isLoading={downloadLoadingId === rec.id}
                          onClick={() => void handleDownloadRecord(rec)}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    ) : (
                      <Link href="/records">
                        <Badge variant="warning">Anchor</Badge>
                      </Link>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Col 3: Recent Activity */}
        <Card className="flex flex-col">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>Your latest clinical &amp; vitals events</CardDescription>
            </div>
            <Link href="/logs">
              <Button size="sm" variant="outline">
                Full Log
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="flex-1">
            {recentActivity.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No recent activity recorded yet.
              </p>
            ) : (
              <ol className="relative ml-2 space-y-3.5 border-l border-border pl-4">
                {recentActivity.map((log) => (
                  <li key={log.id} className="relative">
                    <span
                      className={cn(
                        "absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full ring-2 ring-card",
                        log.severity === "success"
                          ? "bg-[#27AE60]"
                          : log.severity === "critical"
                            ? "bg-[#EF1E1E]"
                            : log.severity === "warning"
                              ? "bg-[#E2B93B]"
                              : "bg-[#2F80ED]",
                      )}
                    />
                    <p className="text-xs font-semibold text-foreground">{log.title}</p>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                      {log.detail}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-muted-foreground/80">
                      {new Date(log.timestamp).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 4 — Personal Health Analytics & Records Breakdown */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="min-w-0 overflow-hidden lg:col-span-7">
          <CardHeader className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>My Health Vitals Trends</CardTitle>
              <CardDescription>
                {vitalsMetric === "clinical"
                  ? "Recorded systolic/diastolic blood pressure & pulse readings"
                  : vitalsMetric === "steps"
                    ? "Your daily steps trend (missing days remain blank)"
                    : vitalsMetric === "sleep"
                      ? "Your recorded sleep duration in minutes"
                      : "Your peak, mean & resting heart rate (BPM)"}
              </CardDescription>
            </div>
            <div className="inline-flex flex-wrap self-start rounded-[5px] border border-border bg-card p-0.5 text-xs">
              {(
                [
                  { id: "clinical", label: "BP & Pulse" },
                  { id: "steps", label: "Steps" },
                  { id: "sleep", label: "Sleep" },
                  { id: "heart", label: "Fitbit HR" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVitalsMetric(tab.id)}
                  className={cn(
                    "cursor-pointer rounded-[4px] px-2.5 py-1 text-[11px] font-semibold transition-colors",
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
            {vitalsMetric === "clinical" ? (
              clinicalTrendChart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                  <Activity className="h-7 w-7 text-muted-foreground" />
                  <p className="text-xs font-medium text-foreground">No clinical vitals logged yet</p>
                  <Button size="sm" variant="outline" onClick={() => setVitalsModalOpen(true)}>
                    Log First Reading
                  </Button>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={clinicalTrendChart}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis tick={axisTick} domain={["auto", "auto"]} axisLine={false} tickLine={false} />
                    <Tooltip {...tooltipProps} />
                    <Line
                      type="monotone"
                      dataKey="systolic"
                      name="Systolic (mmHg)"
                      stroke="#2E37A4"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                    <Line
                      type="monotone"
                      dataKey="diastolic"
                      name="Diastolic (mmHg)"
                      stroke="#06AED4"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                    <Line
                      type="monotone"
                      dataKey="heartRate"
                      name="Pulse (bpm)"
                      stroke="#EF1E1E"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  </LineChart>
                </ResponsiveContainer>
              )
            ) : personalVitalsChart.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <HeartPulse className="h-7 w-7 text-muted-foreground" />
                <p className="text-xs font-medium text-foreground">No Fitbit telemetry loaded yet</p>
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
                    <Line type="monotone" dataKey="maxBpm" name="Peak BPM" stroke="#F36C3D" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />
                    <Line type="monotone" dataKey="meanBpm" name="Mean BPM" stroke="#2F80ED" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />
                    <Line type="monotone" dataKey="restingBpm" name="Resting Est." stroke="#00D3C7" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />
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
            <Link href="/records">
              <Button size="sm" variant="outline">
                Manage Vault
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
                  <XAxis dataKey="category" interval={0} tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, (max: number) => Math.max(2, max + 1)]}
                    tick={axisTick}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip {...tooltipProps} />
                  <Bar dataKey="confirmed" name="Confirmed" stackId="a" fill="#00D3C7" />
                  <Bar dataKey="pending" name="Pending" stackId="a" fill="#E2B93B" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 5 — Recent Appointments Table */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Recent Appointments</CardTitle>
            <CardDescription>Escrow bookings &amp; consultation history</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/appointments?view=calendar">
              <Button size="sm" variant="outline">
                <CalendarDays className="h-3.5 w-3.5" />
                Calendar
              </Button>
            </Link>
            <Link href="/appointments">
              <Button size="sm">Book Slot</Button>
            </Link>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {!appointments || appointments.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">
              No appointments booked yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="px-4 py-3">Doctor &amp; Specialty</th>
                    <th className="px-4 py-3">Date &amp; Time</th>
                    <th className="px-4 py-3">Consultation Fee</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.slice(0, 6).map((appt) => {
                    const docName =
                      doctorNameMap.get(appt.doctor.toLowerCase()) ?? shortAddress(appt.doctor, 5);
                    const meta = isDemo ? findDoctorMeta(appt.doctor) : undefined;
                    return (
                      <tr key={`${appt.escrow}:${appt.id}`} className="border-b border-border">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={docName} size="sm" />
                            <div>
                              <p className="text-[13px] font-semibold text-foreground">{docName}</p>
                              <p className="text-[11px] text-muted-foreground">
                                {meta?.specialty ?? shortAddress(appt.doctor, 6)}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-foreground">
                          {new Date(Number(appt.slotStart) * 1000).toLocaleString([], {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-foreground">
                          {formatEther(BigInt(appt.amountWei))} ETH
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={statusBadgeVariant(appt.status)}>{appt.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link href={`/appointments?doctor=${encodeURIComponent(appt.doctor)}`}>
                            <Button size="sm" variant="outline">
                              Book Again
                            </Button>
                          </Link>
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
