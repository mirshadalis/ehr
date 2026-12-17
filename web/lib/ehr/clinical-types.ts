import type { Address } from "viem";

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function utcTodayKey(ref: Date = new Date()): string {
  const y = ref.getUTCFullYear();
  const m = String(ref.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ref.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function utcDateDaysAgo(daysAgo: number, ref: Date = new Date()): Date {
  return new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate() - daysAgo));
}

function isoDateDaysAgo(daysAgo: number, ref: Date = new Date()): string {
  return utcTodayKey(utcDateDaysAgo(daysAgo, ref));
}

function shortDayDaysAgo(daysAgo: number, ref: Date = new Date()): string {
  const d = utcDateDaysAgo(daysAgo, ref);
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, "0")}`;
}

function shortMonthMonthsAgo(monthsAgo: number, ref: Date = new Date()): string {
  const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - monthsAgo, 1));
  return SHORT_MONTHS[d.getUTCMonth()];
}

// Extensible clinical chart metadata ready to bind to future backend endpoints
export type PatientClinicalSummary = {
  wallet: Address;
  mrn: string;
  name: string;
  age: number;
  sex: "Female" | "Male" | "Other";
  bloodType: string;
  allergies: string[];
  conditions: string[];
  activeMedications: { name: string; dose: string; frequency: string; prescriber: string }[];
  lastVisit: string;
  riskLevel: "Low" | "Moderate" | "Elevated";
  vitalsHistory: {
    date: string;
    systolic: number;
    diastolic: number;
    heartRate: number;
    spo2: number;
    glucoseMgDl: number;
  }[];
  activityHistory: {
    date: string;
    steps: number | null;
    sleepMin: number | null;
  }[];
  labTrends: {
    date: string;
    hba1c: number;
    ldl: number;
    hemoglobin: number;
  }[];
};

function buildDemoClinicalPatients(ref: Date = new Date()): PatientClinicalSummary[] {
  return [
    {
      wallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      mrn: "MRN-40219",
      name: "Alex Rivera",
      age: 34,
      sex: "Male",
      bloodType: "O+",
      allergies: ["Penicillin"],
      conditions: ["Mild Vitamin D Deficiency", "Seasonal Allergic Rhinitis"],
      activeMedications: [
        { name: "Vitamin D3", dose: "2000 IU", frequency: "Once daily", prescriber: "Dr. Elena Vasquez" },
        { name: "Cetirizine", dose: "10 mg", frequency: "PRN daily", prescriber: "Dr. Elena Vasquez" },
      ],
      lastVisit: isoDateDaysAgo(5, ref),
      riskLevel: "Low",
      vitalsHistory: [
        { date: shortDayDaysAgo(74, ref), systolic: 122, diastolic: 78, heartRate: 64, spo2: 99, glucoseMgDl: 94 },
        { date: shortDayDaysAgo(56, ref), systolic: 120, diastolic: 76, heartRate: 62, spo2: 99, glucoseMgDl: 92 },
        { date: shortDayDaysAgo(38, ref), systolic: 118, diastolic: 75, heartRate: 61, spo2: 98, glucoseMgDl: 90 },
        { date: shortDayDaysAgo(21, ref), systolic: 121, diastolic: 77, heartRate: 63, spo2: 99, glucoseMgDl: 93 },
        { date: shortDayDaysAgo(5, ref), systolic: 117, diastolic: 74, heartRate: 60, spo2: 99, glucoseMgDl: 91 },
      ],
      activityHistory: [
        { date: shortDayDaysAgo(7, ref), steps: 11596, sleepMin: 441 },
        { date: shortDayDaysAgo(6, ref), steps: 4832, sleepMin: 455 },
        { date: shortDayDaysAgo(5, ref), steps: 17022, sleepMin: 357 },
        { date: shortDayDaysAgo(4, ref), steps: null, sleepMin: null },
        { date: shortDayDaysAgo(3, ref), steps: 16556, sleepMin: 377 },
        { date: shortDayDaysAgo(2, ref), steps: 5771, sleepMin: 510 },
        { date: shortDayDaysAgo(1, ref), steps: 8940, sleepMin: 468 },
      ],
      labTrends: [
        { date: shortMonthMonthsAgo(6, ref), hba1c: 5.5, ldl: 108, hemoglobin: 14.0 },
        { date: shortMonthMonthsAgo(3, ref), hba1c: 5.4, ldl: 101, hemoglobin: 14.1 },
        { date: shortMonthMonthsAgo(0, ref), hba1c: 5.3, ldl: 96, hemoglobin: 14.2 },
      ],
    },
    {
      wallet: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      mrn: "MRN-40884",
      name: "Maya Lin",
      age: 52,
      sex: "Female",
      bloodType: "A+",
      allergies: ["Sulfa drugs", "Latex"],
      conditions: ["Essential Hypertension (Stage 1)", "Hyperlipidemia"],
      activeMedications: [
        { name: "Lisinopril", dose: "10 mg", frequency: "Once daily", prescriber: "Dr. Elena Vasquez" },
        { name: "Atorvastatin", dose: "20 mg", frequency: "At bedtime", prescriber: "Dr. Marcus Okafor" },
      ],
      lastVisit: isoDateDaysAgo(3, ref),
      riskLevel: "Moderate",
      vitalsHistory: [
        { date: shortDayDaysAgo(71, ref), systolic: 142, diastolic: 90, heartRate: 76, spo2: 98, glucoseMgDl: 106 },
        { date: shortDayDaysAgo(54, ref), systolic: 138, diastolic: 88, heartRate: 74, spo2: 98, glucoseMgDl: 104 },
        { date: shortDayDaysAgo(34, ref), systolic: 134, diastolic: 84, heartRate: 72, spo2: 99, glucoseMgDl: 102 },
        { date: shortDayDaysAgo(17, ref), systolic: 131, diastolic: 82, heartRate: 71, spo2: 98, glucoseMgDl: 101 },
        { date: shortDayDaysAgo(3, ref), systolic: 128, diastolic: 80, heartRate: 70, spo2: 99, glucoseMgDl: 99 },
      ],
      activityHistory: [
        { date: shortDayDaysAgo(7, ref), steps: 6200, sleepMin: 410 },
        { date: shortDayDaysAgo(6, ref), steps: 7150, sleepMin: 425 },
        { date: shortDayDaysAgo(5, ref), steps: 5400, sleepMin: 390 },
        { date: shortDayDaysAgo(4, ref), steps: 8100, sleepMin: 438 },
        { date: shortDayDaysAgo(3, ref), steps: 6900, sleepMin: 420 },
        { date: shortDayDaysAgo(2, ref), steps: 7450, sleepMin: 445 },
        { date: shortDayDaysAgo(1, ref), steps: 8320, sleepMin: 450 },
      ],
      labTrends: [
        { date: shortMonthMonthsAgo(6, ref), hba1c: 5.9, ldl: 152, hemoglobin: 12.8 },
        { date: shortMonthMonthsAgo(3, ref), hba1c: 5.8, ldl: 134, hemoglobin: 12.9 },
        { date: shortMonthMonthsAgo(0, ref), hba1c: 5.7, ldl: 118, hemoglobin: 13.1 },
      ],
    },
    {
      wallet: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      mrn: "MRN-41502",
      name: "David Park",
      age: 61,
      sex: "Male",
      bloodType: "B-",
      allergies: ["None known"],
      conditions: ["Type 2 Diabetes Mellitus", "Peripheral Neuropathy"],
      activeMedications: [
        { name: "Metformin", dose: "500 mg", frequency: "Twice daily", prescriber: "Dr. Elena Vasquez" },
        { name: "Empagliflozin", dose: "10 mg", frequency: "Once daily", prescriber: "Dr. Elena Vasquez" },
      ],
      lastVisit: isoDateDaysAgo(2, ref),
      riskLevel: "Elevated",
      vitalsHistory: [
        { date: shortDayDaysAgo(76, ref), systolic: 136, diastolic: 85, heartRate: 79, spo2: 97, glucoseMgDl: 158 },
        { date: shortDayDaysAgo(58, ref), systolic: 138, diastolic: 86, heartRate: 80, spo2: 97, glucoseMgDl: 164 },
        { date: shortDayDaysAgo(40, ref), systolic: 134, diastolic: 83, heartRate: 77, spo2: 98, glucoseMgDl: 149 },
        { date: shortDayDaysAgo(22, ref), systolic: 135, diastolic: 84, heartRate: 78, spo2: 97, glucoseMgDl: 144 },
        { date: shortDayDaysAgo(2, ref), systolic: 132, diastolic: 82, heartRate: 75, spo2: 98, glucoseMgDl: 138 },
      ],
      activityHistory: [
        { date: shortDayDaysAgo(7, ref), steps: 4100, sleepMin: 380 },
        { date: shortDayDaysAgo(6, ref), steps: 3850, sleepMin: 365 },
        { date: shortDayDaysAgo(5, ref), steps: 5200, sleepMin: 405 },
        { date: shortDayDaysAgo(4, ref), steps: 4600, sleepMin: 392 },
        { date: shortDayDaysAgo(3, ref), steps: null, sleepMin: null },
        { date: shortDayDaysAgo(2, ref), steps: 5100, sleepMin: 415 },
        { date: shortDayDaysAgo(1, ref), steps: 5890, sleepMin: 422 },
      ],
      labTrends: [
        { date: shortMonthMonthsAgo(6, ref), hba1c: 7.8, ldl: 129, hemoglobin: 13.7 },
        { date: shortMonthMonthsAgo(3, ref), hba1c: 7.4, ldl: 121, hemoglobin: 13.8 },
        { date: shortMonthMonthsAgo(0, ref), hba1c: 7.0, ldl: 114, hemoglobin: 13.9 },
      ],
    },
  ];
}

let cachedPatientsKey = "";
let cachedPatients: PatientClinicalSummary[] = [];

export function getDemoClinicalPatients(): PatientClinicalSummary[] {
  const now = new Date();
  const key = utcTodayKey(now);
  if (key !== cachedPatientsKey) {
    cachedPatients = buildDemoClinicalPatients(now);
    cachedPatientsKey = key;
  }
  return cachedPatients;
}

export const DEMO_CLINICAL_PATIENTS: PatientClinicalSummary[] = getDemoClinicalPatients();

export function findDemoPatient(wallet: string): PatientClinicalSummary | undefined {
  return getDemoClinicalPatients().find((p) => p.wallet.toLowerCase() === wallet.toLowerCase());
}

export type DoctorDirectoryMeta = {
  specialty: string;
  department: string;
  experience: string;
};

export const DEMO_DOCTOR_META: Record<string, DoctorDirectoryMeta> = {
  "0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc": {
    specialty: "Internal Medicine",
    department: "Primary & Preventive Care",
    experience: "12 yrs",
  },
  "0x90f79bf6eb2c4f870365e785982e1f101e93b906": {
    specialty: "Cardiology",
    department: "Cardiovascular Diagnostics",
    experience: "15 yrs",
  },
  "0x70997970c51812dc3a010c7d01b50e0d17dc79c8": {
    specialty: "Endocrinology",
    department: "Metabolic & Diabetes Clinic",
    experience: "9 yrs",
  },
  "0x15d34aaf54267db7d7c367839aaf71a00a2c6a65": {
    specialty: "Pulmonology",
    department: "Respiratory Care",
    experience: "8 yrs",
  },
  "0x9965507d1a55bcc2695c58ba16fb37d819b0a4dd": {
    specialty: "Family Medicine",
    department: "Outpatient Clinic",
    experience: "10 yrs",
  },
};

export function findDoctorMeta(wallet: string): DoctorDirectoryMeta | undefined {
  return DEMO_DOCTOR_META[wallet.toLowerCase()];
}

export type SoapTemplate = {
  id: string;
  label: string;
  subtitle: string;
  chiefComplaint: string;
  subjective: string;
  objective: string;
  assessment: string;
  plan: string;
};

export const SOAP_TEMPLATES: SoapTemplate[] = [
  {
    id: "hypertension",
    label: "Hypertension Follow-up",
    subtitle: "BP monitoring & antihypertensive titration",
    chiefComplaint: "Quarterly blood pressure follow-up",
    subjective:
      "Patient reports good adherence to daily antihypertensive therapy. Denies headaches, chest pain, dyspnea, or dizziness. Home BP log averaging 126/80 mmHg.",
    objective:
      "BP 128/80 mmHg (seated, left arm), HR 70 bpm regular, SpO2 99% RA. Lungs clear to auscultation bilaterally; no peripheral edema.",
    assessment: "Essential hypertension (I10), well controlled on current regimen.",
    plan: "Continue current antihypertensive dose. Maintain low-sodium DASH diet and 150 min/week aerobic activity. Repeat BMP and follow up in 3 months.",
  },
  {
    id: "diabetes",
    label: "Type 2 Diabetes Review",
    subtitle: "Glycemic control, HbA1c & foot screening",
    chiefComplaint: "Routine Type 2 diabetes management",
    subjective:
      "Tolerating oral hypoglycemic medications without GI side effects or hypoglycemic episodes. Morning fasting fingersticks range 115–138 mg/dL.",
    objective:
      "BP 132/82 mmHg, HR 75 bpm, BMI 27.4. Monofilament foot exam intact bilaterally. Recent HbA1c 7.0% (improved from 7.4%).",
    assessment: "Type 2 diabetes mellitus without acute complications (E11.9), improving.",
    plan: "Continue current dual therapy. Reinforce carbohydrate portioning and post-meal walking. Order quarterly HbA1c and annual dilated retinal exam.",
  },
  {
    id: "annual",
    label: "Annual Wellness Physical",
    subtitle: "Preventive screening, labs & immunization check",
    chiefComplaint: "Annual preventive physical examination",
    subjective:
      "Feels well overall with stable energy and sleep. No acute cardiopulmonary, GI, or neurological complaints.",
    objective:
      "BP 118/74 mmHg, HR 62 bpm, SpO2 99% RA, Temp 98.4°F. General exam unremarkable across cardiovascular, pulmonary, and abdominal systems.",
    assessment: "Healthy adult presenting for routine preventive care (Z00.00).",
    plan: "Order CBC, CMP, fasting lipid panel, and Vitamin D. Update seasonal influenza immunization. Routine follow-up in 12 months.",
  },
  {
    id: "respiratory",
    label: "Upper Respiratory Evaluation",
    subtitle: "Acute cough / sinus symptoms workup",
    chiefComplaint: "5-day history of nasal congestion and mild cough",
    subjective:
      "Gradual onset rhinorrhea, sore throat, and dry cough. No high fever, hemoptysis, or shortness of breath.",
    objective:
      "Afebrile (98.7°F), HR 74 bpm, SpO2 99% RA. Mild pharyngeal erythema without exudate; lungs clear bilaterally without wheezes or crackles.",
    assessment: "Acute viral upper respiratory tract infection (J06.9).",
    plan: "Supportive care with hydration, saline nasal spray, and honey/dextromethorphan PRN. Return immediately for fever >101.5°F or worsening dyspnea.",
  },
];

export type MedicationPreset = {
  id: string;
  name: string;
  dose: string;
  frequency: string;
  duration: string;
  refills: string;
  notes: string;
  category: string;
};

export const MEDICATION_PRESETS: MedicationPreset[] = [
  {
    id: "lisinopril-10",
    name: "Lisinopril",
    dose: "10 mg",
    frequency: "Once daily in the morning",
    duration: "90 days",
    refills: "3",
    notes: "Monitor home blood pressure twice weekly; report dry cough or dizziness.",
    category: "Antihypertensive",
  },
  {
    id: "metformin-500",
    name: "Metformin ER",
    dose: "500 mg",
    frequency: "Twice daily with meals",
    duration: "90 days",
    refills: "3",
    notes: "Take with breakfast and dinner to minimize GI upset.",
    category: "Glycemic",
  },
  {
    id: "atorvastatin-20",
    name: "Atorvastatin",
    dose: "20 mg",
    frequency: "Once daily at bedtime",
    duration: "90 days",
    refills: "3",
    notes: "Repeat fasting lipid panel in 12 weeks; report unexplained muscle aches.",
    category: "Lipid-lowering",
  },
  {
    id: "empagliflozin-10",
    name: "Empagliflozin",
    dose: "10 mg",
    frequency: "Once daily in the morning",
    duration: "90 days",
    refills: "3",
    notes: "Maintain adequate daily hydration.",
    category: "SGLT2 Inhibitor",
  },
  {
    id: "vitd-2000",
    name: "Vitamin D3 (Cholecalciferol)",
    dose: "2000 IU",
    frequency: "Once daily with food",
    duration: "90 days",
    refills: "3",
    notes: "Take with a meal containing healthy fats for optimal absorption.",
    category: "Supplement",
  },
  {
    id: "cetirizine-10",
    name: "Cetirizine",
    dose: "10 mg",
    frequency: "Once daily as needed",
    duration: "30 days",
    refills: "2",
    notes: "May take in the evening if mild drowsiness occurs.",
    category: "Antihistamine",
  },
];

export type AdminAppointmentTrendPoint = {
  day: string;
  completed: number;
  booked: number;
  cancelled: number;
  revenueEth: number;
};

const ADMIN_APPOINTMENT_TREND_BASE = [
  { daysAgo: 12, completed: 5, booked: 3, cancelled: 1, revenueEth: 0.044 },
  { daysAgo: 11, completed: 6, booked: 4, cancelled: 0, revenueEth: 0.056 },
  { daysAgo: 10, completed: 4, booked: 3, cancelled: 1, revenueEth: 0.039 },
  { daysAgo: 9, completed: 7, booked: 4, cancelled: 1, revenueEth: 0.064 },
  { daysAgo: 8, completed: 6, booked: 3, cancelled: 0, revenueEth: 0.053 },
  { daysAgo: 7, completed: 8, booked: 5, cancelled: 1, revenueEth: 0.072 },
  { daysAgo: 6, completed: 7, booked: 4, cancelled: 0, revenueEth: 0.061 },
  { daysAgo: 5, completed: 9, booked: 5, cancelled: 1, revenueEth: 0.081 },
  { daysAgo: 4, completed: 8, booked: 4, cancelled: 1, revenueEth: 0.069 },
  { daysAgo: 3, completed: 10, booked: 6, cancelled: 0, revenueEth: 0.092 },
  { daysAgo: 2, completed: 9, booked: 5, cancelled: 1, revenueEth: 0.083 },
  { daysAgo: 1, completed: 11, booked: 6, cancelled: 1, revenueEth: 0.098 },
] as const;

let cachedApptTrendKey = "";
let cachedApptTrend: AdminAppointmentTrendPoint[] = [];

export function getAdminAppointmentTrend(): AdminAppointmentTrendPoint[] {
  const now = new Date();
  const key = utcTodayKey(now);
  if (key !== cachedApptTrendKey) {
    cachedApptTrend = ADMIN_APPOINTMENT_TREND_BASE.map(({ daysAgo, ...rest }) => ({
      day: shortDayDaysAgo(daysAgo, now),
      ...rest,
    }));
    cachedApptTrendKey = key;
  }
  return cachedApptTrend;
}

export const ADMIN_APPOINTMENT_TREND: AdminAppointmentTrendPoint[] = getAdminAppointmentTrend();

export const ADMIN_TOP_DEPARTMENTS = [
  { name: "Cardiology", appointments: 48, revenueEth: 0.384, color: "#2E37A4" },
  { name: "Internal Medicine", appointments: 42, revenueEth: 0.21, color: "#00D3C7" },
  { name: "Endocrinology", appointments: 31, revenueEth: 0.186, color: "#6DA6F2" },
];

export const ADMIN_INCOME_BY_TREATMENT = [
  { treatment: "Cardiology Consult", appointments: 32, revenueEth: 0.256 },
  { treatment: "Internal Medicine", appointments: 28, revenueEth: 0.14 },
  { treatment: "Endocrinology Review", appointments: 22, revenueEth: 0.132 },
  { treatment: "Cardiac Diagnostics", appointments: 16, revenueEth: 0.128 },
  { treatment: "Preventive Wellness", appointments: 14, revenueEth: 0.07 },
  { treatment: "Metabolic Follow-Up", appointments: 9, revenueEth: 0.054 },
];

export type AdminDoctorStat = {
  wallet: Address;
  availability: "Available" | "In Session" | "Pending";
  shift: string;
  openSlots: number;
  completedVisits: number;
  activePatients: number;
  feeEth: number;
  incomeEth: number;
};

export const ADMIN_DOCTOR_STATS: AdminDoctorStat[] = [
  {
    wallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    availability: "Available",
    shift: "09:00 AM – 05:00 PM",
    openSlots: 6,
    completedVisits: 42,
    activePatients: 14,
    feeEth: 0.005,
    incomeEth: 0.21,
  },
  {
    wallet: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    availability: "In Session",
    shift: "10:00 AM – 06:00 PM",
    openSlots: 4,
    completedVisits: 48,
    activePatients: 16,
    feeEth: 0.008,
    incomeEth: 0.384,
  },
  {
    wallet: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    availability: "Available",
    shift: "08:30 AM – 04:30 PM",
    openSlots: 5,
    completedVisits: 31,
    activePatients: 11,
    feeEth: 0.006,
    incomeEth: 0.186,
  },
  {
    wallet: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    availability: "Pending",
    shift: "Onboarding",
    openSlots: 0,
    completedVisits: 0,
    activePatients: 0,
    feeEth: 0.006,
    incomeEth: 0,
  },
  {
    wallet: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dd",
    availability: "Pending",
    shift: "Onboarding",
    openSlots: 0,
    completedVisits: 0,
    activePatients: 0,
    feeEth: 0.007,
    incomeEth: 0,
  },
];

export type AdminPlatformTrendPoint = {
  day: string;
  records: number;
  grants: number;
  bookings: number;
};

const ADMIN_PLATFORM_TREND_BASE = [
  { daysAgo: 14, records: 14, grants: 9, bookings: 6 },
  { daysAgo: 13, records: 19, grants: 11, bookings: 8 },
  { daysAgo: 12, records: 16, grants: 10, bookings: 7 },
  { daysAgo: 11, records: 22, grants: 15, bookings: 10 },
  { daysAgo: 10, records: 18, grants: 12, bookings: 9 },
  { daysAgo: 9, records: 27, grants: 18, bookings: 13 },
  { daysAgo: 8, records: 24, grants: 16, bookings: 11 },
  { daysAgo: 7, records: 31, grants: 21, bookings: 14 },
  { daysAgo: 6, records: 28, grants: 19, bookings: 12 },
  { daysAgo: 5, records: 35, grants: 24, bookings: 17 },
  { daysAgo: 4, records: 33, grants: 22, bookings: 15 },
  { daysAgo: 3, records: 41, grants: 29, bookings: 19 },
  { daysAgo: 2, records: 38, grants: 27, bookings: 18 },
  { daysAgo: 1, records: 46, grants: 32, bookings: 21 },
] as const;

let cachedPlatformTrendKey = "";
let cachedPlatformTrend: AdminPlatformTrendPoint[] = [];

export function getAdminPlatformTrend(): AdminPlatformTrendPoint[] {
  const now = new Date();
  const key = utcTodayKey(now);
  if (key !== cachedPlatformTrendKey) {
    cachedPlatformTrend = ADMIN_PLATFORM_TREND_BASE.map(({ daysAgo, ...rest }) => ({
      day: shortDayDaysAgo(daysAgo, now),
      ...rest,
    }));
    cachedPlatformTrendKey = key;
  }
  return cachedPlatformTrend;
}

export const ADMIN_PLATFORM_TREND: AdminPlatformTrendPoint[] = getAdminPlatformTrend();

export const ADMIN_ESCROW_VOLUME = [
  { status: "Completed", count: 42, eth: 0.24 },
  { status: "Booked", count: 16, eth: 0.095 },
  { status: "Claimed", count: 9, eth: 0.052 },
  { status: "Cancelled", count: 7, eth: 0.039 },
  { status: "Disputed", count: 2, eth: 0.014 },
];
