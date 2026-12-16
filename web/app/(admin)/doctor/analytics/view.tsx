"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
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
  Activity,
  AlertTriangle,
  ArrowRight,
  Droplets,
  FileText,
  HeartPulse,
  Pill,
  Stethoscope,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { SessionGate } from "@/components/ehr/session-gate";
import { AddressChip } from "@/components/ehr/tx-badge";
import {
  AnimatedCounter,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  EntitySelect,
  MotionFade,
  PreclinicKpiCard,
  RefreshButton,
  SkeletonCard,
  SkeletonTable,
  useSuccessFeedback,
} from "@/components/ui";
import type { EntityOption } from "@/components/ui";
import { axisTick, chartColors, tooltipProps } from "@/lib/chart-theme";
import { ApiError } from "@/lib/ehr/api-url";
import { findDemoPatient } from "@/lib/ehr/clinical-types";
import type { OwnerRecord } from "@/lib/ehr/owner-records";
import { decodeSampleVitals } from "@/lib/ehr/sample-vitals";
import type { VitalsDay } from "@/lib/ehr/sample-vitals";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

type LivePatientProfile = {
  wallet: Address;
  name: string | null;
  recordCount: number;
  confirmedCount: number;
  lastRecordAt: string | null;
};

export function DoctorPatientAnalyticsView() {
  return (
    <div className="space-y-6">
      <PageHeader title="Patient Analytics" />
      <SessionGate allowedRoles={["DOCTOR"]}>
        <DoctorAnalyticsWorkspace />
      </SessionGate>
    </div>
  );
}

