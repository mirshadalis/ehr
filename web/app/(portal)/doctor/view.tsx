"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Address } from "viem";
import {
  AlertCircle,
  AlertTriangle,
  Anchor,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  FileCheck2,
  FileLock2,
  KeyRound,
  Pill,
  Search,
  Stethoscope,
  Upload,
  UploadCloud,
  X,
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
import { AddressChip, TxLink } from "@/components/ehr/tx-badge";
import {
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
  Input,
  MotionFade,
  RefreshButton,
  SkeletonTable,
  Textarea,
  useSuccessFeedback,
} from "@/components/ui";
import type { EntityOption } from "@/components/ui";
import type { DecryptedPreview, OwnerRecord } from "@/lib/ehr/owner-records";
import { ApiError } from "@/lib/ehr/api-url";
import {
  findDemoPatient,
  MEDICATION_PRESETS,
  SOAP_TEMPLATES,
} from "@/lib/ehr/clinical-types";
import { readEncryptionKey, shortAddress } from "@/lib/ehr/wallet-encryption";
import {
  CLINICAL_FILE_ACCEPT,
  formatFileSize,
  validateClinicalFileBytes,
} from "@/lib/ehr/file-validation";
import { cn } from "@/lib/utils";

const DOCTOR_UPLOAD_CATEGORIES: EntityOption[] = [
  { value: "lab-report", label: "Lab Report", subtitle: "Blood panels, biomarkers", badge: "Labs" },
  { value: "clinical-note", label: "Clinical Note", subtitle: "Encounter summary", badge: "Notes" },
  { value: "imaging", label: "Imaging / Radiology", subtitle: "X-Ray, MRI, CT", badge: "Imaging" },
  { value: "prescription", label: "Prescription", subtitle: "Medication order", badge: "e-Rx" },
  { value: "discharge-summary", label: "Discharge Summary", subtitle: "Hospital care transfer", badge: "Inpatient" },
];

type LivePatientProfile = {
  wallet: Address;
  name: string | null;
  recordCount: number;
  confirmedCount: number;
  lastRecordAt: string | null;
};

export function PatientsView() {
  return (
    <div className="space-y-6">
      <PageHeader title="My Patients" />
      <SessionGate allowedRoles={["DOCTOR"]}>
        <PatientsWorkspace />
      </SessionGate>
    </div>
  );
}

function PatientsWorkspace() {
  const searchParams = useSearchParams();
  const initialPatient = (searchParams.get("patient") ?? "") as Address | "";
  const initialTab = searchParams.get("tab") === "rx"
    ? "rx"
    : searchParams.get("tab") === "soap"
      ? "soap"
      : "records";

  const {
    isDemo,
    profile,
    ownerClient,
    requestJson,
    provider,
    sessionWallet,
    canWriteChain,
    sessionVersion,
    trackTx,
    handleApiError,
  } = useEhr();
  const { celebrate } = useSuccessFeedback();

  const [publishedKey, setPublishedKey] = useState<string | null | undefined>(
    isDemo ? "0x9f2a8b1c4d7e6f0a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef01" : undefined,
  );
  const [patients, setPatients] = useState<Address[]>([]);
  const [liveProfiles, setLiveProfiles] = useState<Record<string, LivePatientProfile>>({});
  const [cursor, setCursor] = useState<Address | null>(null);
  const [loadingPatients, setLoadingPatients] = useState(true);
  const [accessCheckError, setAccessCheckError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [selectedPatient, setSelectedPatient] = useState<Address | null>(
    initialPatient || null,
  );
  const [chartTab, setChartTab] = useState<"records" | "soap" | "rx">(initialTab);
  const [records, setRecords] = useState<OwnerRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(false);

  // Raw file upload form
  const [category, setCategory] = useState("lab-report");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // SOAP note form
  const [soapTemplateId, setSoapTemplateId] = useState("");
  const [chiefComplaint, setChiefComplaint] = useState("");
  const [subjective, setSubjective] = useState("");
  const [objective, setObjective] = useState("");
  const [assessment, setAssessment] = useState("");
  const [plan, setPlan] = useState("");

  // e-Prescription form
  const [rxPresetId, setRxPresetId] = useState("");
  const [rxMedication, setRxMedication] = useState("");
  const [rxDose, setRxDose] = useState("");
  const [rxFrequency, setRxFrequency] = useState("");
  const [rxDuration, setRxDuration] = useState("");
  const [rxRefills, setRxRefills] = useState("1");
  const [rxNotes, setRxNotes] = useState("");

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [submittedIds, setSubmittedIds] = useState<Record<string, string>>({});
  const [recordSort, setRecordSort] = useState<RecordSortState>({ field: "date", direction: "desc" });
  const [preview, setPreview] = useState<DecryptedPreview | null>(null);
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
      setAccessCheckError(null);
      try {
        const page = await fetchGrantedPage(after);
        setPatients((prev) => (after ? [...prev, ...page.patients] : page.patients));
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
          setAccessCheckError("Can't check access right now. Retry in a moment.");
          setSelectedPatient(null);
          setRecords([]);
          clearPreview();
        } else {
          toast.error(handleApiError(err));
        }
      } finally {
        setLoadingPatients(false);
      }
    },
    [ownerClient, fetchGrantedPage, handleApiError, clearPreview],
  );

  useEffect(() => {
    let cancelled = false;
    if (!isDemo && provider && sessionWallet && canWriteChain) {
      readEncryptionKey(provider, sessionWallet)
        .then((key) => {
          if (!cancelled) setPublishedKey(key);
        })
        .catch(() => {
          if (!cancelled) setPublishedKey(undefined);
        });
    }
    if (ownerClient) {
      fetchGrantedPage()
        .then((page) => {
          if (cancelled) return;
          setPatients(page.patients);
          const map: Record<string, LivePatientProfile> = {};
          for (const p of page.profiles) map[p.wallet.toLowerCase()] = p;
          setLiveProfiles(map);
          setCursor(page.nextCursor);
          if (page.patients.length > 0) {
            setSelectedPatient((current) =>
              current && page.patients.some((p) => p.toLowerCase() === current.toLowerCase())
                ? current
                : page.patients[0],
            );
          }
        })
        .catch((err) => {
          if (cancelled) return;
          if (err instanceof ApiError && err.status === 503) {
            setAccessCheckError("Can't check access right now. Retry in a moment.");
          } else {
            toast.error(handleApiError(err));
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingPatients(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [isDemo, provider, sessionWallet, canWriteChain, ownerClient, fetchGrantedPage, handleApiError, sessionVersion]);

  const fetchPatientRecords = useCallback(
    async (patient: Address) => {
      if (!ownerClient) return;
      setLoadingRecords(true);
      setAccessCheckError(null);
      clearPreview();
      try {
        const list = await ownerClient.list(patient);
        setRecords(list);
      } catch (err) {
        setRecords([]);
        clearPreview();
        if (err instanceof ApiError && err.status === 403) {
          setSelectedPatient(null);
          toast.error("Access ended for this patient.");
        } else if (err instanceof ApiError && err.status === 503) {
          setSelectedPatient(null);
          setAccessCheckError("Can't check access right now. Retry in a moment.");
        } else {
          toast.error(handleApiError(err));
        }
      } finally {
        setLoadingRecords(false);
      }
    },
    [ownerClient, clearPreview, handleApiError],
  );

  useEffect(() => {
    if (!ownerClient || !selectedPatient) return;
    let cancelled = false;
    ownerClient
      .list(selectedPatient)
      .then((list) => {
        if (!cancelled) {
          setRecords(list);
          setAccessCheckError(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setRecords([]);
        if (err instanceof ApiError && err.status === 403) {
          setSelectedPatient(null);
          toast.error("Access ended for this patient.");
        } else if (err instanceof ApiError && err.status === 503) {
          setSelectedPatient(null);
          setAccessCheckError("Can't check access right now. Retry in a moment.");
        } else {
          toast.error(handleApiError(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRecords(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerClient, selectedPatient, handleApiError]);

  async function handlePublishKey() {
    if (!ownerClient) return;
    setBusyAction("publishKey");
    try {
      const pub = await ownerClient.publishKey();
      setPublishedKey(pub);
      celebrate({
        title: "Encryption Key Published",
        badge: "X25519 On-Chain",
        subtitle: "Patients can now wrap encrypted medical record keys directly to you.",
        confetti: true,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSelectDoctorFile(file: File | null) {
    setFileError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const check = await validateClinicalFileBytes(file);
    if (!check.valid) {
      setSelectedFile(null);
      setFileError(check.error);
      if (fileRef.current) fileRef.current.value = "";
      toast.error(check.error);
      return;
    }
    setSelectedFile(file);
  }

  function handleDoctorDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    if (file) void handleSelectDoctorFile(file);
  }

  async function uploadAndAnchorForPatient(
    file: File,
    recordCategory: string,
    actionKey: string,
    successMeta?: { title: string; subtitle: string },
  ) {
    if (!ownerClient || !selectedPatient) return;
    const check = await validateClinicalFileBytes(file);
    if (!check.valid) {
      setFileError(check.error);
      toast.error(check.error);
      return;
    }
    setBusyAction(actionKey);
    try {
      const uploaded = await ownerClient.upload(file, recordCategory, selectedPatient);
      toast.success("Encrypted and wrapped for doctor & patient. Confirm anchor in wallet.");
      setRecords(await ownerClient.list(selectedPatient));

      try {
        const txHash = await ownerClient.anchor(uploaded.ciphertextHash, selectedPatient);
        trackTx(txHash, `Add ${recordCategory}`, "mined");
        setSubmittedIds((prev) => ({ ...prev, [uploaded.id]: txHash }));
        setRecords(await ownerClient.list(selectedPatient));
        celebrate({
          title: successMeta?.title ?? "Record Added to Chart",
          badge: recordCategory,
          subtitle:
            successMeta?.subtitle ??
            "Encrypted and wrapped for both clinician and patient on Base Sepolia.",
          confetti: true,
        });
      } catch (anchorErr) {
        toast.warning(
          `Uploaded, but anchor did not complete (${handleApiError(anchorErr)}). Use "Anchor on-chain" to retry.`,
        );
      }
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDoctorFileUpload(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    const check = await validateClinicalFileBytes(selectedFile);
    if (!check.valid) {
      setSelectedFile(null);
      setFileError(check.error);
      if (fileRef.current) fileRef.current.value = "";
      toast.error(check.error);
      return;
    }
    await uploadAndAnchorForPatient(selectedFile, category.trim(), "upload", {
      title: "Document Anchored to Chart",
      subtitle: `${selectedFile.name} is encrypted and accessible to both you and the patient.`,
    });
    setSelectedFile(null);
    setFileError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function applySoapTemplate(templateId: string) {
    setSoapTemplateId(templateId);
    const tpl = SOAP_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setChiefComplaint(tpl.chiefComplaint);
    setSubjective(tpl.subjective);
    setObjective(tpl.objective);
    setAssessment(tpl.assessment);
    setPlan(tpl.plan);
    toast.success(`Loaded "${tpl.label}" clinical template`);
  }

  function applyRxPreset(presetId: string) {
    setRxPresetId(presetId);
    const preset = MEDICATION_PRESETS.find((m) => m.id === presetId);
    if (!preset) return;
    setRxMedication(preset.name);
    setRxDose(preset.dose);
    setRxFrequency(preset.frequency);
    setRxDuration(preset.duration);
    setRxRefills(preset.refills);
    setRxNotes(preset.notes);
    toast.success(`Loaded ${preset.name} ${preset.dose} preset`);
  }

  async function handleSoapSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedPatient) return;
    const clinical = isDemo ? findDemoPatient(selectedPatient) : undefined;
    const text = [
      `SOAP CLINICAL ENCOUNTER NOTE`,
      `Date: ${new Date().toISOString().slice(0, 10)}`,
      `Patient: ${clinical ? `${clinical.name} (${clinical.mrn})` : selectedPatient}`,
      `Clinician: ${profile?.name ?? sessionWallet ?? "Doctor"}`,
      `Chief Complaint: ${chiefComplaint.trim()}`,
      ``,
      `S (Subjective):`,
      subjective.trim(),
      ``,
      `O (Objective):`,
      objective.trim(),
      ``,
      `A (Assessment):`,
      assessment.trim(),
      ``,
      `P (Plan):`,
      plan.trim(),
    ].join("\n");
    const file = new File([text], "soap-note.txt", { type: "text/plain" });
    await uploadAndAnchorForPatient(file, "clinical-note", "soap", {
      title: "SOAP Note Signed & Anchored",
      subtitle: `Clinical encounter saved to ${clinical?.name ?? shortAddress(selectedPatient, 5)}'s chart.`,
    });
    setSoapTemplateId("");
    setChiefComplaint("");
    setSubjective("");
    setObjective("");
    setAssessment("");
    setPlan("");
    setChartTab("records");
  }

  async function handleRxSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedPatient) return;
    const clinical = isDemo ? findDemoPatient(selectedPatient) : undefined;
    const medSummary = `${rxMedication.trim()} ${rxDose.trim()}`;
    const text = [
      `ELECTRONIC PRESCRIPTION (e-Rx)`,
      `Date: ${new Date().toISOString().slice(0, 10)}`,
      `Patient: ${clinical ? `${clinical.name} (${clinical.mrn})` : selectedPatient}`,
      `Prescriber: ${profile?.name ?? sessionWallet ?? "Doctor"}`,
      profile?.registrationNumber ? `Registration #: ${profile.registrationNumber}` : "",
      ``,
      `Medication: ${rxMedication.trim()}`,
      `Dosage: ${rxDose.trim()}`,
      `Frequency: ${rxFrequency.trim()}`,
      `Duration: ${rxDuration.trim() || "As directed"}`,
      `Refills: ${rxRefills}`,
      rxNotes.trim() ? `Instructions: ${rxNotes.trim()}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const file = new File([text], "prescription.txt", { type: "text/plain" });
    await uploadAndAnchorForPatient(file, "prescription", "rx", {
      title: "e-Prescription Issued",
      subtitle: `${medSummary} encrypted and anchored to ${clinical?.name ?? shortAddress(selectedPatient, 5)}'s chart.`,
    });
    setRxPresetId("");
    setRxMedication("");
    setRxDose("");
    setRxFrequency("");
    setRxDuration("");
    setRxRefills("1");
    setRxNotes("");
    setChartTab("records");
  }

  async function handleRetryAnchor(record: OwnerRecord) {
    if (!ownerClient || !selectedPatient) return;
    setBusyAction(`anchor:${record.id}`);
    try {
      const txHash = await ownerClient.anchor(record.ciphertextHash, selectedPatient);
      trackTx(txHash, `Anchor patient ${record.category}`, "mined");
      setSubmittedIds((prev) => ({ ...prev, [record.id]: txHash }));
      setRecords(await ownerClient.list(selectedPatient));
      toast.success("Anchor transaction mined.");
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((wallet) => {
      const info = isDemo ? findDemoPatient(wallet) : undefined;
      const live = !isDemo ? liveProfiles[wallet.toLowerCase()] : undefined;
      return (
        wallet.toLowerCase().includes(q) ||
        info?.name.toLowerCase().includes(q) ||
        info?.mrn.toLowerCase().includes(q) ||
        live?.name?.toLowerCase().includes(q)
      );
    });
  }, [patients, searchQuery, isDemo, liveProfiles]);

  const patientOptions = useMemo<EntityOption[]>(
    () =>
      patients.map((wallet) => {
        const info = isDemo ? findDemoPatient(wallet) : undefined;
        const live = !isDemo ? liveProfiles[wallet.toLowerCase()] : undefined;
        const label = info?.name ?? live?.name ?? shortAddress(wallet, 6);
        return {
          value: wallet,
          label,
          subtitle: info
            ? `${info.mrn} · ${info.age}${info.sex[0]} · Blood ${info.bloodType}`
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

  const soapTemplateOptions = useMemo<EntityOption[]>(
    () =>
      SOAP_TEMPLATES.map((tpl) => ({
        value: tpl.id,
        label: tpl.label,
        subtitle: tpl.subtitle,
        badge: "Template",
        badgeVariant: "secondary",
      })),
    [],
  );

  const rxPresetOptions = useMemo<EntityOption[]>(
    () =>
      MEDICATION_PRESETS.map((m) => ({
        value: m.id,
        label: `${m.name} ${m.dose}`,
        subtitle: `${m.frequency} · ${m.duration}`,
        badge: m.category,
        badgeVariant: "info",
        keywords: `${m.name} ${m.dose} ${m.category}`,
      })),
    [],
  );

  const selectedClinical = selectedPatient && isDemo ? findDemoPatient(selectedPatient) : undefined;
  const selectedLiveProfile =
    selectedPatient && !isDemo ? liveProfiles[selectedPatient.toLowerCase()] : undefined;
  const sortedRecords = useMemo(
    () => sortOwnerRecords(records, recordSort, submittedIds),
    [records, recordSort, submittedIds],
  );

  function handleRecordSort(field: RecordSortField) {
    setRecordSort((prev) => nextRecordSort(prev, field));
  }

  return (
    <MotionFade className="space-y-6">
      {/* Quick Patient Switcher Dropbox */}
      {patients.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex-1 sm:max-w-lg">
              <EntitySelect
                label="Quick Switch Patient"
                placeholder="Choose a patient by name, MRN, or condition…"
                searchPlaceholder="Search patient name, MRN, or diagnosis…"
                options={patientOptions}
                value={selectedPatient ?? ""}
                onChange={(val) => {
                  if (!val) return;
                  clearPreview();
                  setLoadingRecords(true);
                  setSelectedPatient(val as Address);
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedPatient && (
                <Link href={`/doctor/analytics?patient=${encodeURIComponent(selectedPatient)}`}>
                  <Button size="sm" variant="secondary">
                    <BarChart3 className="h-4 w-4" />
                    View Patient Analytics
                  </Button>
                </Link>
              )}
              <RefreshButton
                loading={loadingPatients}
                label="Refresh Roster"
                onRefresh={() => loadPatients()}
              />
            </div>
          </CardContent>
        </Card>
      )}
      {/* Compact Encryption Key Status */}
      {publishedKey !== undefined && !publishedKey && (
        <Card className="border-warning/40 bg-warning/5">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
              <div>
                <p className="text-sm font-semibold">Publish your encryption key</p>
                <p className="text-xs text-muted-foreground">
                  Patients need your on-chain X25519 public key before sharing records with you.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              disabled={!canWriteChain || busyAction !== null}
              isLoading={busyAction === "publishKey"}
              onClick={() => void handlePublishKey()}
            >
              <CheckCircle2 className="h-4 w-4" />
              Publish Key
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Roster (4 cols) */}
        <Card className="lg:col-span-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle>Patient Roster</CardTitle>
              <CardDescription>{patients.length} active grant(s)</CardDescription>
            </div>
            <RefreshButton
              iconOnly
              ariaLabel="Refresh patient roster"
              loading={loadingPatients}
              onRefresh={() => loadPatients()}
            />
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              placeholder="Search name, MRN, or 0x…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              icon={<Search className="h-4 w-4" />}
            />

            {accessCheckError ? (
              <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
                <p className="font-medium text-foreground">{accessCheckError}</p>
                <Button size="sm" variant="outline" onClick={() => void loadPatients()}>
                  Retry
                </Button>
              </div>
            ) : loadingPatients && patients.length === 0 ? (
              <SkeletonTable rows={3} />
            ) : filteredPatients.length === 0 ? (
              <EmptyState
                icon={<Stethoscope className="h-8 w-8" />}
                title={cursor ? "No active grants on this page" : "No patients found"}
                description="Patients who grant you access appear here."
              />
            ) : (
              <div className="space-y-2">
                {filteredPatients.map((wallet) => {
                  const info = isDemo ? findDemoPatient(wallet) : undefined;
                  const live = !isDemo ? liveProfiles[wallet.toLowerCase()] : undefined;
                  const active = selectedPatient?.toLowerCase() === wallet.toLowerCase();
                  return (
                    <button
                      key={wallet}
                      type="button"
                      onClick={() => {
                        clearPreview();
                        setLoadingRecords(true);
                        setSelectedPatient(wallet);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors ${
                        active
                          ? "border-primary bg-primary/5"
                          : "border-border hover:bg-muted/40"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={info?.name ?? live?.name ?? shortAddress(wallet, 2)} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {info?.name ?? live?.name ?? shortAddress(wallet, 5)}
                          </p>
                          <p className="truncate text-2xs text-muted-foreground">
                            {info
                              ? `${info.mrn} · ${info.age}${info.sex[0]} · ${info.bloodType}`
                              : live
                                ? `${shortAddress(wallet, 6)} · ${live.recordCount} record(s)`
                                : shortAddress(wallet, 6)}
                          </p>
                        </div>
                      </div>
                      {info && (
                        <Badge
                          variant={
                            info.riskLevel === "Elevated"
                              ? "destructive"
                              : info.riskLevel === "Moderate"
                                ? "warning"
                                : "success"
                          }
                          className="shrink-0 text-2xs"
                        >
                          {info.riskLevel}
                        </Badge>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {cursor && (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                isLoading={loadingPatients}
                onClick={() => void loadPatients(cursor)}
              >
                Load more patients
              </Button>
            )}
          </CardContent>
        </Card>

        {/* Right Clinical Chart (8 cols) */}
        <div className="space-y-6 lg:col-span-8">
          {!selectedPatient ? (
            <Card>
              <CardContent className="py-12">
                <EmptyState
                  icon={<FileLock2 className="h-8 w-8" />}
                  title="Select a patient"
                  description="Choose a patient from the roster to open their clinical chart, SOAP notes, e-prescriptions, and records."
                />
              </CardContent>
            </Card>
          ) : (
            <>
              {/* Patient Chart Header */}
              <Card>
                <CardContent className="space-y-4 p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex items-start gap-3">
                      <Avatar name={selectedClinical?.name ?? selectedLiveProfile?.name ?? "Patient"} size="md" />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold text-foreground">
                            {selectedClinical?.name ?? selectedLiveProfile?.name ?? shortAddress(selectedPatient, 6)}
                          </h2>
                          {selectedClinical && (
                            <Badge variant="secondary">{selectedClinical.mrn}</Badge>
                          )}
                          {!selectedClinical && selectedLiveProfile && (
                            <Badge variant="secondary">{selectedLiveProfile.confirmedCount} confirmed</Badge>
                          )}
                        </div>
                        {selectedClinical ? (
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {selectedClinical.age}y · {selectedClinical.sex} · Blood{" "}
                            {selectedClinical.bloodType} · Last visit {selectedClinical.lastVisit}
                          </p>
                        ) : (
                          <div className="mt-1">
                            <AddressChip address={selectedPatient} explorer />
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/doctor/analytics?patient=${encodeURIComponent(selectedPatient)}`}>
                        <Button size="sm" variant="secondary">
                          <BarChart3 className="h-4 w-4" />
                          Patient Analytics
                        </Button>
                      </Link>
                      <RefreshButton
                        loading={loadingRecords}
                        onRefresh={() => fetchPatientRecords(selectedPatient)}
                      />
                    </div>
                  </div>

                  {selectedClinical && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs">
                      <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-medium text-destructive">
                        <AlertTriangle className="h-3 w-3" />
                        Allergies: {selectedClinical.allergies.join(", ")}
                      </span>
                      {selectedClinical.conditions.map((c) => (
                        <Badge key={c} variant="outline" className="text-2xs">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {/* Chart Tabs */}
                  <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                    <Button
                      size="sm"
                      variant={chartTab === "records" ? "default" : "outline"}
                      onClick={() => setChartTab("records")}
                    >
                      <FileLock2 className="h-4 w-4" />
                      Records ({records.length})
                    </Button>
                    <Button
                      size="sm"
                      variant={chartTab === "soap" ? "default" : "outline"}
                      onClick={() => setChartTab("soap")}
                    >
                      <ClipboardList className="h-4 w-4" />
                      SOAP Note
                    </Button>
                    <Button
                      size="sm"
                      variant={chartTab === "rx" ? "default" : "outline"}
                      onClick={() => setChartTab("rx")}
                    >
                      <Pill className="h-4 w-4" />
                      e-Prescription
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* Tab 1: Records & File Upload */}
              {chartTab === "records" && (
                <>
                  <DocumentPreviewModal preview={preview} onClose={clearPreview} />

                  <Card>
                    <CardHeader>
                      <CardTitle>Shared Records</CardTitle>
                      <CardDescription>
                        Encrypted records available for this patient
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {loadingRecords ? (
                        <SkeletonTable rows={3} />
                      ) : records.length === 0 ? (
                        <EmptyState
                          icon={<FileLock2 className="h-8 w-8" />}
                          title="No records available"
                          description="No shared records yet. Add a SOAP note, e-prescription, or upload a file below."
                        />
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="data-table w-full text-left text-sm">
                            <thead>
                              <tr className="border-b border-border text-muted-foreground">
                                <SortableTh
                                  label="Category & ID"
                                  field="category"
                                  sort={recordSort}
                                  onSort={handleRecordSort}
                                />
                                <SortableTh
                                  label="Created"
                                  field="date"
                                  sort={recordSort}
                                  onSort={handleRecordSort}
                                />
                                <SortableTh
                                  label="Status"
                                  field="status"
                                  sort={recordSort}
                                  onSort={handleRecordSort}
                                />
                                <th className="px-3 py-2 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {sortedRecords.map((rec) => {
                                const submittedTx = submittedIds[rec.id];
                                return (
                                  <tr key={rec.id} className="border-b border-border">
                                    <td className="px-3 py-2.5">
                                      <p className="font-medium">{rec.category}</p>
                                      <p className="font-mono text-2xs text-muted-foreground">
                                        {rec.id}
                                      </p>
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">
                                      {new Date(rec.createdAt).toLocaleString()}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      {rec.confirmed ? (
                                        <Badge variant="success">Confirmed</Badge>
                                      ) : submittedTx ? (
                                        <div className="flex items-center gap-1.5">
                                          <Badge variant="info">Awaiting finality</Badge>
                                          <TxLink hash={submittedTx} />
                                        </div>
                                      ) : (
                                        <Badge variant="warning">Pending anchor</Badge>
                                      )}
                                    </td>
                                    <td className="px-3 py-2.5 text-right">
                                      <div className="flex justify-end gap-1.5">
                                        {rec.confirmed ? (
                                          <>
                                            <Button
                                              size="sm"
                                              variant="outline"
                                              disabled={busyAction !== null || !canWriteChain}
                                              isLoading={busyAction === `preview:${rec.id}`}
                                              onClick={async () => {
                                                if (!ownerClient) return;
                                                setBusyAction(`preview:${rec.id}`);
                                                clearPreview();
                                                try {
                                                  const res = await ownerClient.preview(
                                                    rec.id,
                                                    selectedPatient,
                                                  );
                                                  if (res.objectUrl)
                                                    previewUrlRef.current = res.objectUrl;
                                                  setPreview(res);
                                                } catch (err) {
                                                  toast.error(handleApiError(err));
                                                } finally {
                                                  setBusyAction(null);
                                                }
                                              }}
                                            >
                                              <Eye className="h-3.5 w-3.5" />
                                              Preview
                                            </Button>
                                            <Button
                                              size="sm"
                                              variant="secondary"
                                              disabled={busyAction !== null || !canWriteChain}
                                              isLoading={busyAction === `download:${rec.id}`}
                                              onClick={async () => {
                                                if (!ownerClient) return;
                                                setBusyAction(`download:${rec.id}`);
                                                try {
                                                  await ownerClient.saveDownload(
                                                    rec.id,
                                                    selectedPatient,
                                                  );
                                                  toast.success("Record downloaded");
                                                } catch (err) {
                                                  toast.error(handleApiError(err));
                                                } finally {
                                                  setBusyAction(null);
                                                }
                                              }}
                                            >
                                              <Download className="h-3.5 w-3.5" />
                                              Download
                                            </Button>
                                          </>
                                        ) : (
                                          <Button
                                            size="sm"
                                            disabled={
                                              busyAction !== null ||
                                              !canWriteChain ||
                                              Boolean(submittedTx)
                                            }
                                            isLoading={busyAction === `anchor:${rec.id}`}
                                            onClick={() => void handleRetryAnchor(rec)}
                                          >
                                            <Anchor className="h-3.5 w-3.5" />
                                            {submittedTx ? "Awaiting finality" : "Anchor on-chain"}
                                          </Button>
                                        )}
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
                    <CardHeader>
                      <div className="flex items-center gap-2">
                        <Upload className="h-4 w-4 text-primary" />
                        <CardTitle>Upload Document for Patient</CardTitle>
                      </div>
                      <CardDescription>Shared with patient · Max 1 MiB</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <form onSubmit={handleDoctorFileUpload} className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-3">
                          <EntitySelect
                            label="Record Category"
                            placeholder="Choose category…"
                            searchPlaceholder="Filter categories…"
                            options={DOCTOR_UPLOAD_CATEGORIES}
                            value={category}
                            onChange={setCategory}
                            disabled={busyAction !== null}
                          />
                          <Button
                            type="submit"
                            disabled={!selectedFile || !canWriteChain || busyAction !== null}
                            isLoading={busyAction === "upload"}
                          >
                            <FileLock2 className="h-4 w-4" />
                            Encrypt &amp; Add to Patient Chart
                          </Button>
                        </div>
                        <div className="space-y-2">
                          <span className="block text-sm font-medium leading-none text-foreground">
                            Clinical Document
                          </span>
                          <input
                            ref={fileRef}
                            id="doctor-patient-file"
                            type="file"
                            accept={CLINICAL_FILE_ACCEPT}
                            disabled={busyAction !== null}
                            onChange={(e) => void handleSelectDoctorFile(e.target.files?.[0] ?? null)}
                            className="sr-only"
                          />
                          <div
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragActive(true);
                            }}
                            onDragLeave={() => setDragActive(false)}
                            onDrop={handleDoctorDrop}
                            onClick={() => fileRef.current?.click()}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                fileRef.current?.click();
                              }
                            }}
                            className={cn(
                              "flex min-h-[112px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-3.5 text-center transition-all",
                              dragActive
                                ? "border-primary bg-primary/10"
                                : fileError
                                  ? "border-destructive/60 bg-destructive/5"
                                  : selectedFile
                                    ? "border-success/50 bg-success/5"
                                    : "border-border bg-muted/20 hover:border-primary/40 hover:bg-muted/40",
                            )}
                          >
                            {selectedFile ? (
                              <div className="flex w-full items-center justify-between gap-2 text-left">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
                                    <FileCheck2 className="h-4 w-4" />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-foreground">
                                      {selectedFile.name}
                                    </p>
                                    <p className="text-2xs text-muted-foreground">
                                      {formatFileSize(selectedFile.size)}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  aria-label="Remove selected file"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedFile(null);
                                    setFileError(null);
                                    if (fileRef.current) fileRef.current.value = "";
                                  }}
                                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <UploadCloud className="mb-1.5 h-6 w-6 text-primary/80" />
                                <p className="text-xs font-medium text-foreground">
                                  Drop clinical file here, or{" "}
                                  <span className="text-primary">browse</span>
                                </p>
                                <p className="mt-1 text-2xs text-muted-foreground">
                                  PDF, PNG, JPG, WEBP, TXT, CSV, JSON, XML, RTF, DICOM · Max 1 MiB
                                </p>
                              </>
                            )}
                          </div>
                          {fileError && (
                            <div
                              role="alert"
                              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                            >
                              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                              <span>{fileError}</span>
                            </div>
                          )}
                        </div>
                      </form>
                    </CardContent>
                  </Card>
                </>
              )}

              {/* Tab 2: Structured SOAP Note Composer */}
              {chartTab === "soap" && (
                <Card>
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <ClipboardList className="h-5 w-5 text-primary" />
                      <CardTitle>New SOAP Encounter Note</CardTitle>
                    </div>
                    <CardDescription>
                      Encrypted and saved as a <code className="font-mono">clinical-note</code>{" "}
                      record wrapped for both doctor and patient.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleSoapSubmit} className="space-y-4">
                      <EntitySelect
                        label="Load Clinical Template (Optional)"
                        placeholder="Start from a structured clinical template…"
                        searchPlaceholder="Search hypertension, diabetes, physical…"
                        options={soapTemplateOptions}
                        value={soapTemplateId}
                        onChange={applySoapTemplate}
                        disabled={busyAction !== null}
                        clearable
                      />
                      <Input
                        label="Chief Complaint / Visit Reason"
                        placeholder="e.g. Quarterly hypertension follow-up"
                        required
                        value={chiefComplaint}
                        onChange={(e) => setChiefComplaint(e.target.value)}
                        disabled={busyAction !== null}
                      />
                      <Textarea
                        label="Subjective (S)"
                        placeholder="Patient-reported symptoms, adherence, side effects…"
                        rows={2}
                        required
                        value={subjective}
                        onChange={(e) => setSubjective(e.target.value)}
                        disabled={busyAction !== null}
                      />
                      <Textarea
                        label="Objective (O)"
                        placeholder="Vitals (BP, HR, SpO2), exam findings, lab values…"
                        rows={2}
                        required
                        value={objective}
                        onChange={(e) => setObjective(e.target.value)}
                        disabled={busyAction !== null}
                      />
                      <Textarea
                        label="Assessment (A)"
                        placeholder="Clinical impression, differential, ICD-10 context…"
                        rows={2}
                        required
                        value={assessment}
                        onChange={(e) => setAssessment(e.target.value)}
                        disabled={busyAction !== null}
                      />
                      <Textarea
                        label="Plan (P)"
                        placeholder="Medications, labs ordered, follow-up interval…"
                        rows={2}
                        required
                        value={plan}
                        onChange={(e) => setPlan(e.target.value)}
                        disabled={busyAction !== null}
                      />
                      <Button
                        type="submit"
                        disabled={!canWriteChain || busyAction !== null}
                        isLoading={busyAction === "soap"}
                      >
                        <ClipboardList className="h-4 w-4" />
                        Sign, Encrypt &amp; Save SOAP Note
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              )}

              {/* Tab 3: e-Prescription Writer */}
              {chartTab === "rx" && (
                <Card>
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <Pill className="h-5 w-5 text-primary" />
                      <CardTitle>Write e-Prescription</CardTitle>
                    </div>
                    <CardDescription>
                      Encrypted and saved as a <code className="font-mono">prescription</code>{" "}
                      record wrapped for both doctor and patient.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleRxSubmit} className="space-y-4">
                      <EntitySelect
                        label="Medication Preset (Optional)"
                        placeholder="Quick-fill a common prescription regimen…"
                        searchPlaceholder="Search Lisinopril, Metformin, Atorvastatin…"
                        options={rxPresetOptions}
                        value={rxPresetId}
                        onChange={applyRxPreset}
                        disabled={busyAction !== null}
                        clearable
                      />
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Input
                          label="Medication Name"
                          placeholder="e.g. Lisinopril"
                          required
                          value={rxMedication}
                          onChange={(e) => setRxMedication(e.target.value)}
                          disabled={busyAction !== null}
                        />
                        <Input
                          label="Dosage"
                          placeholder="e.g. 10 mg"
                          required
                          value={rxDose}
                          onChange={(e) => setRxDose(e.target.value)}
                          disabled={busyAction !== null}
                        />
                        <Input
                          label="Frequency"
                          placeholder="e.g. Once daily in the morning"
                          required
                          value={rxFrequency}
                          onChange={(e) => setRxFrequency(e.target.value)}
                          disabled={busyAction !== null}
                        />
                        <Input
                          label="Duration"
                          placeholder="e.g. 90 days"
                          value={rxDuration}
                          onChange={(e) => setRxDuration(e.target.value)}
                          disabled={busyAction !== null}
                        />
                        <Input
                          label="Refills"
                          type="number"
                          min={0}
                          max={12}
                          value={rxRefills}
                          onChange={(e) => setRxRefills(e.target.value)}
                          disabled={busyAction !== null}
                        />
                      </div>
                      <Textarea
                        label="Patient Instructions"
                        placeholder="Take with food; monitor home blood pressure weekly."
                        rows={2}
                        value={rxNotes}
                        onChange={(e) => setRxNotes(e.target.value)}
                        disabled={busyAction !== null}
                      />
                      <Button
                        type="submit"
                        disabled={!canWriteChain || busyAction !== null}
                        isLoading={busyAction === "rx"}
                      >
                        <Pill className="h-4 w-4" />
                        Sign, Encrypt &amp; Issue Prescription
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </MotionFade>
  );
}
