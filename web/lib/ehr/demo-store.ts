import { formatEther, parseEther, toHex } from "viem";
import type { Address, Hex } from "viem";
import fitbitSampleJson from "@/public/samples/fitbit-vitals.json";
import { normalizeTag, type ActivityLogEntry, type LogRoleScope } from "./activity-logs";
import {
  DEMO_PLATFORM_PERMISSIONS,
  type AccountStatus,
  type AdminPlatformAccount,
  type AdminRolesResponse,
  type PlatformRoleEntry,
  type SystemRole,
} from "./admin-roles-types";
import type { Appointment, Slot } from "./appointment-wallet";
import { findDemoPatient } from "./clinical-types";
import { validateClinicalFileBytes } from "./file-validation";
import type { DoctorInsightsResponse } from "./insights-types";
import {
  detectDocumentPreview,
  extensionForMime,
  triggerBlobDownload,
} from "./preview-detect";
import type { DecryptedPreview, OwnerRecord } from "./owner-records";
import {
  buildVitalsSummary,
  computeVitalBmi,
  type ClinicalVitalReading,
  type ClinicalVitalsResponse,
  type CreateVitalInput,
} from "./vitals-types";
import { shortAddress } from "./wallet-encryption";

const FITBIT_SAMPLE_SERIALIZED = JSON.stringify(fitbitSampleJson, null, 2);

export type DemoRole = "PATIENT" | "DOCTOR" | "ADMIN";

export type DemoCredential = {
  role: DemoRole;
  email: string;
  password: string;
  name: string;
  wallet: Address;
  registrationNumber?: string;
};

export const DEMO_CREDENTIALS: DemoCredential[] = [
  {
    role: "PATIENT",
    email: "patient@demo.ehr",
    password: "patient123",
    name: "Alex Rivera",
    wallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
  },
  {
    role: "DOCTOR",
    email: "doctor@demo.ehr",
    password: "doctor123",
    name: "Dr. Elena Vasquez",
    wallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    registrationNumber: "MED-2026-00412",
  },
  {
    role: "ADMIN",
    email: "admin@demo.ehr",
    password: "admin123",
    name: "Morgan Chen",
    wallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
  },
];

type StoredDemoRecord = OwnerRecord & {
  patient: Address;
  author: Address;
  transactionHash: Hex;
  text: string;
  rawBytes?: Uint8Array;
  mimeType?: string;
  fileName?: string;
  sharedWith: Address[];
};

type DemoDoctorRow = {
  wallet: Address;
  name: string;
  registrationNumber: string | null;
  status: "ACTIVE" | "PENDING" | "SUSPENDED";
  feeWei: string;
};

const ACTIVE_ESCROW = "0xb01E5b179fEeA053bc1eeDe277563986286358DD" as Address;
const LEGACY_ESCROW = "0xb47893CCD8f9ea828CBC3C64bBF0e0D7116CBBF1" as Address;

let seq = 100;
function mockHex(bytes = 32): Hex {
  seq += 1;
  const hex = seq.toString(16).padStart(bytes * 2, "a4c1");
  return `0x${hex.slice(0, bytes * 2)}` as Hex;
}

function isoDaysAgo(daysAgo: number, hour = 10, minute = 0): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo, hour, minute, 0, 0),
  ).toISOString();
}

function dateOnlyDaysAgo(daysAgo: number): string {
  return isoDaysAgo(daysAgo, 12, 0).slice(0, 10);
}

/**
 * Computes a clean 30-minute boundary Unix timestamp (seconds string) relative
 * to the visitor's local calendar day at realistic daytime clinic hours.
 * When `ensureFuture` is true, bumps by 1 day if that slot has already passed today.
 */
function clinicSlotStart(
  daysOffset: number,
  hour: number,
  minute: 0 | 30 = 0,
  ensureFuture = false,
): string {
  const now = new Date();
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + daysOffset,
    hour,
    minute,
    0,
    0,
  );
  if (ensureFuture && target.getTime() <= now.getTime() + 30 * 60 * 1000) {
    target.setDate(target.getDate() + 1);
  }
  return String(Math.floor(target.getTime() / 1000));
}

function slotIdFor(slotStartSec: string, salt: number): Hex {
  return toHex(BigInt(slotStartSec) + BigInt(salt), { size: 32 });
}

function buildDemoSlot(
  daysOffset: number,
  hour: number,
  minute: 0 | 30,
  feeEth: string,
  salt: number,
): Slot {
  const slotStart = clinicSlotStart(daysOffset, hour, minute, true);
  return {
    slotId: slotIdFor(slotStart, salt),
    slotStart,
    amountWei: parseEther(feeEth).toString(),
  };
}

function buildDemoAppointment(input: {
  escrow: Address;
  id: string;
  daysOffset: number;
  hour: number;
  minute?: 0 | 30;
  ensureFuture?: boolean;
  salt: number;
  feeEth: string;
  patient: Address;
  doctor: Address;
  status: string;
}): Appointment {
  const slotStart = clinicSlotStart(
    input.daysOffset,
    input.hour,
    input.minute ?? 0,
    input.ensureFuture ?? false,
  );
  return {
    escrow: input.escrow,
    id: input.id,
    slotId: slotIdFor(slotStart, input.salt),
    slotStart,
    amountWei: parseEther(input.feeEth).toString(),
    patient: input.patient,
    doctor: input.doctor,
    status: input.status,
    transactionHash: mockHex(32),
  };
}

export class DemoSandboxStore {
  keyPublished = true;

  doctors: DemoDoctorRow[] = [
    {
      wallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      name: "Dr. Elena Vasquez",
      registrationNumber: "MED-2026-00412",
      status: "ACTIVE",
      feeWei: parseEther("0.005").toString(),
    },
    {
      wallet: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      name: "Dr. Marcus Okafor",
      registrationNumber: "MED-2026-00891",
      status: "ACTIVE",
      feeWei: parseEther("0.008").toString(),
    },
    {
      wallet: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      name: "Dr. Hannah Sato",
      registrationNumber: "MED-2026-00654",
      status: "ACTIVE",
      feeWei: parseEther("0.006").toString(),
    },
    {
      wallet: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
      name: "Dr. Priya Nair",
      registrationNumber: "MED-2026-01104",
      status: "PENDING",
      feeWei: parseEther("0.006").toString(),
    },
    {
      wallet: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dd",
      name: "Dr. Samuel Mensah",
      registrationNumber: "MED-2026-01248",
      status: "PENDING",
      feeWei: parseEther("0.007").toString(),
    },
  ];

  records: StoredDemoRecord[] = [
    {
      id: "9a81b2c3-1111-4000-8000-000000000001",
      category: "lab-report",
      createdAt: isoDaysAgo(8, 9, 15),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      author: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      transactionHash: mockHex(32),
      text: `Complete Blood Count & Metabolic Panel\nPatient: Alex Rivera (MRN-40219)\nDate: ${dateOnlyDaysAgo(8)}\n\nHemoglobin: 14.2 g/dL (Ref: 13.5–17.5)\nWBC: 6.1 x10^9/L (Ref: 4.5–11.0)\nPlatelets: 242 x10^9/L (Ref: 150–400)\nFasting Glucose: 91 mg/dL (Ref: 70–99)\nHbA1c: 5.3% (Normal)\nLDL Cholesterol: 96 mg/dL`,
      mimeType: "text/plain",
      fileName: "cbc-metabolic-panel.txt",
      sharedWith: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"],
    },
    {
      id: "4f72e1a9-2222-4000-8000-000000000002",
      category: "prescription",
      createdAt: isoDaysAgo(6, 14, 30),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      author: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      transactionHash: mockHex(32),
      text: "ELECTRONIC PRESCRIPTION (e-Rx)\nPatient: Alex Rivera (MRN-40219)\nPrescriber: Dr. Elena Vasquez (MED-2026-00412)\n\nMedication: Vitamin D3 2000 IU\nDirections: Take 1 capsule orally once daily with food\nDuration: 90 days\nRefills: 3",
      mimeType: "text/plain",
      fileName: "vitamin-d3-prescription.txt",
      sharedWith: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"],
    },
    {
      id: "6c19d4e2-3333-4000-8000-000000000003",
      category: "imaging",
      createdAt: isoDaysAgo(5, 11, 5),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      author: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      transactionHash: mockHex(32),
      text: "RADIOLOGY REPORT — Chest X-Ray (PA & Lateral)\nPatient: Alex Rivera (MRN-40219)\n\nFindings:\n- Clear lung fields bilaterally without consolidation or effusion.\n- Normal cardiomediastinal silhouette.\n- No acute osseous abnormality.\n\nImpression: Normal chest radiograph.",
      mimeType: "text/plain",
      fileName: "chest-xray-report.txt",
      sharedWith: [],
    },
    {
      id: "2b55a8f1-4444-4000-8000-000000000004",
      category: "clinical-note",
      createdAt: isoDaysAgo(3, 16, 45),
      ciphertextHash: mockHex(32),
      confirmed: false,
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      author: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      transactionHash: mockHex(32),
      text: "Follow-up note: blood pressure and resting heart rate remain within target range.",
      mimeType: "text/plain",
      fileName: "followup-clinical-note.txt",
      sharedWith: [],
    },
    {
      id: "3e66b9a0-4545-4000-8000-000000000009",
      category: "sample-vitals",
      createdAt: isoDaysAgo(2, 7, 30),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      author: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      transactionHash: mockHex(32),
      text: FITBIT_SAMPLE_SERIALIZED,
      mimeType: "application/json",
      fileName: "fitbit-vitals.json",
      sharedWith: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"],
    },
    {
      id: "7d30c8e1-5555-4000-8000-000000000005",
      category: "lab-report",
      createdAt: isoDaysAgo(4, 10, 10),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      author: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      transactionHash: mockHex(32),
      text: "Lipid Panel — Maya Lin\nTotal Cholesterol: 194 mg/dL\nLDL: 118 mg/dL (improving)\nHDL: 56 mg/dL\nTriglycerides: 112 mg/dL",
      sharedWith: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"],
    },
    {
      id: "8e41d9f2-6666-4000-8000-000000000006",
      category: "prescription",
      createdAt: isoDaysAgo(4, 10, 35),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      author: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      transactionHash: mockHex(32),
      text: "e-Prescription — Maya Lin\nMedication: Lisinopril 10 mg PO daily\nRefills: 3\nPrescriber: Dr. Elena Vasquez",
      sharedWith: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"],
    },
    {
      id: "9f52e0a3-7777-4000-8000-000000000007",
      category: "lab-report",
      createdAt: isoDaysAgo(2, 8, 40),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      author: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      transactionHash: mockHex(32),
      text: "Diabetes Panel — David Park\nHbA1c: 7.0% (down from 7.4%)\nFasting Glucose: 138 mg/dL\neGFR: 84 mL/min",
      sharedWith: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"],
    },
    {
      id: "af63f1b4-8888-4000-8000-000000000008",
      category: "clinical-note",
      createdAt: isoDaysAgo(2, 9, 15),
      ciphertextHash: mockHex(32),
      confirmed: true,
      patient: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      author: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      transactionHash: mockHex(32),
      text: "SOAP Encounter Note — David Park\nS: Mild tingling in feet at night, tolerating Empagliflozin well.\nO: BP 132/82, HR 75, Fasting glucose 138 mg/dL, HbA1c 7.0%.\nA: Type 2 Diabetes improving on dual therapy.\nP: Continue Metformin 500mg BID + Empagliflozin 10mg daily; repeat HbA1c in 3 months.",
      sharedWith: ["0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"],
    },
  ];