function DoctorAnalyticsWorkspace() {
  const searchParams = useSearchParams();
  const initialPatient = searchParams.get("patient") ?? "";
  const { isDemo, ownerClient, requestJson, canWriteChain, sessionVersion, handleApiError } = useEhr();
  const { celebrate } = useSuccessFeedback();

  const [patients, setPatients] = useState<Address[]>([]);
  const [liveProfiles, setLiveProfiles] = useState<Record<string, LivePatientProfile>>({});
  const [cursor, setCursor] = useState<Address | null>(null);
  const [selectedWallet, setSelectedWallet] = useState<Address | "">(
    (initialPatient as Address) || "",
  );
  const [records, setRecords] = useState<OwnerRecord[]>([]);
  const [decryptedVitals, setDecryptedVitals] = useState<VitalsDay[] | null>(null);
  const [loadingPatients, setLoadingPatients] = useState(true);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [labMetric, setLabMetric] = useState<"hba1c" | "ldl" | "glucose">("hba1c");

  const fetchGrantedPage = useCallback(
    async (after?: Address): Promise<{ patients: Address[]; nextCursor: Address | null; profiles: LivePatientProfile[] }> => {
      if (!ownerClient) return { patients: [], nextCursor: null, profiles: [] };
      if (isDemo) {
        const page = await ownerClient.patients(after);
        return { patients: page.patients, nextCursor: page.nextCursor, profiles: [] };
      }
      const query = after ? "?" + new URLSearchParams({ after }) : "";
      const page = await requestJson<{ patients: LivePatientProfile[]; nextCursor: Address | null }>(
        `/doctor/patients/profiles${query}`,
      );
      return {
        patients: page.patients.map((p) => p.wallet),
        nextCursor: page.nextCursor,
        profiles: page.patients,
      };
    },
    [isDemo, ownerClient, requestJson],
  );

  const loadPatients = useCallback(
    async (after?: Address) => {
      if (!ownerClient) return;
      setLoadingPatients(true);
      setAccessError(null);
      try {
        const page = await fetchGrantedPage(after);
        setPatients((prev) => {
          const merged = after ? [...prev, ...page.patients] : page.patients;
          if (!selectedWallet && merged.length > 0) {
            setSelectedWallet(merged[0]);
          }
          return merged;
        });
        if (page.profiles.length > 0) {
          setLiveProfiles((prev) => {
            const next = after ? { ...prev } : {};
            for (const p of page.profiles) next[p.wallet.toLowerCase()] = p;
            return next;
          });
        } else if (!after) {
          setLiveProfiles({});
        }
        setCursor(page.nextCursor);
      } catch (err) {
        if (err instanceof ApiError && err.status === 503) {
          setAccessError("Can't check patient access right now. Retry in a moment.");
        } else {
          toast.error(handleApiError(err));
        }
      } finally {
        setLoadingPatients(false);
      }
    },
    [ownerClient, fetchGrantedPage, selectedWallet, handleApiError],
  );

  useEffect(() => {
    if (!ownerClient) return;
    let cancelled = false;
    fetchGrantedPage()
      .then((page) => {
        if (cancelled) return;
        setPatients(page.patients);
        const map: Record<string, LivePatientProfile> = {};
        for (const p of page.profiles) map[p.wallet.toLowerCase()] = p;
        setLiveProfiles(map);
        setCursor(page.nextCursor);
        if (page.patients.length > 0) {
          setSelectedWallet((current) =>
            current && page.patients.some((p) => p.toLowerCase() === current.toLowerCase())
              ? current
              : page.patients[0],
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 503) {
          setAccessError("Can't check patient access right now. Retry in a moment.");
        } else {
          toast.error(handleApiError(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPatients(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerClient, fetchGrantedPage, handleApiError, sessionVersion]);

  useEffect(() => {
    if (!ownerClient || !selectedWallet) return;
    let cancelled = false;
    ownerClient
      .list(selectedWallet)
      .then((list) => {
        if (!cancelled) {
          setRecords(list);
          setDecryptedVitals(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setRecords([]);
        toast.error(handleApiError(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingRecords(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerClient, selectedWallet, handleApiError]);

  const clinical = useMemo(
    () => (selectedWallet && isDemo ? findDemoPatient(selectedWallet) : undefined),
    [selectedWallet, isDemo],
  );

  const confirmedCount = useMemo(() => records.filter((r) => r.confirmed).length, [records]);
  const confirmPct = records.length ? Math.round((confirmedCount / records.length) * 100) : 0;

  const categoryChart = useMemo(() => {
    const counts = new Map<string, { category: string; confirmed: number; pending: number }>();
    for (const r of records) {
      const entry = counts.get(r.category) ?? { category: r.category, confirmed: 0, pending: 0 };
      if (r.confirmed) entry.confirmed += 1;
      else entry.pending += 1;
      counts.set(r.category, entry);
    }
    return Array.from(counts.values());
  }, [records]);

  const sharedVitalsRecord = useMemo(
    () => records.find((r) => r.category === "sample-vitals" && r.confirmed) ?? null,
    [records],
  );

  const patientOptions = useMemo<EntityOption[]>(
    () =>
      patients.map((wallet) => {
        const info = isDemo ? findDemoPatient(wallet) : undefined;
        const live = !isDemo ? liveProfiles[wallet.toLowerCase()] : undefined;
        return {
          value: wallet,
          label: info?.name ?? live?.name ?? shortAddress(wallet, 6),
          subtitle: info
            ? `${info.mrn} · ${info.age}${info.sex[0]} · Blood ${info.bloodType} · Last visit ${info.lastVisit}`
            : live
              ? `${shortAddress(wallet, 6)} · ${live.recordCount} shared record(s)`
              : wallet,
          badge: info ? `${info.riskLevel} Risk` : live ? `${live.confirmedCount} Confirmed` : "Granted",
          badgeVariant:
            info?.riskLevel === "Elevated"
              ? "destructive"
              : info?.riskLevel === "Moderate"
                ? "warning"
                : "success",
          avatarName: info?.name ?? live?.name ?? shortAddress(wallet, 2),
          keywords: `${info?.name ?? ""} ${live?.name ?? ""} ${info?.mrn ?? ""} ${wallet} ${info?.conditions.join(" ") ?? ""}`,
        };
      }),
    [patients, isDemo, liveProfiles],
  );

  async function handleDecryptSharedVitals() {
    if (!ownerClient || !selectedWallet || !sharedVitalsRecord) return;
    try {
      const bytes = await ownerClient.download(sharedVitalsRecord.id, selectedWallet);
      setDecryptedVitals(decodeSampleVitals(bytes));
      celebrate({
        title: "Patient Vitals Decrypted",
        badge: "Verified On-Chain",
        subtitle: "Telemetry series rendered locally in memory without exposing plaintext.",
        confetti: false,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    }
  }

  const activitySeries = useMemo(() => {
    if (decryptedVitals) {
      return decryptedVitals.map((d) => ({
        date: d.date.slice(5),
        steps: d.steps ?? null,
        sleepMin: d.sleepMinutes ?? null,
      }));
    }
    return clinical?.activityHistory ?? [];
  }, [decryptedVitals, clinical]);

  const latestVitals = clinical?.vitalsHistory.at(-1);
  const latestLabs = clinical?.labTrends.at(-1);

  if (accessError) {
    return (
      <Card className="max-w-xl">
        <CardContent className="space-y-3 p-6">
          <p className="text-sm font-semibold text-foreground">{accessError}</p>
          <RefreshButton label="Retry" onRefresh={() => loadPatients()} />
        </CardContent>
      </Card>
    );
  }

  if (loadingPatients && patients.length === 0) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (patients.length === 0) {
    return (
      <EmptyState
        icon={<Stethoscope className="h-8 w-8" />}
        title="No granted patients"
        description="Once a patient grants you access, select them here to view patient-wise clinical analytics."
      />
    );
  }

  return (
    <MotionFade className="space-y-6">
      {/* Patient Selector Strip */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 gap-3 sm:grid-cols-12 lg:max-w-3xl">
            <div className="sm:col-span-7">
              <EntitySelect
                label="Select Patient"
                placeholder="Search granted patients by name, MRN, or diagnosis…"
                searchPlaceholder="Type Alex, Maya, David, or MRN…"
                options={patientOptions}
                value={selectedWallet}
                onChange={(next) => {
                  if (!next) return;
                  setLoadingRecords(true);
                  setDecryptedVitals(null);
                  setSelectedWallet(next as Address);
                }}
              />
            </div>

            <div className="flex items-end gap-2 sm:col-span-5">
              {selectedWallet && (
                <Link href={`/doctor?patient=${encodeURIComponent(selectedWallet)}`} className="flex-1">
                  <Button variant="outline" className="h-[42px] w-full">
                    Open Clinical Chart
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              )}
              {cursor && (
                <Button
                  variant="secondary"
                  className="h-[42px]"
                  disabled={loadingPatients}
                  onClick={() => void loadPatients(cursor)}
                >
                  Load more
                </Button>
              )}
            </div>
          </div>

          {selectedWallet && (
            <div className="flex items-center gap-2">
              <AddressChip address={selectedWallet} explorer />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Patient Clinical Banner (Demographics, Allergies, Conditions) */}
      {clinical && (
        <Card>
          <CardContent className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3.5">
              <Avatar name={clinical.name} size="lg" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-xl font-semibold text-foreground">{clinical.name}</h2>
                  <Badge variant="secondary" className="font-mono text-2xs">{clinical.mrn}</Badge>
                  <Badge
                    variant={
                      clinical.riskLevel === "Elevated"
                        ? "destructive"
                        : clinical.riskLevel === "Moderate"
                          ? "warning"
                          : "success"
                    }
                  >
                    {clinical.riskLevel} Risk
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {clinical.age}y · {clinical.sex} · Blood {clinical.bloodType} · Last visit{" "}
                  {clinical.lastVisit}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {clinical.conditions.map((cond) => (
                    <Badge key={cond} variant="outline" className="text-2xs">
                      {cond}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-destructive">
                <AlertTriangle className="h-3.5 w-3.5" />
                Allergies
              </div>
              <p className="mt-1 text-foreground">{clinical.allergies.join(", ")}</p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Patient-Wise KPI Row (sparklines strictly from real patient series) */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <PreclinicKpiCard
          label="Blood Pressure"
          value={latestVitals ? `${latestVitals.systolic}/${latestVitals.diastolic}` : "—"}
          icon={<Activity className="h-4 w-4" />}
          tone="primary"
          trend={latestVitals ? `${latestVitals.date}` : "No feed"}
          periodLabel="mmHg latest"
          sparkType="bar"
          sparkData={clinical?.vitalsHistory.map((v) => v.systolic)}
        />
        <PreclinicKpiCard
          label="Heart Rate / SpO₂"
          value={latestVitals ? `${latestVitals.heartRate} bpm` : "—"}
          icon={<HeartPulse className="h-4 w-4" />}
          tone="danger"
          trend={latestVitals ? `SpO₂ ${latestVitals.spo2}%` : "Pending"}
          periodLabel="resting pulse"
          sparkType="area"
          sparkData={clinical?.vitalsHistory.map((v) => v.heartRate)}
        />
        <PreclinicKpiCard
          label="HbA1c / Glucose"
          value={latestLabs ? `${latestLabs.hba1c.toFixed(1)}%` : "—"}
          icon={<Droplets className="h-4 w-4" />}
          tone="cyan"
          trend={latestVitals ? `${latestVitals.glucoseMgDl} mg/dL` : "—"}
          periodLabel={latestLabs ? `LDL ${latestLabs.ldl} mg/dL` : "lab panel"}
          sparkType="bar"
          sparkData={clinical?.vitalsHistory.map((v) => v.glucoseMgDl)}
        />
        <PreclinicKpiCard
          label="Shared Records"
          value={<AnimatedCounter value={records.length} />}
          icon={<FileText className="h-4 w-4" />}
          tone="success"
          trend={`${confirmPct}% confirmed`}
          footerNote="Authorized vault"
        />
      </div>

      {/* Clinical Charts Grid Row 1: Vitals Trend + Lab Progression */}
      {clinical && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="min-w-0 overflow-hidden">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle>Blood Pressure &amp; Pulse Trend</CardTitle>
                <CardDescription>Across recent clinical encounters</CardDescription>
              </div>
              <div className="flex items-center gap-3 text-2xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-destructive" />
                  Systolic
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  Diastolic
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-success" />
                  Pulse
                </span>
              </div>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={clinical.vitalsHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={axisTick} />
                  <YAxis domain={[50, 160]} tick={axisTick} />
                  <Tooltip {...tooltipProps} />
                  <Line
                    type="monotone"
                    dataKey="systolic"
                    name="Systolic (mmHg)"
                    stroke={chartColors.danger}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="diastolic"
                    name="Diastolic (mmHg)"
                    stroke={chartColors.primary}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="heartRate"
                    name="Pulse (bpm)"
                    stroke={chartColors.success}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <Card className="min-w-0 overflow-hidden">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <CardTitle>Lab Biomarker Progression</CardTitle>
                <CardDescription>Longitudinal lab results for this patient</CardDescription>
              </div>
              <div className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5 text-2xs">
                {(
                  [
                    { id: "hba1c", label: "HbA1c" },
                    { id: "ldl", label: "LDL" },
                    { id: "glucose", label: "Glucose" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setLabMetric(item.id)}
                    className={cn(
                      "rounded-md px-2 py-1 font-medium transition-colors",
                      labMetric === item.id
                        ? "bg-card text-foreground shadow-card"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                {labMetric === "glucose" ? (
                  <LineChart data={clinical.vitalsHistory}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="date" tick={axisTick} />
                    <YAxis domain={["auto", "auto"]} tick={axisTick} />
                    <Tooltip {...tooltipProps} />
                    <Line
                      type="monotone"
                      dataKey="glucoseMgDl"
                      name="Fasting Glucose (mg/dL)"
                      stroke={chartColors.warning}
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                ) : (
                  <BarChart data={clinical.labTrends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="date" tick={axisTick} />
                    <YAxis domain={["auto", "auto"]} tick={axisTick} />
                    <Tooltip {...tooltipProps} />
                    <Bar
                      dataKey={labMetric}
                      name={labMetric === "hba1c" ? "HbA1c (%)" : "LDL (mg/dL)"}
                      fill={labMetric === "hba1c" ? chartColors.info : chartColors.violet}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Clinical Charts Row 2: Shared Records Breakdown + Daily Activity/Sleep */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>Shared Records by Category</CardTitle>
              <CardDescription>Encrypted records accessible for this patient</CardDescription>
            </div>
            <div className="flex items-center gap-3 text-2xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-success" />
                Confirmed
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-warning" />
                Pending
              </span>
            </div>
          </CardHeader>
          <CardContent className="h-64">
            {loadingRecords ? (
              <SkeletonTable rows={3} />
            ) : categoryChart.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-8 w-8" />}
                title="No shared records"
                description="No record keys have been shared with you for this patient yet."
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categoryChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="category" tick={axisTick} />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, (max: number) => Math.max(2, max + 1)]}
                    tick={axisTick}
                  />
                  <Tooltip {...tooltipProps} />
                  <Bar
                    dataKey="confirmed"
                    name="Confirmed"
                    stackId="a"
                    fill={chartColors.success}
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="pending"
                    name="Pending"
                    stackId="a"
                    fill={chartColors.warning}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>Patient Daily Activity (Steps)</CardTitle>
              <CardDescription>
                Days without readings stay blank (no invented points)
              </CardDescription>
            </div>
            {sharedVitalsRecord && !decryptedVitals && (
              <Button
                size="sm"
                variant="outline"
                disabled={!canWriteChain}
                onClick={() => void handleDecryptSharedVitals()}
              >
                Decrypt shared vitals
              </Button>
            )}
          </CardHeader>
          <CardContent className="h-64">
            {activitySeries.length === 0 ? (
              <EmptyState
                icon={<HeartPulse className="h-8 w-8" />}
                title="No biometric series loaded"
                description={
                  sharedVitalsRecord
                    ? 'Click "Decrypt shared vitals" to load this patient\'s daily activity.'
                    : "When this patient shares a vitals record, daily activity trends appear here."
                }
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activitySeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={axisTick} />
                  <YAxis tick={axisTick} />
                  <Tooltip {...tooltipProps} />
                  <Bar
                    dataKey="steps"
                    name="Steps"
                    fill={chartColors.primary}
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Active Medications Table */}
      {clinical && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Pill className="h-4 w-4 text-primary" />
                <CardTitle>Active Medications</CardTitle>
              </div>
              <CardDescription>Current prescriptions on file for {clinical.name}</CardDescription>
            </div>
            <Link href={`/doctor?patient=${encodeURIComponent(clinical.wallet)}&tab=rx`}>
              <Button size="sm" variant="outline">
                Write e-Prescription
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-3 py-2">Medication</th>
                    <th className="px-3 py-2">Dosage</th>
                    <th className="px-3 py-2">Frequency</th>
                    <th className="px-3 py-2 text-right">Prescriber</th>
                  </tr>
                </thead>
                <tbody>
                  {clinical.activeMedications.map((med) => (
                    <tr key={med.name} className="border-b border-border">
                      <td className="px-3 py-2.5 font-medium">{med.name}</td>
                      <td className="px-3 py-2.5 font-mono text-xs">{med.dose}</td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">{med.frequency}</td>
                      <td className="px-3 py-2.5 text-right text-xs text-muted-foreground">
                        {med.prescriber}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </MotionFade>
  );
}
