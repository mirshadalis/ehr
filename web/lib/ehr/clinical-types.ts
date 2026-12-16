import type { Address } from "viem";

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

export const DEMO_CLINICAL_PATIENTS: PatientClinicalSummary[] = [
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
    lastVisit: "2026-12-10",
    riskLevel: "Low",
    vitalsHistory: [
      { date: "Oct 02", systolic: 122, diastolic: 78, heartRate: 64, spo2: 99, glucoseMgDl: 94 },
      { date: "Oct 20", systolic: 120, diastolic: 76, heartRate: 62, spo2: 99, glucoseMgDl: 92 },
      { date: "Nov 08", systolic: 118, diastolic: 75, heartRate: 61, spo2: 98, glucoseMgDl: 90 },
      { date: "Nov 25", systolic: 121, diastolic: 77, heartRate: 63, spo2: 99, glucoseMgDl: 93 },
      { date: "Dec 10", systolic: 117, diastolic: 74, heartRate: 60, spo2: 99, glucoseMgDl: 91 },
    ],
    activityHistory: [
      { date: "Dec 08", steps: 11596, sleepMin: 441 },
      { date: "Dec 09", steps: 4832, sleepMin: 455 },
      { date: "Dec 10", steps: 17022, sleepMin: 357 },
      { date: "Dec 11", steps: null, sleepMin: null },
      { date: "Dec 12", steps: 16556, sleepMin: 377 },
      { date: "Dec 13", steps: 5771, sleepMin: 510 },
      { date: "Dec 14", steps: 8940, sleepMin: 468 },
    ],
    labTrends: [
      { date: "Jun", hba1c: 5.5, ldl: 108, hemoglobin: 14.0 },
      { date: "Sep", hba1c: 5.4, ldl: 101, hemoglobin: 14.1 },
      { date: "Dec", hba1c: 5.3, ldl: 96, hemoglobin: 14.2 },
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
    lastVisit: "2026-12-12",
    riskLevel: "Moderate",
    vitalsHistory: [
      { date: "Oct 05", systolic: 142, diastolic: 90, heartRate: 76, spo2: 98, glucoseMgDl: 106 },
      { date: "Oct 22", systolic: 138, diastolic: 88, heartRate: 74, spo2: 98, glucoseMgDl: 104 },
      { date: "Nov 11", systolic: 134, diastolic: 84, heartRate: 72, spo2: 99, glucoseMgDl: 102 },
      { date: "Nov 28", systolic: 131, diastolic: 82, heartRate: 71, spo2: 98, glucoseMgDl: 101 },
      { date: "Dec 12", systolic: 128, diastolic: 80, heartRate: 70, spo2: 99, glucoseMgDl: 99 },
    ],
    activityHistory: [
      { date: "Dec 08", steps: 6200, sleepMin: 410 },
      { date: "Dec 09", steps: 7150, sleepMin: 425 },
      { date: "Dec 10", steps: 5400, sleepMin: 390 },
      { date: "Dec 11", steps: 8100, sleepMin: 438 },
      { date: "Dec 12", steps: 6900, sleepMin: 420 },
      { date: "Dec 13", steps: 7450, sleepMin: 445 },
      { date: "Dec 14", steps: 8320, sleepMin: 450 },
    ],
    labTrends: [
      { date: "Jun", hba1c: 5.9, ldl: 152, hemoglobin: 12.8 },
      { date: "Sep", hba1c: 5.8, ldl: 134, hemoglobin: 12.9 },
      { date: "Dec", hba1c: 5.7, ldl: 118, hemoglobin: 13.1 },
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
    lastVisit: "2026-12-14",
    riskLevel: "Elevated",
    vitalsHistory: [
      { date: "Oct 01", systolic: 136, diastolic: 85, heartRate: 79, spo2: 97, glucoseMgDl: 158 },
      { date: "Oct 19", systolic: 138, diastolic: 86, heartRate: 80, spo2: 97, glucoseMgDl: 164 },
      { date: "Nov 06", systolic: 134, diastolic: 83, heartRate: 77, spo2: 98, glucoseMgDl: 149 },
      { date: "Nov 24", systolic: 135, diastolic: 84, heartRate: 78, spo2: 97, glucoseMgDl: 144 },
      { date: "Dec 14", systolic: 132, diastolic: 82, heartRate: 75, spo2: 98, glucoseMgDl: 138 },
    ],
    activityHistory: [
      { date: "Dec 08", steps: 4100, sleepMin: 380 },
      { date: "Dec 09", steps: 3850, sleepMin: 365 },
      { date: "Dec 10", steps: 5200, sleepMin: 405 },
      { date: "Dec 11", steps: 4600, sleepMin: 392 },
      { date: "Dec 12", steps: null, sleepMin: null },
      { date: "Dec 13", steps: 5100, sleepMin: 415 },
      { date: "Dec 14", steps: 5890, sleepMin: 422 },
    ],
    labTrends: [
      { date: "Jun", hba1c: 7.8, ldl: 129, hemoglobin: 13.7 },
      { date: "Sep", hba1c: 7.4, ldl: 121, hemoglobin: 13.8 },
      { date: "Dec", hba1c: 7.0, ldl: 114, hemoglobin: 13.9 },
    ],
  },
];

export function findDemoPatient(wallet: string): PatientClinicalSummary | undefined {
  return DEMO_CLINICAL_PATIENTS.find((p) => p.wallet.toLowerCase() === wallet.toLowerCase());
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

export const ADMIN_APPOINTMENT_TREND = [
  { day: "Dec 05", completed: 5, booked: 3, cancelled: 1, revenueEth: 0.044 },
  { day: "Dec 06", completed: 6, booked: 4, cancelled: 0, revenueEth: 0.056 },
  { day: "Dec 07", completed: 4, booked: 3, cancelled: 1, revenueEth: 0.039 },
  { day: "Dec 08", completed: 7, booked: 4, cancelled: 1, revenueEth: 0.064 },
  { day: "Dec 09", completed: 6, booked: 3, cancelled: 0, revenueEth: 0.053 },
  { day: "Dec 10", completed: 8, booked: 5, cancelled: 1, revenueEth: 0.072 },
  { day: "Dec 11", completed: 7, booked: 4, cancelled: 0, revenueEth: 0.061 },
  { day: "Dec 12", completed: 9, booked: 5, cancelled: 1, revenueEth: 0.081 },
  { day: "Dec 13", completed: 8, booked: 4, cancelled: 1, revenueEth: 0.069 },
  { day: "Dec 14", completed: 10, booked: 6, cancelled: 0, revenueEth: 0.092 },
  { day: "Dec 15", completed: 9, booked: 5, cancelled: 1, revenueEth: 0.083 },
  { day: "Dec 16", completed: 11, booked: 6, cancelled: 1, revenueEth: 0.098 },
];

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

export const ADMIN_PLATFORM_TREND = [
  { day: "Dec 03", records: 14, grants: 9, bookings: 6 },
  { day: "Dec 04", records: 19, grants: 11, bookings: 8 },
  { day: "Dec 05", records: 16, grants: 10, bookings: 7 },
  { day: "Dec 06", records: 22, grants: 15, bookings: 10 },
  { day: "Dec 07", records: 18, grants: 12, bookings: 9 },
  { day: "Dec 08", records: 27, grants: 18, bookings: 13 },
  { day: "Dec 09", records: 24, grants: 16, bookings: 11 },
  { day: "Dec 10", records: 31, grants: 21, bookings: 14 },
  { day: "Dec 11", records: 28, grants: 19, bookings: 12 },
  { day: "Dec 12", records: 35, grants: 24, bookings: 17 },
  { day: "Dec 13", records: 33, grants: 22, bookings: 15 },
  { day: "Dec 14", records: 41, grants: 29, bookings: 19 },
  { day: "Dec 15", records: 38, grants: 27, bookings: 18 },
  { day: "Dec 16", records: 46, grants: 32, bookings: 21 },
];

export const ADMIN_ESCROW_VOLUME = [
  { status: "Completed", count: 42, eth: 0.24 },
  { status: "Booked", count: 16, eth: 0.095 },
  { status: "Claimed", count: 9, eth: 0.052 },
  { status: "Cancelled", count: 7, eth: 0.039 },
  { status: "Disputed", count: 2, eth: 0.014 },
];