  grants: {
    name: "AccessGranted" | "AccessRevoked";
    doctor: string;
    expiresAt: string | null;
    transactionHash: string;
  }[] = [
    {
      name: "AccessGranted",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      expiresAt: String(Math.floor(Date.now() / 1000) + 86400 * 30),
      transactionHash: mockHex(32),
    },
  ];

  views: {
    recordId: string;
    doctor: string;
    doctorName: string | null;
    viewedAt: string;
  }[] = [
    {
      recordId: "9a81b2c3-1111-4000-8000-000000000001",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      doctorName: "Dr. Elena Vasquez",
      viewedAt: isoDaysAgo(7, 10, 12),
    },
  ];

  slotsByDoctor = new Map<string, Slot[]>([
    [
      "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC".toLowerCase(),
      [
        buildDemoSlot(1, 9, 0, "0.005", 101),
        buildDemoSlot(1, 9, 30, "0.005", 102),
        buildDemoSlot(2, 14, 30, "0.005", 103),
        buildDemoSlot(3, 10, 0, "0.005", 104),
      ],
    ],
    [
      "0x90F79bf6EB2c4f870365E785982E1f101E93b906".toLowerCase(),
      [
        buildDemoSlot(1, 11, 0, "0.008", 105),
        buildDemoSlot(2, 15, 0, "0.008", 106),
        buildDemoSlot(3, 15, 30, "0.008", 107),
      ],
    ],
    [
      "0x70997970C51812dc3A010C7d01b50e0d17dc79C8".toLowerCase(),
      [
        buildDemoSlot(2, 9, 30, "0.006", 108),
        buildDemoSlot(3, 13, 30, "0.006", 109),
        buildDemoSlot(4, 11, 0, "0.006", 110),
      ],
    ],
  ]);

