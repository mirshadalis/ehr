import type { Address } from "viem";

export type ClinicalVitalReading = {
  id: string;
  patientWallet: Address | string;
  authorWallet: Address | string;
  authorName: string | null;
  recordedAt: string;
  systolic: number | null;
  diastolic: number | null;
  heartRate: number | null;
  spo2: number | null;
  temperatureC: number | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  glucoseMgDl: number | null;
  notes: string | null;
};

export type ClinicalVitalsSummary = {
  recordedAt: string | null;
  systolic: number | null;
  diastolic: number | null;
  heartRate: number | null;
  spo2: number | null;
  temperatureC: number | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  glucoseMgDl: number | null;
};

export type ClinicalVitalsResponse = {
  latest: ClinicalVitalReading | null;
  summary: ClinicalVitalsSummary;
  history: ClinicalVitalReading[];
};

export type CreateVitalInput = {
  patient?: string;
  recordedAt?: string;
  systolic?: number | null;
  diastolic?: number | null;
  heartRate?: number | null;
  spo2?: number | null;
  temperatureC?: number | null;
  weightKg?: number | null;
  heightCm?: number | null;
  glucoseMgDl?: number | null;
  notes?: string | null;
};

export function computeVitalBmi(weightKg: number | null, heightCm: number | null): number | null {
  if (weightKg === null || heightCm === null || heightCm <= 0) return null;
  const meters = heightCm / 100;
  return Math.round((weightKg / (meters * meters)) * 10) / 10;
}

export function buildVitalsSummary(readings: ClinicalVitalReading[]): ClinicalVitalsSummary {
  let systolic: number | null = null;
  let diastolic: number | null = null;
  let heartRate: number | null = null;
  let spo2: number | null = null;
  let temperatureC: number | null = null;
  let weightKg: number | null = null;
  let heightCm: number | null = null;
  let glucoseMgDl: number | null = null;
  let recordedAt: string | null = readings[0]?.recordedAt ?? null;

  for (const r of readings) {
    if (systolic === null && r.systolic !== null && r.diastolic !== null) {
      systolic = r.systolic;
      diastolic = r.diastolic;
    }
    if (heartRate === null && r.heartRate !== null) heartRate = r.heartRate;
    if (spo2 === null && r.spo2 !== null) spo2 = r.spo2;
    if (temperatureC === null && r.temperatureC !== null) temperatureC = r.temperatureC;
    if (weightKg === null && r.weightKg !== null) weightKg = r.weightKg;
    if (heightCm === null && r.heightCm !== null) heightCm = r.heightCm;
    if (glucoseMgDl === null && r.glucoseMgDl !== null) glucoseMgDl = r.glucoseMgDl;
    if (!recordedAt) recordedAt = r.recordedAt;
  }

  return {
    recordedAt,
    systolic,
    diastolic,
    heartRate,
    spo2,
    temperatureC,
    weightKg,
    heightCm,
    bmi: computeVitalBmi(weightKg, heightCm),
    glucoseMgDl,
  };
}
