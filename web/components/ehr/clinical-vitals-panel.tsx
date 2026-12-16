"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Droplets,
  Gauge,
  HeartPulse,
  Plus,
  Ruler,
  Scale,
  Thermometer,
  Wind,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui";
import { jsonRequest } from "@/lib/ehr/api-url";
import {
  computeVitalBmi,
  type ClinicalVitalReading,
  type ClinicalVitalsSummary,
  type CreateVitalInput,
} from "@/lib/ehr/vitals-types";

export interface ClinicalVitalsStripProps {
  summary: ClinicalVitalsSummary | null;
  loading?: boolean;
  onLogClick?: () => void;
  showFullLink?: boolean;
}

export function ClinicalVitalsStrip({
  summary,
  loading = false,
  onLogClick,
  showFullLink = false,
}: ClinicalVitalsStripProps) {
  const tiles = [
    {
      label: "Weight",
      value: summary?.weightKg != null ? `${summary.weightKg} kg` : "—",
      icon: Scale,
      accent: "bg-[#2E37A4] text-white",
    },
    {
      label: "Height",
      value: summary?.heightCm != null ? `${summary.heightCm} cm` : "—",
      icon: Ruler,
      accent: "bg-[#2F80ED] text-white",
    },
    {
      label: "BMI",
      value: summary?.bmi != null ? `${summary.bmi} kg/m²` : "—",
      icon: Activity,
      accent: "bg-[#0E9384] text-white",
    },
    {
      label: "Pulse",
      value: summary?.heartRate != null ? `${summary.heartRate} bpm` : "—",
      icon: HeartPulse,
      accent: "bg-[#EF1E1E] text-white",
    },
    {
      label: "SpO2",
      value: summary?.spo2 != null ? `${summary.spo2}%` : "—",
      icon: Wind,
      accent: "bg-[#06AED4] text-white",
    },
    {
      label: "Temperature",
      value: summary?.temperatureC != null ? `${summary.temperatureC} °C` : "—",
      icon: Thermometer,
      accent: "bg-[#F36C3D] text-white",
    },
  ];

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Vitals</CardTitle>
            {summary?.systolic != null && summary?.diastolic != null && (
              <Badge variant="default" className="gap-1">
                <Gauge className="h-3 w-3" />
                BP {summary.systolic}/{summary.diastolic} mmHg
              </Badge>
            )}
            {summary?.glucoseMgDl != null && (
              <Badge variant="cyan" className="gap-1">
                <Droplets className="h-3 w-3" />
                Glucose {summary.glucoseMgDl} mg/dL
              </Badge>
            )}
          </div>
          <CardDescription>
            {summary?.recordedAt
              ? `Last recorded ${new Date(summary.recordedAt).toLocaleString([], {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}`
              : "Record your baseline vitals to track changes over time"}
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onLogClick && (
            <Button size="sm" onClick={onLogClick}>
              <Plus className="h-3.5 w-3.5" />
              Log Vitals
            </Button>
          )}
          {showFullLink && (
            <Link href="/vitals">
              <Button size="sm" variant="outline">
                Vitals History
              </Button>
            </Link>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {tiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <div
                key={tile.label}
                className="flex items-center gap-3 rounded-[6px] border border-border bg-muted/35 p-3 transition-colors hover:border-primary/35 hover:bg-card"
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow-xs ${tile.accent}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-medium text-muted-foreground">
                    {tile.label}
                  </p>
                  <p className="mt-0.5 truncate text-sm font-bold text-foreground tabular-nums">
                    {loading ? "…" : tile.value}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

export interface RecordVitalsModalProps {
  open: boolean;
  onClose: () => void;
  patientWallet?: string;
  requestJson: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  handleApiError: (err: unknown) => string;
  onSaved: (reading: ClinicalVitalReading) => void;
}

export function RecordVitalsModal({
  open,
  onClose,
  patientWallet,
  requestJson,
  handleApiError,
  onSaved,
}: RecordVitalsModalProps) {
  const [systolic, setSystolic] = useState("");
  const [diastolic, setDiastolic] = useState("");
  const [heartRate, setHeartRate] = useState("");
  const [spo2, setSpo2] = useState("");
  const [temperatureC, setTemperatureC] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [glucoseMgDl, setGlucoseMgDl] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const parsedWeight = weightKg.trim() ? Number(weightKg) : null;
  const parsedHeight = heightCm.trim() ? Number(heightCm) : null;
  const liveBmi =
    parsedWeight !== null &&
    parsedHeight !== null &&
    Number.isFinite(parsedWeight) &&
    Number.isFinite(parsedHeight)
      ? computeVitalBmi(parsedWeight, parsedHeight)
      : null;

  function parseOptionalNumber(raw: string, integer: boolean): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return null;
    return integer ? Math.round(n) : Math.round(n * 10) / 10;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload: CreateVitalInput = {
      ...(patientWallet ? { patient: patientWallet } : {}),
      systolic: parseOptionalNumber(systolic, true),
      diastolic: parseOptionalNumber(diastolic, true),
      heartRate: parseOptionalNumber(heartRate, true),
      spo2: parseOptionalNumber(spo2, true),
      temperatureC: parseOptionalNumber(temperatureC, false),
      weightKg: parseOptionalNumber(weightKg, false),
      heightCm: parseOptionalNumber(heightCm, false),
      glucoseMgDl: parseOptionalNumber(glucoseMgDl, true),
      notes: notes.trim() || null,
    };

    if ((payload.systolic === null) !== (payload.diastolic === null)) {
      toast.error("Enter both systolic and diastolic blood pressure values.");
      return;
    }
    if (
      payload.systolic === null &&
      payload.heartRate === null &&
      payload.spo2 === null &&
      payload.temperatureC === null &&
      payload.weightKg === null &&
      payload.heightCm === null &&
      payload.glucoseMgDl === null
    ) {
      toast.error("Enter at least one vital sign measurement.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await requestJson<ClinicalVitalReading>(
        "/vitals",
        jsonRequest("POST", payload),
      );
      toast.success("Vital signs saved.");
      setSystolic("");
      setDiastolic("");
      setHeartRate("");
      setSpo2("");
      setTemperatureC("");
      setWeightKg("");
      setHeightCm("");
      setGlucoseMgDl("");
      setNotes("");
      onSaved(created);
      onClose();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Record clinical vitals"
        className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground">Log Clinical Vital Signs</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Saved directly to your clinical vitals log. Leave any unmeasured field blank.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Systolic BP (mmHg)"
              type="number"
              min={50}
              max={260}
              placeholder="118"
              value={systolic}
              onChange={(e) => setSystolic(e.target.value)}
            />
            <Input
              label="Diastolic BP (mmHg)"
              type="number"
              min={30}
              max={180}
              placeholder="76"
              value={diastolic}
              onChange={(e) => setDiastolic(e.target.value)}
            />
            <Input
              label="Heart Rate / Pulse (bpm)"
              type="number"
              min={25}
              max={240}
              placeholder="68"
              value={heartRate}
              onChange={(e) => setHeartRate(e.target.value)}
            />
            <Input
              label="SpO2 (%)"
              type="number"
              min={50}
              max={100}
              placeholder="99"
              value={spo2}
              onChange={(e) => setSpo2(e.target.value)}
            />
            <Input
              label="Temperature (°C)"
              type="number"
              step="0.1"
              min={30}
              max={45}
              placeholder="36.7"
              value={temperatureC}
              onChange={(e) => setTemperatureC(e.target.value)}
            />
            <Input
              label="Blood Glucose (mg/dL)"
              type="number"
              min={20}
              max={700}
              placeholder="92"
              value={glucoseMgDl}
              onChange={(e) => setGlucoseMgDl(e.target.value)}
            />
            <Input
              label="Weight (kg)"
              type="number"
              step="0.1"
              min={1}
              max={400}
              placeholder="73.5"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
            />
            <Input
              label="Height (cm)"
              type="number"
              step="0.1"
              min={30}
              max={260}
              placeholder="176"
              value={heightCm}
              onChange={(e) => setHeightCm(e.target.value)}
            />
          </div>

          {liveBmi !== null && (
            <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs">
              <span className="text-muted-foreground">Calculated BMI</span>
              <strong className="font-mono text-foreground">{liveBmi} kg/m²</strong>
            </div>
          )}

          <Input
            label="Notes (optional)"
            maxLength={280}
            placeholder="e.g. Resting morning measurement"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={submitting}>
              Save Vitals
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