  appointments: Appointment[] = [
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "19",
      daysOffset: 0,
      hour: 16,
      minute: 0,
      ensureFuture: true,
      salt: 201,
      feeEth: "0.005",
      patient: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      status: "BOOKED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "18",
      daysOffset: 1,
      hour: 10,
      minute: 30,
      ensureFuture: true,
      salt: 202,
      feeEth: "0.006",
      patient: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      doctor: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      status: "BOOKED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "17",
      daysOffset: 2,
      hour: 11,
      minute: 0,
      ensureFuture: true,
      salt: 203,
      feeEth: "0.005",
      patient: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      status: "BOOKED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "16",
      daysOffset: 3,
      hour: 14,
      minute: 0,
      ensureFuture: true,
      salt: 204,
      feeEth: "0.008",
      patient: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      doctor: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      status: "BOOKED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "14",
      daysOffset: 4,
      hour: 10,
      minute: 0,
      ensureFuture: true,
      salt: 205,
      feeEth: "0.005",
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      status: "BOOKED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "12",
      daysOffset: -1,
      hour: 10,
      minute: 0,
      salt: 206,
      feeEth: "0.005",
      patient: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      status: "COMPLETED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "11",
      daysOffset: -2,
      hour: 14,
      minute: 30,
      salt: 207,
      feeEth: "0.008",
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      doctor: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      status: "DISPUTED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "9",
      daysOffset: -5,
      hour: 11,
      minute: 30,
      salt: 208,
      feeEth: "0.006",
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      doctor: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      status: "COMPLETED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "8",
      daysOffset: -7,
      hour: 15,
      minute: 0,
      salt: 209,
      feeEth: "0.005",
      patient: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      status: "CANCELLED",
    }),
    buildDemoAppointment({
      escrow: LEGACY_ESCROW,
      id: "7",
      daysOffset: -9,
      hour: 9,
      minute: 30,
      salt: 210,
      feeEth: "0.005",
      patient: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      status: "COMPLETED",
    }),
    buildDemoAppointment({
      escrow: ACTIVE_ESCROW,
      id: "5",
      daysOffset: -16,
      hour: 13,
      minute: 0,
      salt: 211,
      feeEth: "0.008",
      patient: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      doctor: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      status: "CLAIMED",
    }),
  ];

  audit: { action: string; doctor: Address; transactionHash: string }[] = [
    {
      action: "DoctorVerified",
      doctor: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      transactionHash: mockHex(32),
    },
    {
      action: "DoctorVerified",
      doctor: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      transactionHash: mockHex(32),
    },
  ];

  platformRoles: Omit<PlatformRoleEntry, "assignedCount">[] = [
    {
      slug: "patient",
      name: "Patient",
      baseRole: "PATIENT",
      description: "Default patient portal role for personal records, vitals, and consultations.",
      permissions: ["portal:access", "appointments:book", "records:upload", "records:share", "vitals:track"],
      isSystem: true,
    },
    {
      slug: "doctor",
      name: "Clinician (Doctor)",
      baseRole: "DOCTOR",
      description: "Verified clinician role for granted charts, slot publishing, and escrow consultations.",
      permissions: ["portal:access", "appointments:manage_slots", "records:upload", "vitals:track"],
      isSystem: true,
    },
    {
      slug: "admin",
      name: "Registry Administrator",
      baseRole: "ADMIN",
      description: "Platform governance role for clinician verification, disputes, and access administration (no PHI access).",
      permissions: ["portal:access", "admin:verify_doctors", "admin:resolve_disputes", "admin:manage_roles"],
      isSystem: true,
    },
    {
      slug: "escrow-auditor",
      name: "Escrow Auditor",
      baseRole: "ADMIN",
      description: "Scoped governance role limited to reviewing schedules and resolving escrow disputes.",
      permissions: ["portal:access", "admin:resolve_disputes"],
      isSystem: false,
    },
  ];

  platformAccounts: AdminPlatformAccount[] = [
    {
      wallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      role: "ADMIN",
      roleSlug: null,
      name: "Morgan Chen",
      registrationNumber: null,
      status: "ACTIVE",
      revokedPermissions: [],
      activeSessions: 1,
      createdAt: isoDaysAgo(16, 8, 0),
    },
    {
      wallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      role: "DOCTOR",
      roleSlug: null,
      name: "Dr. Elena Vasquez",
      registrationNumber: "MED-2026-00412",
      status: "ACTIVE",
      revokedPermissions: [],
      activeSessions: 1,
      createdAt: isoDaysAgo(15, 9, 30),
    },
    {
      wallet: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      role: "DOCTOR",
      roleSlug: null,
      name: "Dr. Marcus Okafor",
      registrationNumber: "MED-2026-00891",
      status: "ACTIVE",
      revokedPermissions: [],
      activeSessions: 1,
      createdAt: isoDaysAgo(14, 10, 15),
    },
    {
      wallet: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      role: "DOCTOR",
      roleSlug: null,
      name: "Dr. Hannah Sato",
      registrationNumber: "MED-2026-00654",
      status: "ACTIVE",
      revokedPermissions: [],
      activeSessions: 0,
      createdAt: isoDaysAgo(13, 11, 0),
    },
    {
      wallet: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
      role: "DOCTOR",
      roleSlug: null,
      name: "Dr. Priya Nair",
      registrationNumber: "MED-2026-01104",
      status: "PENDING",
      revokedPermissions: [],
      activeSessions: 0,
      createdAt: isoDaysAgo(6, 14, 0),
    },
    {
      wallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      role: "PATIENT",
      roleSlug: null,
      name: null,
      registrationNumber: null,
      status: "ACTIVE",
      revokedPermissions: [],
      activeSessions: 1,
      createdAt: isoDaysAgo(12, 12, 0),
    },
    {
      wallet: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      role: "PATIENT",
      roleSlug: null,
      name: null,
      registrationNumber: null,
      status: "ACTIVE",
      revokedPermissions: [],
      activeSessions: 0,
      createdAt: isoDaysAgo(11, 13, 20),
    },
    {
      wallet: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      role: "PATIENT",
      roleSlug: null,
      name: null,
      registrationNumber: null,
      status: "ACTIVE",
      revokedPermissions: [],
      activeSessions: 0,
      createdAt: isoDaysAgo(10, 16, 45),
    },
  ];

  clinicalVitals: ClinicalVitalReading[] = [
    {
      id: "11111111-2222-4333-8444-555555555501",
      patientWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      authorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      authorName: "Alex Rivera",
      recordedAt: new Date(Date.now() - 86400_000 * 1).toISOString(),
      systolic: 117,
      diastolic: 74,
      heartRate: 64,
      spo2: 99,
      temperatureC: 36.7,
      weightKg: 73.4,
      heightCm: 176,
      bmi: 23.7,
      glucoseMgDl: 91,
      notes: "Morning resting check after light walk",
    },
    {
      id: "11111111-2222-4333-8444-555555555502",
      patientWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      authorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      authorName: "Dr. Elena Vasquez",
      recordedAt: new Date(Date.now() - 86400_000 * 6).toISOString(),
      systolic: 120,
      diastolic: 76,
      heartRate: 67,
      spo2: 99,
      temperatureC: 36.8,
      weightKg: 73.8,
      heightCm: 176,
      bmi: 23.8,
      glucoseMgDl: 93,
      notes: "Routine clinic follow-up vitals",
    },
    {
      id: "11111111-2222-4333-8444-555555555503",
      patientWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      authorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      authorName: "Alex Rivera",
      recordedAt: new Date(Date.now() - 86400_000 * 14).toISOString(),
      systolic: 122,
      diastolic: 78,
      heartRate: 69,
      spo2: 98,
      temperatureC: 36.6,
      weightKg: 74.1,
      heightCm: 176,
      bmi: 23.9,
      glucoseMgDl: 95,
      notes: "Home cuff measurement",
    },
    {
      id: "11111111-2222-4333-8444-555555555504",
      patientWallet: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      authorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      authorName: "Dr. Elena Vasquez",
      recordedAt: new Date(Date.now() - 86400_000 * 2).toISOString(),
      systolic: 128,
      diastolic: 80,
      heartRate: 70,
      spo2: 99,
      temperatureC: 36.7,
      weightKg: 66.2,
      heightCm: 164,
      bmi: 24.6,
      glucoseMgDl: 99,
      notes: "Hypertension check — improved on Lisinopril 10mg",
    },
    {
      id: "11111111-2222-4333-8444-555555555505",
      patientWallet: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      authorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      authorName: "Dr. Elena Vasquez",
      recordedAt: new Date(Date.now() - 86400_000 * 3).toISOString(),
      systolic: 132,
      diastolic: 82,
      heartRate: 75,
      spo2: 98,
      temperatureC: 36.9,
      weightKg: 84.5,
      heightCm: 175,
      bmi: 27.6,
      glucoseMgDl: 138,
      notes: "Diabetes review vitals",
    },
  ];

  activityLogs: ActivityLogEntry[] = [
    {
      id: "log-1014",
      timestamp: isoDaysAgo(1, 15, 10),
      roleScope: "ADMIN",
      category: "governance",
      severity: "warning",
      action: "DisputeEscalated",
      title: "Escrow Dispute #11 Flagged for Admin Review",
      adminRedactedTitle: "Escrow Dispute #11 Flagged for Admin Review",
      detail: "Appointment #11 (0.008 ETH) frozen in escrow pending Pay Doctor or Refund Patient resolution.",
      adminRedactedDetail: "Appointment #11 (0.008 ETH) frozen in escrow pending Pay Doctor or Refund Patient resolution.",
      actorWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      actorLabel: "Morgan Chen",
      targetWallet: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      targetLabel: "Dr. Marcus Okafor",
      resourceId: "appointment:#11",
      txHash: mockHex(32),
      tags: ["urgent", "billing"],
    },
    {
      id: "log-1013",
      timestamp: isoDaysAgo(2, 16, 20),
      roleScope: "PATIENT",
      category: "appointments",
      severity: "critical",
      action: "AppointmentDisputed",
      title: "Opened Dispute on Appointment #11",
      adminRedactedTitle: "Escrow Dispute Opened (#11)",
      detail: "Disputed 0.008 ETH consultation with Dr. Marcus Okafor; funds held in escrow.",
      adminRedactedDetail: "Dispute submitted on escrow appointment #11 (0.008 ETH) with clinician 0x90F7…b906.",
      actorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      actorLabel: "Alex Rivera",
      targetWallet: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      targetLabel: "Dr. Marcus Okafor",
      resourceId: "appointment:#11",
      txHash: mockHex(32),
      tags: ["flagged", "billing"],
    },
    {
      id: "log-1012",
      timestamp: isoDaysAgo(2, 14, 40),
      roleScope: "PATIENT",
      category: "appointments",
      severity: "success",
      action: "AppointmentBooked",
      title: "Booked Consultation #14 with Dr. Elena Vasquez",
      adminRedactedTitle: "Consultation Slot Booked (#14)",
      detail: "Reserved 30-minute consultation slot for 0.005 Base Sepolia ETH on active escrow.",
      adminRedactedDetail: "30-minute escrow slot booked (#14, 0.005 ETH) with clinician Dr. Elena Vasquez.",
      actorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      actorLabel: "Alex Rivera",
      targetWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      targetLabel: "Dr. Elena Vasquez",
      resourceId: "appointment:#14",
      txHash: mockHex(32),
      tags: ["billing"],
    },
    {
      id: "log-1011",
      timestamp: isoDaysAgo(2, 9, 15),
      roleScope: "DOCTOR",
      category: "records",
      severity: "success",
      action: "RecordAnchored",
      title: "Signed & Anchored SOAP Encounter Note for David Park",
      adminRedactedTitle: "Clinician Anchored Record (clinical-note)",
      detail: "Encrypted SOAP note (af63f1b4…) wrapped for doctor & patient and anchored on Base Sepolia.",
      adminRedactedDetail: "Record af63f1b4-8888-4000-8000-000000000008 (category: clinical-note) anchored on EHRRegistry.",
      actorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      actorLabel: "Dr. Elena Vasquez",
      targetWallet: "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
      targetLabel: "David Park",
      resourceId: "af63f1b4-8888-4000-8000-000000000008",
      txHash: mockHex(32),
      tags: ["reviewed"],
    },
    {
      id: "log-1010",
      timestamp: isoDaysAgo(2, 7, 30),
      roleScope: "PATIENT",
      category: "records",
      severity: "success",
      action: "RecordAnchored",
      title: "Encrypted & Anchored sample-vitals (fitbit-vitals.json)",
      adminRedactedTitle: "Patient Anchored Encrypted Record (sample-vitals)",
      detail: "7-day wearable telemetry encrypted locally with AES-256-GCM and anchored on-chain.",
      adminRedactedDetail: "Ciphertext digest anchored on EHRRegistry for record 3e66b9a0-4545-4000-8000-000000000009 (category: sample-vitals).",
      actorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      actorLabel: "Alex Rivera",
      resourceId: "3e66b9a0-4545-4000-8000-000000000009",
      txHash: mockHex(32),
      tags: ["audit-ready"],
    },
    {
      id: "log-1009",
      timestamp: isoDaysAgo(3, 16, 45),
      roleScope: "PATIENT",
      category: "records",
      severity: "warning",
      action: "RecordUploaded",
      title: "Uploaded clinical-note (Pending On-Chain Anchor)",
      adminRedactedTitle: "Encrypted Record Uploaded (Pending Anchor)",
      detail: "Ciphertext for followup-clinical-note.txt stored; awaiting on-chain EHRRegistry signature.",
      adminRedactedDetail: "Ciphertext uploaded for record 2b55a8f1-4444-4000-8000-000000000004 (category: clinical-note); anchor pending.",
      actorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      actorLabel: "Alex Rivera",
      resourceId: "2b55a8f1-4444-4000-8000-000000000004",
      tags: ["flagged"],
    },
    {
      id: "log-1008",
      timestamp: isoDaysAgo(4, 10, 35),
      roleScope: "DOCTOR",
      category: "records",
      severity: "success",
      action: "PrescriptionIssued",
      title: "Issued e-Prescription (Lisinopril 10 mg) for Maya Lin",
      adminRedactedTitle: "Clinician Anchored Record (prescription)",
      detail: "Signed & encrypted e-Rx wrapped for patient Maya Lin (8e41d9f2…) on Base Sepolia.",
      adminRedactedDetail: "Record 8e41d9f2-6666-4000-8000-000000000006 (category: prescription) anchored on EHRRegistry.",
      actorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      actorLabel: "Dr. Elena Vasquez",
      targetWallet: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
      targetLabel: "Maya Lin",
      resourceId: "8e41d9f2-6666-4000-8000-000000000006",
      txHash: mockHex(32),
      tags: ["compliance"],
    },
    {
      id: "log-1007",
      timestamp: isoDaysAgo(5, 14, 0),
      roleScope: "DOCTOR",
      category: "appointments",
      severity: "info",
      action: "FeeUpdated",
      title: "Updated Consultation Fee to 0.005 ETH",
      adminRedactedTitle: "Clinician Updated Consultation Fee (0.005 ETH)",
      detail: "Published consultation rate on active escrow contract 0xb01E…58DD.",
      adminRedactedDetail: "Dr. Elena Vasquez updated escrow consultation rate to 0.005 Base Sepolia ETH.",
      actorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      actorLabel: "Dr. Elena Vasquez",
      txHash: mockHex(32),
      tags: ["billing"],
    },
    {
      id: "log-1006",
      timestamp: isoDaysAgo(6, 14, 30),
      roleScope: "DOCTOR",
      category: "records",
      severity: "success",
      action: "PrescriptionIssued",
      title: "Issued e-Prescription (Vitamin D3) for Alex Rivera",
      adminRedactedTitle: "Clinician Anchored Record (prescription)",
      detail: "Encrypted prescription wrapped for patient & prescriber and anchored on-chain.",
      adminRedactedDetail: "Record 4f72e1a9-2222-4000-8000-000000000002 (category: prescription) anchored on EHRRegistry.",
      actorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      actorLabel: "Dr. Elena Vasquez",
      targetWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      targetLabel: "Alex Rivera",
      resourceId: "4f72e1a9-2222-4000-8000-000000000002",
      txHash: mockHex(32),
      tags: ["reviewed"],
    },
    {
      id: "log-1005",
      timestamp: isoDaysAgo(7, 10, 12),
      roleScope: "DOCTOR",
      category: "access",
      severity: "info",
      action: "RecordViewed",
      title: "Decrypted & Viewed Lab Report for Alex Rivera",
      adminRedactedTitle: "Clinician Accessed Authorized Record (lab-report)",
      detail: "Verified on-chain digest and decrypted cbc-metabolic-panel.txt in browser memory.",
      adminRedactedDetail: "Authorized read event logged for record 9a81b2c3-1111-4000-8000-000000000001 (category: lab-report).",
      actorWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      actorLabel: "Dr. Elena Vasquez",
      targetWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      targetLabel: "Alex Rivera",
      resourceId: "9a81b2c3-1111-4000-8000-000000000001",
      tags: ["compliance"],
    },
    {
      id: "log-1004",
      timestamp: isoDaysAgo(8, 11, 0),
      roleScope: "PATIENT",
      category: "access",
      severity: "success",
      action: "AccessGranted",
      title: "Granted 30-Day Record Access to Dr. Elena Vasquez",
      adminRedactedTitle: "On-Chain Access Grant Issued (30 Days)",
      detail: "Wrapped X25519 keys for lab-report, prescription, and sample-vitals records.",
      adminRedactedDetail: "EHRRegistry AccessGranted emitted authorizing clinician Dr. Elena Vasquez for 30 days.",
      actorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      actorLabel: "Alex Rivera",
      targetWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      targetLabel: "Dr. Elena Vasquez",
      txHash: mockHex(32),
      tags: ["compliance"],
    },
    {
      id: "log-1003",
      timestamp: isoDaysAgo(9, 10, 15),
      roleScope: "PATIENT",
      category: "appointments",
      severity: "success",
      action: "PaymentReleased",
      title: "Completed Consultation #7 & Released 0.005 ETH",
      adminRedactedTitle: "Escrow Appointment #7 Completed (0.005 ETH)",
      detail: "Settled consultation #7 with Dr. Elena Vasquez on legacy escrow contract.",
      adminRedactedDetail: "Escrow payout of 0.005 ETH released to Dr. Elena Vasquez for appointment #7.",
      actorWallet: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
      actorLabel: "Alex Rivera",
      targetWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      targetLabel: "Dr. Elena Vasquez",
      resourceId: "appointment:#7",
      txHash: mockHex(32),
      tags: ["billing", "reviewed"],
    },
    {
      id: "log-1002",
      timestamp: isoDaysAgo(11, 15, 20),
      roleScope: "ADMIN",
      category: "governance",
      severity: "success",
      action: "DoctorVerified",
      title: "Verified Dr. Marcus Okafor (MED-2026-00891)",
      adminRedactedTitle: "Verified Dr. Marcus Okafor (MED-2026-00891)",
      detail: "Approved clinician credential on EHRRegistry; status transitioned to ACTIVE.",
      adminRedactedDetail: "Approved clinician credential on EHRRegistry; status transitioned to ACTIVE.",
      actorWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      actorLabel: "Morgan Chen",
      targetWallet: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      targetLabel: "Dr. Marcus Okafor",
      txHash: mockHex(32),
      tags: ["compliance", "audit-ready"],
    },
    {
      id: "log-1001",
      timestamp: isoDaysAgo(12, 11, 5),
      roleScope: "ADMIN",
      category: "governance",
      severity: "success",
      action: "DoctorVerified",
      title: "Verified Dr. Elena Vasquez (MED-2026-00412)",
      adminRedactedTitle: "Verified Dr. Elena Vasquez (MED-2026-00412)",
      detail: "Approved clinician credential on EHRRegistry; status transitioned to ACTIVE.",
      adminRedactedDetail: "Approved clinician credential on EHRRegistry; status transitioned to ACTIVE.",
      actorWallet: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      actorLabel: "Morgan Chen",
      targetWallet: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      targetLabel: "Dr. Elena Vasquez",
      txHash: mockHex(32),
      tags: ["compliance", "audit-ready"],
    },
  ];

  private resolveActorMeta(wallet: Address): { role: LogRoleScope; label: string } {
    const cred = DEMO_CREDENTIALS.find((c) => c.wallet.toLowerCase() === wallet.toLowerCase());
    if (cred) return { role: cred.role, label: cred.name };
    const doc = this.doctors.find((d) => d.wallet.toLowerCase() === wallet.toLowerCase());
    if (doc) return { role: "DOCTOR", label: doc.name };
    return { role: "PATIENT", label: shortAddress(wallet, 5) };
  }

  pushLog(entry: Omit<ActivityLogEntry, "id" | "timestamp">): ActivityLogEntry {
    seq += 1;
    const created: ActivityLogEntry = {
      ...entry,
      id: `log-${Date.now()}-${seq}`,
      timestamp: new Date().toISOString(),
    };
    this.activityLogs.unshift(created);
    return created;
  }

  addLogTag(logId: string, rawTag: string): string | null {
    const tag = normalizeTag(rawTag);
    if (!tag) return null;
    const entry = this.activityLogs.find((l) => l.id === logId);
    if (!entry) return null;
    if (!entry.tags.includes(tag)) {
      entry.tags = [...entry.tags, tag];
    }
    return tag;
  }

  removeLogTag(logId: string, tag: string): void {
    const entry = this.activityLogs.find((l) => l.id === logId);
    if (!entry) return;
    entry.tags = entry.tags.filter((t) => t !== tag);
  }

  recordProfileUpdate(role: LogRoleScope, wallet: Address, newName: string): void {
    this.pushLog({
      roleScope: role,
      category: "account",
      severity: "info",
      action: "ProfileUpdated",
      title: `Updated display name to "${newName}"`,
      adminRedactedTitle: role === "PATIENT" ? "Patient Account Metadata Updated" : `Updated display name (${shortAddress(wallet, 5)})`,
      detail: `PATCH /me saved updated profile metadata for ${shortAddress(wallet, 6)}.`,
      adminRedactedDetail: `Account metadata PATCH /me completed for wallet ${shortAddress(wallet, 5)}.`,
      actorWallet: wallet,
      actorLabel: newName,
      tags: [],
    });
  }

  createOwnerClient(account: Address) {
    return {
      list: async (patient?: Address): Promise<OwnerRecord[]> => {
        const target = (patient ?? account).toLowerCase();
        const isSelf = target === account.toLowerCase();
        return this.records
          .filter((r) => {
            if (r.patient.toLowerCase() !== target) return false;
            if (isSelf) return true;
            return r.sharedWith.some((w) => w.toLowerCase() === account.toLowerCase());
          })
          .map(({ id, category, createdAt, ciphertextHash, confirmed }) => ({
            id,
            category,
            createdAt,
            ciphertextHash,
            confirmed,
          }));
      },
      upload: async (
        file: File,
        category: string,
        patient: Address = account,
        id = crypto.randomUUID().toString(),
      ) => {
        const fileCheck = await validateClinicalFileBytes(file);
        if (!fileCheck.valid) throw new Error(fileCheck.error);
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(category)) {
          throw new Error("Category must be 1–64 letters, numbers, hyphens, or underscores");
        }
        const rawBytes = new Uint8Array(await file.arrayBuffer());
        let text = `Uploaded file: ${file.name} (${file.size} bytes)`;
        const lowerName = file.name.toLowerCase();
        const inferredMime = lowerName.endsWith(".pdf")
          ? "application/pdf"
          : lowerName.endsWith(".png")
            ? "image/png"
            : lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")
              ? "image/jpeg"
              : lowerName.endsWith(".webp")
                ? "image/webp"
                : lowerName.endsWith(".json")
                  ? "application/json"
                  : lowerName.endsWith(".txt") ||
                      lowerName.endsWith(".csv") ||
                      lowerName.endsWith(".xml") ||
                      lowerName.endsWith(".rtf")
                    ? "text/plain"
                    : "application/octet-stream";
        const mime = file.type || inferredMime;
        if (
          mime.startsWith("text/") ||
          mime.includes("json") ||
          mime.includes("xml") ||
          mime.includes("csv")
        ) {
          try {
            text = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
          } catch {
            // Keep fallback summary for binary payloads
          }
        }
        const ciphertextHash = mockHex(32);
        const sharedWith: Address[] =
          patient.toLowerCase() !== account.toLowerCase() ? [account] : [];
        this.records.unshift({
          id,
          category,
          createdAt: new Date().toISOString(),
          ciphertextHash,
          confirmed: false,
          patient,
          author: account,
          transactionHash: mockHex(32),
          text,
          rawBytes,
          mimeType: mime,
          fileName: file.name,
          sharedWith,
        });
        const actor = this.resolveActorMeta(account);
        const isOnBehalf = patient.toLowerCase() !== account.toLowerCase();
        this.pushLog({
          roleScope: actor.role,
          category: "records",
          severity: "info",
          action: "RecordUploaded",
          title: `Uploaded ${category} (${file.name})`,
          adminRedactedTitle: `Encrypted Record Uploaded (${category})`,
          detail: isOnBehalf
            ? `Uploaded ${file.name} (${file.size} B) encrypted for patient ${shortAddress(patient, 5)}.`
            : `Encrypted ${file.name} (${file.size} B) in browser; pending on-chain anchor.`,
          adminRedactedDetail: `Ciphertext uploaded for record ${id} (category: ${category}); pending anchor.`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet: isOnBehalf ? patient : undefined,
          resourceId: id,
          tags: [],
        });
        return { id, patient, ciphertextHash };
      },
      anchor: async (
        ciphertextHash: Hex,
        patient?: Address,
        onSubmitted?: (txHash: Hex) => void,
      ): Promise<Hex> => {
        const tx = mockHex(32);
        onSubmitted?.(tx);
        const rec = this.records.find((r) => r.ciphertextHash === ciphertextHash);
        if (rec) {
          rec.confirmed = true;
          rec.transactionHash = tx;
        }
        const actor = this.resolveActorMeta(account);
        const targetPatient = patient ?? rec?.patient;
        const isOnBehalf = Boolean(
          targetPatient && targetPatient.toLowerCase() !== account.toLowerCase(),
        );
        this.pushLog({
          roleScope: actor.role,
          category: "records",
          severity: "success",
          action: "RecordAnchored",
          title: `Anchored ${rec?.category ?? "record"} on Base Sepolia`,
          adminRedactedTitle: `Record Digest Anchored (${rec?.category ?? "record"})`,
          detail: `On-chain SHA-256 digest confirmed for ${rec?.fileName ?? rec?.id ?? "record"}.`,
          adminRedactedDetail: `EHRRegistry RecordAdded confirmed for record ${rec?.id ?? "unknown"} (category: ${rec?.category ?? "record"}).`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet: isOnBehalf ? targetPatient : undefined,
          resourceId: rec?.id,
          txHash: tx,
          tags: [],
        });
        return tx;
      },
      preview: async (id: string, patient: Address = account): Promise<DecryptedPreview> => {
        const rec = this.records.find((r) => r.id === id);
        if (!rec) throw new Error("Record not found");
        if (patient.toLowerCase() !== account.toLowerCase()) {
          const doc = this.doctors.find((d) => d.wallet.toLowerCase() === account.toLowerCase());
          this.views.unshift({
            recordId: id,
            doctor: account,
            doctorName: doc?.name ?? null,
            viewedAt: new Date().toISOString(),
          });
          this.pushLog({
            roleScope: "DOCTOR",
            category: "access",
            severity: "info",
            action: "RecordViewed",
            title: `Previewed ${rec.category} (${rec.fileName ?? id.slice(0, 8)})`,
            adminRedactedTitle: `Clinician Accessed Authorized Record (${rec.category})`,
            detail: `Decrypted & verified ${rec.category} for patient ${shortAddress(patient, 5)} in memory.`,
            adminRedactedDetail: `Authorized record read logged for record ${id} (category: ${rec.category}).`,
            actorWallet: account,
            actorLabel: doc?.name ?? shortAddress(account, 5),
            targetWallet: patient,
            resourceId: id,
            tags: [],
          });
        }
        const bytes = rec.rawBytes ?? new TextEncoder().encode(rec.text);
        return detectDocumentPreview({
          id: rec.id,
          category: rec.category,
          bytes,
          transactionHash: rec.transactionHash,
          author: rec.author,
          fileName: rec.fileName,
          mimeHint: rec.mimeType,
        });
      },
      download: async (id: string): Promise<Uint8Array> => {
        const rec = this.records.find((r) => r.id === id);
        if (!rec) throw new Error("Record not found");
        return rec.rawBytes ?? new TextEncoder().encode(rec.text);
      },
      saveDownload: async (id: string) => {
        const rec = this.records.find((r) => r.id === id);
        if (!rec) throw new Error("Record not found");
        const bytes = rec.rawBytes ?? new TextEncoder().encode(rec.text);
        const detected = detectDocumentPreview({
          id: rec.id,
          category: rec.category,
          bytes,
          transactionHash: rec.transactionHash,
          author: rec.author,
          fileName: rec.fileName,
          mimeHint: rec.mimeType,
        });
        try {
          const ext = extensionForMime(detected.mimeType, detected.kind);
          const fileName = detected.fileName ?? `${rec.category}-${id.slice(0, 8)}${ext}`;
          triggerBlobDownload(bytes, fileName, detected.mimeType);
        } finally {
          if (detected.objectUrl) URL.revokeObjectURL(detected.objectUrl);
        }
      },
      remove: async (id: string) => {
        const rec = this.records.find((r) => r.id === id);
        this.records = this.records.filter((r) => r.id !== id);
        const actor = this.resolveActorMeta(account);
        this.pushLog({
          roleScope: actor.role,
          category: "records",
          severity: "warning",
          action: "RecordDeleted",
          title: `Deleted ${rec?.category ?? "record"} (${rec?.fileName ?? id.slice(0, 8)})`,
          adminRedactedTitle: `Encrypted Record Deleted (${rec?.category ?? "record"})`,
          detail: `Permanently removed record ${id} and revoked associated shared keys.`,
          adminRedactedDetail: `Record ${id} (category: ${rec?.category ?? "record"}) purged and wrapped keys revoked.`,
          actorWallet: account,
          actorLabel: actor.label,
          resourceId: id,
          tags: [],
        });
      },
      grant: async (doctor: Address, expiresAt: bigint): Promise<Hex> => {
        const tx = mockHex(32);
        this.grants.unshift({
          name: "AccessGranted",
          doctor,
          expiresAt: expiresAt.toString(),
          transactionHash: tx,
        });
        const actor = this.resolveActorMeta(account);
        const target = this.resolveActorMeta(doctor);
        this.pushLog({
          roleScope: "PATIENT",
          category: "access",
          severity: "success",
          action: "AccessGranted",
          title: `Granted Record Access to ${target.label}`,
          adminRedactedTitle: `On-Chain Access Grant Issued`,
          detail: `Authorized ${target.label} (${shortAddress(doctor, 5)}) until ${new Date(Number(expiresAt) * 1000).toLocaleDateString()}.`,
          adminRedactedDetail: `EHRRegistry AccessGranted emitted for clinician ${target.label} (${shortAddress(doctor, 5)}).`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet: doctor,
          targetLabel: target.label,
          txHash: tx,
          tags: [],
        });
        return tx;
      },
      shareKey: async (id: string, doctor: Address) => {
        const rec = this.records.find((r) => r.id === id);
        if (rec && !rec.sharedWith.some((w) => w.toLowerCase() === doctor.toLowerCase())) {
          rec.sharedWith.push(doctor);
        }
      },
      revoke: async (doctor: Address): Promise<Hex> => {
        const tx = mockHex(32);
        this.grants.unshift({
          name: "AccessRevoked",
          doctor,
          expiresAt: null,
          transactionHash: tx,
        });
        for (const rec of this.records) {
          rec.sharedWith = rec.sharedWith.filter((w) => w.toLowerCase() !== doctor.toLowerCase());
        }
        const actor = this.resolveActorMeta(account);
        const target = this.resolveActorMeta(doctor);
        this.pushLog({
          roleScope: "PATIENT",
          category: "access",
          severity: "warning",
          action: "AccessRevoked",
          title: `Revoked Access for ${target.label}`,
          adminRedactedTitle: `On-Chain Access Grant Revoked`,
          detail: `Ended access and purged wrapped keys for ${target.label} (${shortAddress(doctor, 5)}).`,
          adminRedactedDetail: `EHRRegistry AccessRevoked emitted for clinician ${target.label} (${shortAddress(doctor, 5)}).`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet: doctor,
          targetLabel: target.label,
          txHash: tx,
          tags: [],
        });
        return tx;
      },
      removeSharedKeys: async (doctor: Address) => {
        for (const rec of this.records) {
          rec.sharedWith = rec.sharedWith.filter((w) => w.toLowerCase() !== doctor.toLowerCase());
        }
      },
      patients: async (): Promise<{ patients: Address[]; nextCursor: Address | null }> => {
        return {
          patients: [
            "0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
            "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
            "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
          ],
          nextCursor: null,
        };
      },
      publishKey: async () => {
        this.keyPublished = true;
        const pub = mockHex(32);
        const actor = this.resolveActorMeta(account);
        this.pushLog({
          roleScope: actor.role,
          category: "account",
          severity: "success",
          action: "EncryptionKeyPublished",
          title: "Verified On-Chain X25519 Encryption Key",
          adminRedactedTitle: "Account X25519 Public Key Published",
          detail: `Public encryption key verified on EHRRegistry for ${shortAddress(account, 6)}.`,
          adminRedactedDetail: `X25519 public key publication confirmed for wallet ${shortAddress(account, 5)}.`,
          actorWallet: account,
          actorLabel: actor.label,
          txHash: pub,
          tags: [],
        });
        return pub;
      },
      applyDoctor: async () => mockHex(32),
      reviewDoctor: async (doctor: Address, approve: boolean): Promise<Hex> => {
        const tx = mockHex(32);
        const row = this.doctors.find((d) => d.wallet.toLowerCase() === doctor.toLowerCase());
        if (row) row.status = approve ? "ACTIVE" : "SUSPENDED";
        this.audit.unshift({
          action: approve ? "DoctorVerified" : "DoctorSuspended",
          doctor,
          transactionHash: tx,
        });
        const actor = this.resolveActorMeta(account);
        this.pushLog({
          roleScope: "ADMIN",
          category: "governance",
          severity: approve ? "success" : "critical",
          action: approve ? "DoctorVerified" : "DoctorSuspended",
          title: `${approve ? "Verified" : "Suspended"} ${row?.name ?? shortAddress(doctor, 5)}`,
          adminRedactedTitle: `${approve ? "Verified" : "Suspended"} ${row?.name ?? shortAddress(doctor, 5)}`,
          detail: `Updated EHRRegistry clinician status to ${approve ? "ACTIVE" : "SUSPENDED"}.`,
          adminRedactedDetail: `Updated EHRRegistry clinician status to ${approve ? "ACTIVE" : "SUSPENDED"}.`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet: doctor,
          targetLabel: row?.name ?? shortAddress(doctor, 5),
          txHash: tx,
          tags: ["compliance"],
        });
        return tx;
      },
    };
  }

  createAppointmentWallet(account: Address) {
    return {
      account,
      getFee: async (doctor: Address = account) => {
        const doc = this.doctors.find((d) => d.wallet.toLowerCase() === doctor.toLowerCase());
        return doc
          ? { amountWei: BigInt(doc.feeWei), configured: true }
          : { amountWei: BigInt(0), configured: false };
      },
      slots: async (doctor: Address): Promise<Slot[]> => {
        return this.slotsByDoctor.get(doctor.toLowerCase()) ?? [];
      },
      appointments: async (): Promise<Appointment[]> => {
        return this.appointments.filter(
          (a) =>
            a.patient.toLowerCase() === account.toLowerCase() ||
            a.doctor.toLowerCase() === account.toLowerCase(),
        );
      },
      verify: async (txHash: Hex): Promise<Appointment> => {
        const found = this.appointments.find(
          (a) => a.transactionHash.toLowerCase() === txHash.toLowerCase(),
        );
        if (!found) throw new Error("Booking not found for that hash");
        return found;
      },
      setFee: async (amount: bigint): Promise<Hex> => {
        const doc = this.doctors.find((d) => d.wallet.toLowerCase() === account.toLowerCase());
        if (doc) doc.feeWei = amount.toString();
        const existing = this.slotsByDoctor.get(account.toLowerCase()) ?? [];
        this.slotsByDoctor.set(
          account.toLowerCase(),
          existing.map((s) => ({ ...s, amountWei: amount.toString() })),
        );
        const tx = mockHex(32);
        const ethDisplay = formatEther(amount);
        this.pushLog({
          roleScope: "DOCTOR",
          category: "appointments",
          severity: "info",
          action: "FeeUpdated",
          title: `Updated Consultation Fee to ${ethDisplay} ETH`,
          adminRedactedTitle: `Clinician Updated Consultation Fee (${ethDisplay} ETH)`,
          detail: `Published rate ${ethDisplay} Base Sepolia ETH on escrow ${shortAddress(ACTIVE_ESCROW, 4)}.`,
          adminRedactedDetail: `${doc?.name ?? shortAddress(account, 5)} updated consultation fee to ${ethDisplay} ETH.`,
          actorWallet: account,
          actorLabel: doc?.name ?? shortAddress(account, 5),
          txHash: tx,
          tags: ["billing"],
        });
        return tx;
      },
      publish: async (start: bigint): Promise<Hex> => {
        const doc = this.doctors.find((d) => d.wallet.toLowerCase() === account.toLowerCase());
        const existing = this.slotsByDoctor.get(account.toLowerCase()) ?? [];
        existing.push({
          slotId: toHex(start, { size: 32 }),
          slotStart: start.toString(),
          amountWei: doc?.feeWei ?? parseEther("0.005").toString(),
        });
        this.slotsByDoctor.set(account.toLowerCase(), existing);
        const tx = mockHex(32);
        this.pushLog({
          roleScope: "DOCTOR",
          category: "appointments",
          severity: "success",
          action: "SlotPublished",
          title: `Published 30-Minute Availability Slot`,
          adminRedactedTitle: `Clinician Published Availability Slot`,
          detail: `Slot opens ${new Date(Number(start) * 1000).toLocaleString()}.`,
          adminRedactedDetail: `${doc?.name ?? shortAddress(account, 5)} published 30-minute escrow slot.`,
          actorWallet: account,
          actorLabel: doc?.name ?? shortAddress(account, 5),
          txHash: tx,
          tags: [],
        });
        return tx;
      },
      withdraw: async (id: Hex): Promise<Hex> => {
        const existing = this.slotsByDoctor.get(account.toLowerCase()) ?? [];
        this.slotsByDoctor.set(
          account.toLowerCase(),
          existing.filter((s) => s.slotId !== id),
        );
        const tx = mockHex(32);
        const doc = this.doctors.find((d) => d.wallet.toLowerCase() === account.toLowerCase());
        this.pushLog({
          roleScope: "DOCTOR",
          category: "appointments",
          severity: "info",
          action: "SlotWithdrawn",
          title: "Withdrew Open Consultation Slot",
          adminRedactedTitle: "Clinician Withdrew Open Slot",
          detail: `Removed slot ${id.slice(0, 12)}… from booking availability.`,
          adminRedactedDetail: `${doc?.name ?? shortAddress(account, 5)} withdrew slot ${id.slice(0, 12)}….`,
          actorWallet: account,
          actorLabel: doc?.name ?? shortAddress(account, 5),
          txHash: tx,
          tags: [],
        });
        return tx;
      },
      book: async (doctor: Address, slot: Slot): Promise<Hex> => {
        const tx = mockHex(32);
        const existing = this.slotsByDoctor.get(doctor.toLowerCase()) ?? [];
        this.slotsByDoctor.set(
          doctor.toLowerCase(),
          existing.filter((s) => s.slotId !== slot.slotId),
        );
        seq += 1;
        const bookingId = String(seq);
        this.appointments.unshift({
          escrow: ACTIVE_ESCROW,
          id: bookingId,
          slotId: slot.slotId,
          slotStart: slot.slotStart,
          amountWei: slot.amountWei,
          patient: account,
          doctor,
          status: "BOOKED",
          transactionHash: tx,
        });
        const actor = this.resolveActorMeta(account);
        const target = this.resolveActorMeta(doctor);
        const ethDisplay = formatEther(BigInt(slot.amountWei));
        this.pushLog({
          roleScope: "PATIENT",
          category: "appointments",
          severity: "success",
          action: "AppointmentBooked",
          title: `Booked Consultation #${bookingId} with ${target.label}`,
          adminRedactedTitle: `Consultation Slot Booked (#${bookingId})`,
          detail: `Locked ${ethDisplay} Base Sepolia ETH on escrow for ${new Date(Number(slot.slotStart) * 1000).toLocaleString()}.`,
          adminRedactedDetail: `Escrow appointment #${bookingId} (${ethDisplay} ETH) booked with clinician ${target.label}.`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet: doctor,
          targetLabel: target.label,
          resourceId: `appointment:#${bookingId}`,
          txHash: tx,
          tags: ["billing"],
        });
        return tx;
      },
      resolve: async (appointment: Appointment, payDoctor: boolean): Promise<Hex> => {
        const item = this.appointments.find(
          (a) => a.id === appointment.id && a.escrow === appointment.escrow,
        );
        if (item) item.status = payDoctor ? "CLAIMED" : "CANCELLED";
        const tx = mockHex(32);
        const actor = this.resolveActorMeta(account);
        const ethDisplay = formatEther(BigInt(appointment.amountWei));
        this.pushLog({
          roleScope: "ADMIN",
          category: "governance",
          severity: "success",
          action: "DisputeResolved",
          title: `Resolved Dispute #${appointment.id} (${payDoctor ? "Paid Doctor" : "Refunded Patient"})`,
          adminRedactedTitle: `Resolved Dispute #${appointment.id} (${payDoctor ? "Paid Doctor" : "Refunded Patient"})`,
          detail: `${payDoctor ? "Released" : "Refunded"} ${ethDisplay} Base Sepolia ETH on escrow ${shortAddress(appointment.escrow, 4)}.`,
          adminRedactedDetail: `${payDoctor ? "Released" : "Refunded"} ${ethDisplay} Base Sepolia ETH on escrow ${shortAddress(appointment.escrow, 4)}.`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet: payDoctor ? appointment.doctor : appointment.patient,
          resourceId: `appointment:#${appointment.id}`,
          txHash: tx,
          tags: ["billing", "compliance"],
        });
        return tx;
      },
      settle: async (
        action: "complete" | "cancel" | "claim" | "dispute",
        appointment: Appointment,
      ): Promise<Hex> => {
        const item = this.appointments.find(
          (a) => a.id === appointment.id && a.escrow === appointment.escrow,
        );
        if (item) {
          item.status =
            action === "complete"
              ? "COMPLETED"
              : action === "cancel"
                ? "CANCELLED"
                : action === "claim"
                  ? "CLAIMED"
                  : "DISPUTED";
        }
        const tx = mockHex(32);
        const actor = this.resolveActorMeta(account);
        const ethDisplay = formatEther(BigInt(appointment.amountWei));
        const actionName =
          action === "complete"
            ? "PaymentReleased"
            : action === "cancel"
              ? "AppointmentCancelled"
              : action === "claim"
                ? "EscrowClaimed"
                : "AppointmentDisputed";
        this.pushLog({
          roleScope: actor.role,
          category: "appointments",
          severity: action === "dispute" ? "critical" : action === "cancel" ? "warning" : "success",
          action: actionName,
          title: `${action === "complete" ? "Released Payment" : action === "claim" ? "Claimed Escrow" : action === "cancel" ? "Cancelled" : "Disputed"} Appointment #${appointment.id}`,
          adminRedactedTitle: `Escrow ${actionName} (#${appointment.id})`,
          detail: `Settled ${ethDisplay} Base Sepolia ETH on appointment #${appointment.id}.`,
          adminRedactedDetail: `Escrow transition ${actionName} executed on appointment #${appointment.id} (${ethDisplay} ETH).`,
          actorWallet: account,
          actorLabel: actor.label,
          targetWallet:
            account.toLowerCase() === appointment.patient.toLowerCase()
              ? appointment.doctor
              : appointment.patient,
          resourceId: `appointment:#${appointment.id}`,
          txHash: tx,
          tags: action === "dispute" ? ["flagged", "billing"] : ["billing"],
        });
        return tx;
      },
    };
  }

  handleApiJson<T>(path: string, init?: RequestInit, callerWallet?: Address | null): T {
    const method = (init?.method ?? "GET").toUpperCase();
    const [pathname, rawQuery = ""] = path.split("?");
    const params = new URLSearchParams(rawQuery);
    const activeWallet = callerWallet ?? DEMO_CREDENTIALS[0].wallet;

    if (pathname === "/vitals" && method === "GET") {
      const targetWallet = (params.get("patient") ?? activeWallet).toLowerCase();
      const history = this.clinicalVitals
        .filter((v) => v.patientWallet.toLowerCase() === targetWallet)
        .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
      const response: ClinicalVitalsResponse = {
        latest: history[0] ?? null,
        summary: buildVitalsSummary(history),
        history,
      };
      return response as T;
    }

    if (pathname === "/vitals" && method === "POST") {
      const payload = typeof init?.body === "string" ? (JSON.parse(init.body) as CreateVitalInput) : {};
      const patientWallet = (payload.patient || activeWallet) as Address;
      const actor = this.resolveActorMeta(activeWallet);
      const systolic = payload.systolic ?? null;
      const diastolic = payload.diastolic ?? null;
      const heartRate = payload.heartRate ?? null;
      const spo2 = payload.spo2 ?? null;
      const temperatureC = payload.temperatureC ?? null;
      const weightKg = payload.weightKg ?? null;
      const heightCm = payload.heightCm ?? null;
      const glucoseMgDl = payload.glucoseMgDl ?? null;
      if (
        systolic === null &&
        heartRate === null &&
        spo2 === null &&
        temperatureC === null &&
        weightKg === null &&
        heightCm === null &&
        glucoseMgDl === null
      ) {
        throw new Error("Provide at least one vital sign measurement.");
      }
      if ((systolic === null) !== (diastolic === null)) {
        throw new Error("Provide both systolic and diastolic blood pressure values.");
      }
      const created: ClinicalVitalReading = {
        id: crypto.randomUUID(),
        patientWallet,
        authorWallet: activeWallet,
        authorName: actor.label,
        recordedAt: payload.recordedAt ? new Date(payload.recordedAt).toISOString() : new Date().toISOString(),
        systolic,
        diastolic,
        heartRate,
        spo2,
        temperatureC,
        weightKg,
        heightCm,
        bmi: computeVitalBmi(weightKg, heightCm),
        glucoseMgDl,
        notes: payload.notes?.trim() || null,
      };
      this.clinicalVitals.unshift(created);
      this.pushLog({
        roleScope: actor.role,
        category: "records",
        severity: "info",
        action: "VitalsRecorded",
        title: `Logged clinical vital signs${systolic && diastolic ? ` (${systolic}/${diastolic} mmHg)` : ""}`,
        adminRedactedTitle: "Patient Clinical Vitals Recorded",
        detail: `Saved vitals reading${heartRate ? ` · HR ${heartRate} bpm` : ""}${spo2 ? ` · SpO2 ${spo2}%` : ""}.`,
        adminRedactedDetail: "PHI redacted — patient vitals entry saved.",
        actorWallet: activeWallet,
        actorLabel: actor.label,
        targetWallet:
          patientWallet.toLowerCase() !== activeWallet.toLowerCase() ? patientWallet : undefined,
        resourceId: created.id,
        tags: [],
      });
      return created as T;
    }

    if (pathname.startsWith("/vitals/") && method === "DELETE") {
      const id = pathname.slice("/vitals/".length);
      this.clinicalVitals = this.clinicalVitals.filter((v) => v.id !== id);
      return { deleted: true } as T;
    }

    if (pathname === "/doctor/insights" && method === "GET") {
      const doctorLower = activeWallet.toLowerCase();
      const docBookings = this.appointments.filter((a) => a.doctor.toLowerCase() === doctorLower);
      const docSlots = this.slotsByDoctor.get(doctorLower) ?? [];
      const docRow = this.doctors.find((d) => d.wallet.toLowerCase() === doctorLower);

      let booked = 0;
      let completed = 0;
      let claimed = 0;
      let cancelled = 0;
      let disputed = 0;
      let settledWei = BigInt(0);

      const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
      const now = new Date();
      const monthBuckets = new Map<
        string,
        { month: string; total: number; completed: number; booked: number; cancelled: number }
      >();
      // Seed realistic historical context in sandbox while adding live bookings for the current month
      const demoHistorical = [
        { total: 14, completed: 12, booked: 0, cancelled: 2 },
        { total: 18, completed: 15, booked: 0, cancelled: 3 },
        { total: 16, completed: 14, booked: 0, cancelled: 2 },
        { total: 21, completed: 19, booked: 0, cancelled: 2 },
        { total: 24, completed: 21, booked: 1, cancelled: 2 },
        { total: 0, completed: 0, booked: 0, cancelled: 0 },
      ];
      for (let idx = 0; idx < 6; idx += 1) {
        const offset = 5 - idx;
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
        const seed = demoHistorical[idx];
        monthBuckets.set(key, {
          month: SHORT_MONTHS[d.getUTCMonth()],
          total: seed.total,
          completed: seed.completed,
          booked: seed.booked,
          cancelled: seed.cancelled,
        });
      }

      const patientStats = new Map<
        string,
        { wallet: string; name: string | null; appointments: number; completed: number; lastVisitStart: number }
      >();

      for (const a of docBookings) {
        const wei = BigInt(a.amountWei || "0");
        const isSettled = a.status === "COMPLETED" || a.status === "CLAIMED";
        if (a.status === "BOOKED") booked += 1;
        else if (a.status === "COMPLETED") completed += 1;
        else if (a.status === "CLAIMED") claimed += 1;
        else if (a.status === "CANCELLED") cancelled += 1;
        else if (a.status === "DISPUTED") disputed += 1;
        if (isSettled) settledWei += wei;

        const slotSec = Number(a.slotStart);
        if (Number.isFinite(slotSec)) {
          const dt = new Date(slotSec * 1000);
          const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
          const bucket = monthBuckets.get(key);
          if (bucket) {
            bucket.total += 1;
            if (isSettled) bucket.completed += 1;
            else if (a.status === "BOOKED") bucket.booked += 1;
            else if (a.status === "CANCELLED") bucket.cancelled += 1;
          }
        }

        const pKey = a.patient.toLowerCase();
        const pInfo = findDemoPatient(a.patient);
        const existing = patientStats.get(pKey) ?? {
          wallet: a.patient,
          name: pInfo?.name ?? null,
          appointments: 0,
          completed: 0,
          lastVisitStart: 0,
        };
        existing.appointments += 1;
        if (isSettled) existing.completed += 1;
        if (Number.isFinite(slotSec) && slotSec > existing.lastVisitStart) existing.lastVisitStart = slotSec;
        patientStats.set(pKey, existing);
      }

      const weeklyMap = new Map<string, { day: string; slotsCount: number; nextSlotStart: string | null }>();
      for (const day of WEEKDAYS) weeklyMap.set(day, { day, slotsCount: 0, nextSlotStart: null });
      for (const slot of docSlots) {
        const slotSec = Number(slot.slotStart);
        if (!Number.isFinite(slotSec)) continue;
        const dt = new Date(slotSec * 1000);
        const dayIdx = (dt.getUTCDay() + 6) % 7;
        const bucket = weeklyMap.get(WEEKDAYS[dayIdx]);
        if (bucket) {
          bucket.slotsCount += 1;
          if (!bucket.nextSlotStart) bucket.nextSlotStart = slot.slotStart;
        }
      }

      const totalCompleted = completed + claimed;
      const totalAppointments = docBookings.length;
      const response: DoctorInsightsResponse = {
        asOf: new Date().toISOString(),
        totals: {
          totalAppointments,
          booked,
          completed: totalCompleted,
          claimed,
          cancelled,
          disputed,
          openSlots: docSlots.length,
          uniquePatients: patientStats.size,
          settledWei: settledWei.toString(),
          feeWei: docRow?.feeWei ?? null,
          completionRate: totalAppointments > 0 ? Math.round((totalCompleted / totalAppointments) * 100) : 0,
        },
        monthlyTrend: Array.from(monthBuckets.values()),
        statusBreakdown: {
          completed: totalCompleted,
          booked,
          cancelled,
          disputed,
        },
        topPatients: Array.from(patientStats.values())
          .sort((a, b) => b.appointments - a.appointments || b.lastVisitStart - a.lastVisitStart)
          .slice(0, 5)
          .map((p) => ({
            wallet: p.wallet,
            name: p.name,
            appointments: p.appointments,
            completed: p.completed,
            lastVisitStart: p.lastVisitStart ? String(p.lastVisitStart) : null,
          })),
        weeklySchedule: Array.from(weeklyMap.values()),
      };
      return response as T;
    }

    if (pathname === "/doctors") {
      return this.doctors
        .filter((d) => d.status === "ACTIVE")
        .map(({ wallet, name }) => ({ wallet, name })) as T;
    }
    if (pathname === "/access-history") {
      return { grants: this.grants, views: this.views } as T;
    }
    if (pathname === "/admin/roles" && method === "GET") {
      const roles: PlatformRoleEntry[] = this.platformRoles.map((r) => ({
        ...r,
        assignedCount: this.platformAccounts.filter(
          (a) => a.roleSlug === r.slug || (a.roleSlug === null && a.role.toLowerCase() === r.slug),
        ).length,
      }));
      const res: AdminRolesResponse = {
        permissionsCatalog: DEMO_PLATFORM_PERMISSIONS,
        roles,
      };
      return res as T;
    }

    if (pathname === "/admin/roles" && method === "POST") {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) throw new Error("Role name is required.");
      const baseRole = String(body.baseRole ?? "").toUpperCase() as SystemRole;
      if (!["PATIENT", "DOCTOR", "ADMIN"].includes(baseRole)) throw new Error("Invalid base role.");
      const rawSlug = typeof body.slug === "string" && body.slug.trim() ? body.slug : name;
      const slug = rawSlug.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
      if (!slug || this.platformRoles.some((r) => r.slug === slug)) {
        throw new Error(`Platform role "${slug || name}" already exists.`);
      }
      const permissions = Array.isArray(body.permissions)
        ? body.permissions.filter((p): p is string => typeof p === "string")
        : [];
      const created = {
        slug,
        name,
        baseRole,
        description: typeof body.description === "string" && body.description.trim() ? body.description.trim() : null,
        permissions,
        isSystem: false,
      };
      this.platformRoles.push(created);
      const actor = this.resolveActorMeta(activeWallet);
      this.pushLog({
        roleScope: "ADMIN",
        category: "governance",
        severity: "info",
        action: "PlatformRoleCreated",
        title: `Created platform role "${name}" (${baseRole})`,
        adminRedactedTitle: `Created platform role "${name}" (${baseRole})`,
        detail: `Added custom role "${slug}" with ${permissions.length} platform permission(s).`,
        adminRedactedDetail: `Added custom role "${slug}" with ${permissions.length} platform permission(s).`,
        actorWallet: activeWallet,
        actorLabel: actor.label,
        resourceId: `role:${slug}`,
        tags: ["compliance"],
      });
      return { ...created, assignedCount: 0 } as T;
    }

    if (pathname.startsWith("/admin/roles/") && method === "PATCH") {
      const slug = decodeURIComponent(pathname.slice("/admin/roles/".length));
      const existing = this.platformRoles.find((r) => r.slug === slug);
      if (!existing) throw new Error("Platform role not found.");
      if (existing.isSystem) throw new Error("Built-in system roles cannot be modified.");
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      if (typeof body.name === "string" && body.name.trim()) existing.name = body.name.trim();
      if (typeof body.description === "string") existing.description = body.description.trim() || null;
      if (Array.isArray(body.permissions)) {
        existing.permissions = body.permissions.filter((p): p is string => typeof p === "string");
      }
      return { ...existing } as T;
    }

    if (pathname.startsWith("/admin/roles/") && method === "DELETE") {
      const slug = decodeURIComponent(pathname.slice("/admin/roles/".length));
      const existing = this.platformRoles.find((r) => r.slug === slug);
      if (!existing) throw new Error("Platform role not found.");
      if (existing.isSystem) throw new Error("Built-in system roles cannot be deleted.");
      this.platformRoles = this.platformRoles.filter((r) => r.slug !== slug);
      for (const acct of this.platformAccounts) {
        if (acct.roleSlug === slug) acct.roleSlug = null;
      }
      const actor = this.resolveActorMeta(activeWallet);
      this.pushLog({
        roleScope: "ADMIN",
        category: "governance",
        severity: "warning",
        action: "PlatformRoleDeleted",
        title: `Deleted custom role "${existing.name}"`,
        adminRedactedTitle: `Deleted custom role "${existing.name}"`,
        detail: `Removed role "${slug}" and reverted assigned accounts to base role ${existing.baseRole}.`,
        adminRedactedDetail: `Removed role "${slug}" and reverted assigned accounts to base role ${existing.baseRole}.`,
        actorWallet: activeWallet,
        actorLabel: actor.label,
        resourceId: `role:${slug}`,
        tags: ["compliance"],
      });
      return { deleted: true, slug } as T;
    }

    if (pathname === "/admin/accounts" && method === "GET") {
      return this.platformAccounts.map((a) => ({
        ...a,
        name: a.role === "PATIENT" ? null : a.name,
      })) as T;
    }

    if (pathname === "/admin/accounts" && method === "POST") {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      const wallet = typeof body.wallet === "string" ? body.wallet.trim() : "";
      if (!/^0x[0-9a-f]{40}$/i.test(wallet)) throw new Error("Enter a valid 0x wallet address.");
      if (this.platformAccounts.some((a) => a.wallet.toLowerCase() === wallet.toLowerCase())) {
        throw new Error("An account already exists for this wallet.");
      }
      let role = String(body.role ?? "").toUpperCase() as SystemRole;
      let roleSlug: string | null = null;
      if (typeof body.roleSlug === "string" && body.roleSlug.trim()) {
        const foundRole = this.platformRoles.find((r) => r.slug === body.roleSlug);
        if (!foundRole) throw new Error("Unknown platform role.");
        roleSlug = foundRole.slug;
        role = foundRole.baseRole;
      }
      if (!["PATIENT", "DOCTOR", "ADMIN"].includes(role)) throw new Error("Invalid role.");
      const status = (String(body.status ?? "ACTIVE").toUpperCase() as AccountStatus) || "ACTIVE";
      const rawName = typeof body.name === "string" ? body.name.trim() : "";
      if (role !== "PATIENT" && !rawName) throw new Error("Display name is required for DOCTOR and ADMIN accounts.");
      const reg =
        role === "DOCTOR" && typeof body.registrationNumber === "string" && body.registrationNumber.trim()
          ? body.registrationNumber.trim()
          : null;
      const created: AdminPlatformAccount = {
        wallet: wallet as Address,
        role,
        roleSlug,
        name: role === "PATIENT" ? null : rawName,
        registrationNumber: reg,
        status,
        revokedPermissions: [],
        activeSessions: 0,
        createdAt: new Date().toISOString(),
      };
      this.platformAccounts.unshift(created);
      if (role === "DOCTOR" && !this.doctors.some((d) => d.wallet.toLowerCase() === wallet.toLowerCase())) {
        this.doctors.push({
          wallet: wallet as Address,
          name: rawName,
          registrationNumber: reg,
          status,
          feeWei: parseEther("0.005").toString(),
        });
      }
      const actor = this.resolveActorMeta(activeWallet);
      this.pushLog({
        roleScope: "ADMIN",
        category: "governance",
        severity: "success",
        action: "AccountProvisioned",
        title: `Provisioned ${role} account (${shortAddress(wallet, 5)})`,
        adminRedactedTitle: `Provisioned ${role} account (${shortAddress(wallet, 5)})`,
        detail: `Assigned role ${roleSlug ?? role} with status ${status}.`,
        adminRedactedDetail: `Assigned role ${roleSlug ?? role} with status ${status}.`,
        actorWallet: activeWallet,
        actorLabel: actor.label,
        targetWallet: wallet as Address,
        tags: ["compliance"],
      });
      return created as T;
    }

    if (pathname.startsWith("/admin/accounts/") && pathname.endsWith("/revoke-sessions") && method === "POST") {
      const target = decodeURIComponent(
        pathname.slice("/admin/accounts/".length, -"/revoke-sessions".length),
      );
      if (target.toLowerCase() === activeWallet.toLowerCase()) {
        throw new Error("Use sign out to end your own active session.");
      }
      const acct = this.platformAccounts.find((a) => a.wallet.toLowerCase() === target.toLowerCase());
      const revoked = acct?.activeSessions ?? 0;
      if (acct) acct.activeSessions = 0;
      return { wallet: target, revokedSessions: revoked } as T;
    }

    if (pathname.startsWith("/admin/accounts/") && method === "PATCH") {
      const target = decodeURIComponent(pathname.slice("/admin/accounts/".length));
      const acct = this.platformAccounts.find((a) => a.wallet.toLowerCase() === target.toLowerCase());
      if (!acct) throw new Error("Account not found.");
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      let nextRole = acct.role;
      let nextRoleSlug = acct.roleSlug;
      let nextStatus = acct.status;
      let nextRevoked = [...acct.revokedPermissions];

      if (typeof body.role === "string") {
        nextRole = body.role.toUpperCase() as SystemRole;
        if (nextRole !== acct.role) nextRoleSlug = null;
      }
      if (body.roleSlug !== undefined) {
        if (!body.roleSlug) {
          nextRoleSlug = null;
        } else if (typeof body.roleSlug === "string") {
          const foundRole = this.platformRoles.find((r) => r.slug === body.roleSlug);
          if (!foundRole) throw new Error("Unknown platform role.");
          nextRoleSlug = foundRole.slug;
          nextRole = foundRole.baseRole;
        }
      }
      if (typeof body.status === "string") {
        nextStatus = body.status.toUpperCase() as AccountStatus;
      }
      if (Array.isArray(body.revokedPermissions)) {
        nextRevoked = body.revokedPermissions.filter((p): p is string => typeof p === "string");
        if (nextRevoked.includes("portal:access")) nextStatus = "SUSPENDED";
      }

      if (target.toLowerCase() === activeWallet.toLowerCase()) {
        if (nextStatus !== "ACTIVE" || nextRole !== "ADMIN" || nextRevoked.includes("admin:manage_roles")) {
          throw new Error("You cannot suspend, demote, or revoke role management on your own admin account.");
        }
      }

      const losingAdmin =
        acct.role === "ADMIN" && acct.status === "ACTIVE" && (nextRole !== "ADMIN" || nextStatus !== "ACTIVE");
      if (losingAdmin) {
        const activeAdmins = this.platformAccounts.filter((a) => a.role === "ADMIN" && a.status === "ACTIVE").length;
        if (activeAdmins <= 1) throw new Error("At least one active ADMIN account is required.");
      }

      const killSessions =
        nextStatus === "SUSPENDED" || nextRole !== acct.role || nextRevoked.length > acct.revokedPermissions.length;
      const revokedSessions = killSessions ? acct.activeSessions : 0;

      acct.role = nextRole;
      acct.roleSlug = nextRoleSlug;
      acct.status = nextStatus;
      acct.revokedPermissions = nextRevoked;
      if (killSessions) acct.activeSessions = 0;

      const docRow = this.doctors.find((d) => d.wallet.toLowerCase() === acct.wallet.toLowerCase());
      if (docRow && nextRole === "DOCTOR") docRow.status = nextStatus;

      const actor = this.resolveActorMeta(activeWallet);
      this.pushLog({
        roleScope: "ADMIN",
        category: "governance",
        severity: nextStatus === "SUSPENDED" ? "critical" : "info",
        action: nextStatus === "SUSPENDED" ? "PlatformAccessRevoked" : "PlatformAccessUpdated",
        title: `${nextStatus === "SUSPENDED" ? "Revoked access for" : "Updated role/access for"} ${acct.role === "PATIENT" ? shortAddress(acct.wallet, 5) : acct.name ?? shortAddress(acct.wallet, 5)}`,
        adminRedactedTitle: `${nextStatus === "SUSPENDED" ? "Revoked platform access" : "Updated platform access"} (${shortAddress(acct.wallet, 5)})`,
        detail: `Role: ${nextRoleSlug ?? nextRole} · Status: ${nextStatus} · Revoked scopes: ${nextRevoked.length}.`,
        adminRedactedDetail: `Role: ${nextRoleSlug ?? nextRole} · Status: ${nextStatus} · Revoked scopes: ${nextRevoked.length}.`,
        actorWallet: activeWallet,
        actorLabel: actor.label,
        targetWallet: acct.wallet as Address,
        tags: ["compliance"],
      });

      return { ...acct, name: acct.role === "PATIENT" ? null : acct.name, revokedSessions } as T;
    }

    if (pathname === "/admin/doctors") {
      return this.doctors.map(({ wallet, name, registrationNumber, status }) => ({
        wallet,
        name,
        registrationNumber,
        status,
      })) as T;
    }
    if (pathname === "/admin/users") {
      return [
        { role: "PATIENT", status: "ACTIVE", count: 18 },
        {
          role: "DOCTOR",
          status: "ACTIVE",
          count: this.doctors.filter((d) => d.status === "ACTIVE").length,
        },
        {
          role: "DOCTOR",
          status: "PENDING",
          count: this.doctors.filter((d) => d.status === "PENDING").length,
        },
        { role: "ADMIN", status: "ACTIVE", count: 1 },
      ] as T;
    }
    if (pathname === "/admin/audit") {
      return this.audit as T;
    }
    if (pathname === "/admin/appointments") {
      return [...this.appointments].sort((a, b) => Number(b.slotStart) - Number(a.slotStart)) as T;
    }
    if (pathname === "/admin/appointments/disputes") {
      return this.appointments.filter((a) => a.status === "DISPUTED") as T;
    }
    if (pathname === "/me" && method === "PATCH") {
      return {} as T;
    }
    return [] as T;
  }
}
