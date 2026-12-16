"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  FlaskConical,
  Footprints,
  HeartPulse,
  Moon,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import {
  ClinicalVitalsStrip,
  RecordVitalsModal,
} from "@/components/ehr/clinical-vitals-panel";
import { SessionGate } from "@/components/ehr/session-gate";
import { TxLink } from "@/components/ehr/tx-badge";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  MotionFade,
  RefreshButton,
  useSuccessFeedback,
} from "@/components/ui";
import { ApiError } from "@/lib/ehr/api-url";
import type { OwnerRecord } from "@/lib/ehr/owner-records";
import { decodeSampleVitals, summarizeHeartRate } from "@/lib/ehr/sample-vitals";
import type { VitalsDay } from "@/lib/ehr/sample-vitals";
import type { ClinicalVitalsResponse } from "@/lib/ehr/vitals-types";
import { axisTick, chartColors, tooltipProps } from "@/lib/chart-theme";

const VITALS_CATEGORY = "sample-vitals";

async function deterministicSampleId(address: Address, bytes: ArrayBuffer): Promise<string> {
  const fileHash = await crypto.subtle.digest("SHA-256", bytes);
  const identity = new TextEncoder().encode(
    "ehr:sample-vitals:" +
      address.toLowerCase() +
      ":" +
      Array.from(new Uint8Array(fileHash), (byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
  const id = new Uint8Array(await crypto.subtle.digest("SHA-256", identity)).slice(0, 16);
  id[6] = (id[6] & 15) | 128;
  id[8] = (id[8] & 63) | 128;
  const hex = Array.from(id, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export function VitalsView() {
  return (
    <SessionGate allowedRoles={["PATIENT"]}>
      <VitalsWorkspace />
    </SessionGate>
  );
}

function VitalsWorkspace() {
  const {
    isDemo,
    ownerClient,
    requestJson,
    sessionWallet,
    canWriteChain,
    sessionVersion,
    trackTx,
    handleApiError,
  } = useEhr();
  const { celebrate } = useSuccessFeedback();
  const [records, setRecords] = useState<OwnerRecord[]>([]);
  const [clinicalVitals, setClinicalVitals] = useState<ClinicalVitalsResponse | null>(null);
  const [loadingVitals, setLoadingVitals] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [days, setDays] = useState<VitalsDay[] | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);

  const loadClinicalVitals = useCallback(async () => {
    setLoadingVitals(true);
    try {
      const data = await requestJson<ClinicalVitalsResponse>("/vitals");
      setClinicalVitals(data);
    } catch {
      // Allow Fitbit section to still render if API unavailable
    } finally {
      setLoadingVitals(false);
    }
  }, [requestJson]);

  const loadRecords = useCallback(async () => {
    if (!ownerClient) return;
    try {
      setRecords(await ownerClient.list());
    } catch (err) {
      toast.error(handleApiError(err));
    }
  }, [ownerClient, handleApiError]);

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

    if (ownerClient) {
      ownerClient
        .list()
        .then((list) => {
          if (!cancelled) setRecords(list);
        })
        .catch((err) => {
          if (!cancelled) toast.error(handleApiError(err));
        });
    }

    if (isDemo) {
      fetch("/samples/fitbit-vitals.json")
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((buf) => {
          if (!cancelled && buf) {
            setDays(decodeSampleVitals(new Uint8Array(buf)));
          }
        })
        .catch(() => {
          // Ignore if sample file missing
        });
    }
    return () => {
      cancelled = true;
    };
  }, [isDemo, ownerClient, requestJson, handleApiError, sessionVersion]);

  const confirmedSample = useMemo(
    () => records.find((r) => r.category === VITALS_CATEGORY && r.confirmed) ?? null,
    [records],
  );
  const pendingSample = useMemo(
    () => records.find((r) => r.category === VITALS_CATEGORY && !r.confirmed) ?? null,
    [records],
  );

  async function handleDeleteVital(id: string) {
    setBusyAction(`delVital:${id}`);
    try {
      await requestJson(`/vitals/${encodeURIComponent(id)}`, { method: "DELETE" });
      toast.success("Vital reading deleted.");
      await loadClinicalVitals();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLoadSample() {
    if (!ownerClient || !sessionWallet) return;
    setBusyAction("load");
    setLastTxHash(null);
    try {
      const response = await fetch("/samples/fitbit-vitals.json");
      if (!response.ok) throw new Error("Bundled sample vitals file is unavailable.");
      const bytes = await response.arrayBuffer();
      decodeSampleVitals(new Uint8Array(bytes));
      const id = await deterministicSampleId(sessionWallet, bytes);

      const existing = records.find(
        (r) => r.id === id || (isDemo && r.category === VITALS_CATEGORY),
      );
      if (existing) {
        if (existing.confirmed && !days) {
          setDays(decodeSampleVitals(new Uint8Array(bytes)));
        }
        toast.info(
          existing.confirmed
            ? "Sample vitals are already saved and confirmed. Click Analyze sample to re-decrypt."
            : "This sample is uploaded and pending anchor/finality. Anchor it from Medical Records or refresh.",
        );
        return;
      }

      const file = new File([bytes], "fitbit-vitals.json", { type: "application/json" });
      let uploaded;
      try {
        uploaded = await ownerClient.upload(file, VITALS_CATEGORY, sessionWallet, id);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          const fresh = await ownerClient.list();
          setRecords(fresh);
          const found = fresh.find((r) => r.id === id);
          toast.info(
            found
              ? found.confirmed
                ? "This sample is already saved and ready to analyze."
                : "This sample is pending. Use Finish saving to anchor it."
              : "This sample ID was previously deleted and remains reserved on this wallet.",
          );
          return;
        }
        throw err;
      }
      await loadRecords();
      const txHash = await ownerClient.anchor(uploaded.ciphertextHash);
      setLastTxHash(txHash);
      trackTx(txHash, "Anchor sample vitals", "mined");
      celebrate({
        title: "Sample Vitals Saved",
        badge: "AES-256-GCM Anchored",
        subtitle: "Your bundled Fitbit sample dataset is encrypted and anchored on Base Sepolia.",
        confetti: true,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleFinishPendingSample() {
    if (!ownerClient || !pendingSample) return;
    setBusyAction("finish");
    setLastTxHash(null);
    try {
      const txHash = await ownerClient.anchor(pendingSample.ciphertextHash);
      setLastTxHash(txHash);
      trackTx(txHash, "Anchor sample vitals", "mined");
      toast.success("Anchor submitted. Refresh after Base Sepolia finality.");
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAnalyzeSample() {
    setBusyAction("analyze");
    try {
      if (isDemo && !confirmedSample) {
        const res = await fetch("/samples/fitbit-vitals.json");
        const bytes = new Uint8Array(await res.arrayBuffer());
        setDays(decodeSampleVitals(bytes));
        celebrate({
          title: "Vitals Analyzed Locally",
          badge: "7-Day Telemetry",
          subtitle: "Steps, sleep minutes, and resting heart-rate summaries computed in memory.",
          confetti: false,
        });
        return;
      }
      if (!ownerClient || !confirmedSample) return;
      const decrypted = await ownerClient.download(confirmedSample.id);
      const parsed = decodeSampleVitals(decrypted);
      setDays(parsed);
      celebrate({
        title: "Vitals Decrypted & Analyzed",
        badge: "Verified Digest",
        subtitle: "Telemetry charts rendered locally from your encrypted record.",
        confetti: false,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  const clinicalTrendData = useMemo(() => {
    const history = clinicalVitals?.history ?? [];
    return [...history].reverse().map((entry) => ({
      date: new Date(entry.recordedAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      }),
      systolic: entry.systolic,
      diastolic: entry.diastolic,
      heartRate: entry.heartRate,
      spo2: entry.spo2,
    }));
  }, [clinicalVitals]);

  const chartData = useMemo(() => {
    if (!days) return [];
    return days.map((day) => {
      const hr = summarizeHeartRate(day.heartRate);
      return {
        date: day.date.slice(5),
        fullDate: day.date,
        steps: day.steps ?? null,
        sleepHours: day.sleepMinutes !== undefined ? Number((day.sleepMinutes / 60).toFixed(2)) : null,
        sleepMinutes: day.sleepMinutes ?? null,
        meanBpm: hr ? Number(hr.mean.toFixed(1)) : null,
        restingBpm: hr?.restingEstimate ? Number(hr.restingEstimate.toFixed(1)) : null,
        minBpm: hr?.minimum ?? null,
        maxBpm: hr?.maximum ?? null,
      };
    });
  }, [days]);

  return (
    <MotionFade className="space-y-6">
      <PageHeader
        title="My Vitals"
        actions={
          <>
            <RefreshButton
              onRefresh={() => {
                void loadClinicalVitals();
                void loadRecords();
              }}
            />
            <Button size="sm" onClick={() => setModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Log Vitals
            </Button>
          </>
        }
      />

      <RecordVitalsModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        requestJson={requestJson}
        handleApiError={handleApiError}
        onSaved={() => void loadClinicalVitals()}
      />

      {/* 6-Card Clinical Vitals Strip */}
      <ClinicalVitalsStrip
        summary={clinicalVitals?.summary ?? null}
        loading={loadingVitals}
        onLogClick={() => setModalOpen(true)}
      />

      {/* Clinical Vitals Trends & History Table */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="min-w-0 overflow-hidden lg:col-span-5">
          <CardHeader>
            <CardTitle>Blood Pressure &amp; Pulse Trend</CardTitle>
            <CardDescription>Recorded clinical vital readings over time</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {clinicalTrendData.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
                <HeartPulse className="h-7 w-7" />
                <p>No clinical vital readings logged yet.</p>
                <Button size="sm" variant="outline" onClick={() => setModalOpen(true)}>
                  Log First Reading
                </Button>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={clinicalTrendData}>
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
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 overflow-hidden lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Clinical Vitals Log</CardTitle>
              <CardDescription>
                {clinicalVitals?.history.length ?? 0} saved measurement
                {(clinicalVitals?.history.length ?? 0) === 1 ? "" : "s"}
              </CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => setModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              Add Reading
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {!clinicalVitals || clinicalVitals.history.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">
                Log your blood pressure, pulse, SpO2, temperature, or weight to build your history.
              </p>
            ) : (
              <div className="max-h-72 overflow-auto">
                <table className="data-table w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">BP</th>
                      <th className="px-3 py-2">Pulse</th>
                      <th className="px-3 py-2">SpO2</th>
                      <th className="px-3 py-2">Temp</th>
                      <th className="px-3 py-2">BMI</th>
                      <th className="px-3 py-2">By</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clinicalVitals.history.map((row) => (
                      <tr key={row.id} className="border-b border-border">
                        <td className="whitespace-nowrap px-3 py-2 font-mono">
                          {new Date(row.recordedAt).toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                          })}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-semibold">
                          {row.systolic != null && row.diastolic != null
                            ? `${row.systolic}/${row.diastolic}`
                            : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {row.heartRate != null ? `${row.heartRate} bpm` : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {row.spo2 != null ? `${row.spo2}%` : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {row.temperatureC != null ? `${row.temperatureC}°C` : "—"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {row.bmi != null ? row.bmi : "—"}
                        </td>
                        <td className="max-w-[120px] truncate px-3 py-2 text-muted-foreground">
                          {row.authorName ?? "Self"}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            aria-label="Delete vital reading"
                            disabled={busyAction !== null}
                            onClick={() => void handleDeleteVital(row.id)}
                            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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

      {/* Encrypted Fitbit Telemetry Section */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-primary" />
              <CardTitle>Encrypted Fitbit Telemetry</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              disabled={!canWriteChain || busyAction !== null}
              isLoading={busyAction === "load"}
              onClick={() => void handleLoadSample()}
            >
              <Upload className="h-4 w-4" />
              Load sample data
            </Button>
            {pendingSample && !confirmedSample && (
              <Button
                variant="outline"
                disabled={!canWriteChain || busyAction !== null}
                isLoading={busyAction === "finish"}
                onClick={() => void handleFinishPendingSample()}
              >
                Finish saving
              </Button>
            )}
            {(confirmedSample || isDemo) && (
              <Button
                variant="secondary"
                disabled={!canWriteChain || busyAction !== null}
                isLoading={busyAction === "analyze"}
                onClick={() => void handleAnalyzeSample()}
              >
                <Activity className="h-4 w-4" />
                Analyze sample
              </Button>
            )}
            <RefreshButton
              label="Refresh status"
              disabled={busyAction !== null}
              onRefresh={loadRecords}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>
              Saved sample status:{" "}
              {confirmedSample ? (
                <Badge variant="success">Confirmed &amp; ready to analyze</Badge>
              ) : pendingSample ? (
                <Badge variant="warning">Uploaded (awaiting anchor / finality)</Badge>
              ) : (
                <Badge variant="secondary">Not uploaded yet</Badge>
              )}
            </span>
            {lastTxHash && <TxLink hash={lastTxHash} />}
          </div>
        </CardContent>
      </Card>

      {!days ? (
        <Card>
          <CardContent className="py-12">
            <EmptyState
              icon={<HeartPulse className="h-8 w-8" />}
              title="No decrypted sample loaded"
              description={
                confirmedSample || isDemo
                  ? 'Click "Analyze sample" above to view daily steps, sleep, and heart-rate trends.'
                  : 'Click "Load sample data" above to save the sample Fitbit dataset first.'
              }
            />
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Footprints className="h-4 w-4 text-primary" />
                  <CardTitle>Daily Steps</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="date" tick={axisTick} />
                    <YAxis tick={axisTick} />
                    <Tooltip {...tooltipProps} />
                    <Bar dataKey="steps" name="Steps" fill={chartColors.primary} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Moon className="h-4 w-4 text-primary" />
                  <CardTitle>Sleep Duration (Minutes)</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="date" tick={axisTick} />
                    <YAxis tick={axisTick} />
                    <Tooltip {...tooltipProps} />
                    <Bar
                      dataKey="sleepMinutes"
                      name="Sleep (min)"
                      fill={chartColors.violet}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <HeartPulse className="h-4 w-4 text-destructive" />
                <CardTitle>Heart Rate (BPM)</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={axisTick} />
                  <YAxis tick={axisTick} domain={["auto", "auto"]} />
                  <Tooltip {...tooltipProps} />
                  <Line
                    type="monotone"
                    dataKey="meanBpm"
                    name="Mean BPM"
                    stroke={chartColors.danger}
                    strokeWidth={2}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="restingBpm"
                    name="Resting Estimate"
                    stroke={chartColors.success}
                    strokeWidth={2}
                    connectNulls={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          {/* Daily table */}
          <Card>
            <CardHeader>
              <CardTitle>Daily Readings</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Steps</th>
                      <th className="px-3 py-2">Sleep (min)</th>
                      <th className="px-3 py-2">Mean BPM</th>
                      <th className="px-3 py-2">Min BPM</th>
                      <th className="px-3 py-2">Max BPM</th>
                      <th className="px-3 py-2">Resting Est.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {days.map((day) => {
                      const summary = summarizeHeartRate(day.heartRate);
                      return (
                        <tr key={day.date} className="border-b border-border">
                          <td className="px-3 py-2 font-mono text-xs font-medium">{day.date}</td>
                          <td className="px-3 py-2">
                            {day.steps !== undefined ? day.steps.toLocaleString() : "—"}
                          </td>
                          <td className="px-3 py-2">{day.sleepMinutes ?? "—"}</td>
                          <td className="px-3 py-2">{summary ? summary.mean.toFixed(1) : "—"}</td>
                          <td className="px-3 py-2">{summary?.minimum ?? "—"}</td>
                          <td className="px-3 py-2">{summary?.maximum ?? "—"}</td>
                          <td className="px-3 py-2">
                            {summary?.restingEstimate ? summary.restingEstimate.toFixed(1) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </MotionFade>
  );
}
