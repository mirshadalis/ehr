"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import {
  AlertCircle,
  Anchor,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileLock2,
  Trash2,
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
  EntitySelect,
  Input,
  MotionFade,
  RefreshButton,
  SkeletonTable,
  useConfirm,
  useSuccessFeedback,
} from "@/components/ui";
import type { EntityOption } from "@/components/ui";
import type { DecryptedPreview, OwnerRecord } from "@/lib/ehr/owner-records";
import {
  CLINICAL_FILE_ACCEPT,
  formatFileSize,
  validateClinicalFileBytes,
} from "@/lib/ehr/file-validation";
import { cn } from "@/lib/utils";

type AnchorStage = "idle" | "encrypting" | "uploaded" | "awaiting_wallet" | "mined" | "awaiting_finality";

const CATEGORY_OPTIONS: EntityOption[] = [
  { value: "lab-report", label: "Lab Report", subtitle: "Blood panels, HbA1c, lipid profiles", badge: "Labs" },
  { value: "prescription", label: "Prescription", subtitle: "Medication orders & refills", badge: "e-Rx" },
  { value: "imaging", label: "Imaging / Radiology", subtitle: "X-Ray, MRI, CT reports", badge: "Imaging" },
  { value: "clinical-note", label: "Clinical Note", subtitle: "SOAP notes & visit summaries", badge: "Notes" },
  { value: "discharge-summary", label: "Discharge Summary", subtitle: "Hospital & ER discharge docs", badge: "Inpatient" },
  { value: "immunization", label: "Immunization", subtitle: "Vaccination certificates", badge: "Vaccine" },
  { value: "__custom__", label: "Custom Category…", subtitle: "Enter a custom category slug", badge: "Custom", badgeVariant: "outline" },
];

export function RecordsView() {
  return (
    <div className="space-y-6">
      <PageHeader title="Medical Records" />
      <SessionGate allowedRoles={["PATIENT"]}>
        <RecordsWorkspace />
      </SessionGate>
    </div>
  );
}

function RecordsWorkspace() {
  const {
    ownerClient,
    sessionWallet,
    canWriteChain,
    sessionVersion,
    trackTx,
    updateTxStatus,
    handleApiError,
  } = useEhr();
  const confirm = useConfirm();
  const { celebrate } = useSuccessFeedback();

  const [records, setRecords] = useState<OwnerRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [categoryPreset, setCategoryPreset] = useState("lab-report");
  const [customCategory, setCustomCategory] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [stage, setStage] = useState<AnchorStage>("idle");
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [submittedIds, setSubmittedIds] = useState<Record<string, `0x${string}`>>({});
  const [pendingCleanupIds, setPendingCleanupIds] = useState<string[]>([]);

  const [categoryFilter, setCategoryFilter] = useState("");
  const [dayFilter, setDayFilter] = useState("");
  const [sort, setSort] = useState<RecordSortState>({ field: "date", direction: "desc" });

  const [preview, setPreview] = useState<DecryptedPreview | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const effectiveCategory =
    categoryPreset === "__custom__" ? customCategory.trim() : categoryPreset;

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

  const loadRecords = useCallback(async () => {
    if (!ownerClient) return;
    setLoadingList(true);
    setListError(null);
    try {
      const list = await ownerClient.list();
      setRecords(list);
    } catch (err) {
      setListError(handleApiError(err));
    } finally {
      setLoadingList(false);
    }
  }, [ownerClient, handleApiError]);

  useEffect(() => {
    if (!ownerClient) return;
    let cancelled = false;
    ownerClient
      .list()
      .then((list) => {
        if (!cancelled) {
          setRecords(list);
          setListError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setListError(handleApiError(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerClient, handleApiError, sessionVersion]);

  useEffect(() => {
    const pendingEntries = Object.entries(submittedIds);
    if (!ownerClient || pendingEntries.length === 0) return;

    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      ownerClient
        .list()
        .then((list) => {
          setRecords(list);
          for (const [id, hash] of pendingEntries) {
            if (list.some((r) => r.id === id && r.confirmed)) {
              updateTxStatus(hash, "synced");
              setSubmittedIds((prev) => {
                const next = { ...prev };
                delete next[id];
                return next;
              });
            }
          }
        })
        .catch(() => {
          // Keep polling quietly
        });
    }, 12_000);

    return () => window.clearInterval(timer);
  }, [ownerClient, submittedIds, updateTxStatus]);

  const filterCategoryOptions = useMemo<EntityOption[]>(() => {
    const cats = Array.from(new Set(records.map((r) => r.category))).sort();
    return [
      { value: "", label: "All Categories", badge: `${records.length}`, badgeVariant: "secondary" },
      ...cats.map((cat) => ({
        value: cat,
        label: cat,
        badge: `${records.filter((r) => r.category === cat).length}`,
        badgeVariant: "outline" as const,
      })),
    ];
  }, [records]);

  const visibleRecords = useMemo(() => {
    const filtered = records.filter(
      (r) =>
        (!categoryFilter || r.category === categoryFilter) &&
        (!dayFilter || r.createdAt.startsWith(dayFilter)),
    );
    return sortOwnerRecords(filtered, sort, submittedIds);
  }, [records, categoryFilter, dayFilter, sort, submittedIds]);

  function handleSort(field: RecordSortField) {
    setSort((prev) => nextRecordSort(prev, field));
  }

  async function handleSelectFile(file: File | null) {
    setFileError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const check = await validateClinicalFileBytes(file);
    if (!check.valid) {
      setSelectedFile(null);
      setFileError(check.error);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.error(check.error);
      return;
    }
    setSelectedFile(file);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    if (file) void handleSelectFile(file);
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!ownerClient || !selectedFile) return;
    if (!effectiveCategory) {
      toast.error("Select or enter a record category.");
      return;
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(effectiveCategory)) {
      toast.error("Category must be 1–64 letters, numbers, hyphens, or underscores.");
      return;
    }
    const fileCheck = await validateClinicalFileBytes(selectedFile);
    if (!fileCheck.valid) {
      setSelectedFile(null);
      setFileError(fileCheck.error);
      if (fileInputRef.current) fileInputRef.current.value = "";
      toast.error(fileCheck.error);
      return;
    }
    const fileName = selectedFile.name;
    setBusyAction("upload");
    setLastTxHash(null);
    setStage("encrypting");
    try {
      const uploaded = await ownerClient.upload(selectedFile, effectiveCategory);
      setStage("uploaded");
      toast.success("Ciphertext uploaded. Confirm the on-chain anchor in your wallet.");
      setSelectedFile(null);
      setFileError(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadRecords();

      setStage("awaiting_wallet");
      try {
        const txHash = await ownerClient.anchor(uploaded.ciphertextHash, undefined, (hash) => {
          setLastTxHash(hash);
          trackTx(hash, `Anchor ${effectiveCategory}`, "submitted");
        });
        setLastTxHash(txHash);
        trackTx(txHash, `Anchor ${effectiveCategory}`, "mined");
        setStage("mined");
        setSubmittedIds((prev) => ({ ...prev, [uploaded.id]: txHash }));
        setStage("awaiting_finality");
        await loadRecords();
        celebrate({
          title: "Record Encrypted & Anchored",
          badge: effectiveCategory,
          subtitle: `${fileName} is AES-256-GCM encrypted and anchored on Base Sepolia.`,
          confetti: true,
        });
      } catch (anchorErr) {
        const msg = handleApiError(anchorErr);
        toast.warning(
          `Encrypted file saved. Signature still needed (${msg}). Use "Anchor on-chain" on the pending record.`,
        );
      }
    } catch (err) {
      setStage("idle");
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetryAnchor(record: OwnerRecord) {
    if (!ownerClient) return;
    setBusyAction(`anchor:${record.id}`);
    setStage("awaiting_wallet");
    setLastTxHash(null);
    try {
      const txHash = await ownerClient.anchor(record.ciphertextHash, undefined, (hash) => {
        setLastTxHash(hash);
        trackTx(hash, `Anchor ${record.category}`, "submitted");
      });
      setLastTxHash(txHash);
      trackTx(txHash, `Anchor ${record.category}`, "mined");
      setStage("awaiting_finality");
      setSubmittedIds((prev) => ({ ...prev, [record.id]: txHash }));
      await loadRecords();
      celebrate({
        title: "Anchor Confirmed",
        badge: record.category,
        subtitle: "Integrity digest submitted to EHRRegistry on Base Sepolia.",
        confetti: true,
      });
    } catch (err) {
      setStage("idle");
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePreview(record: OwnerRecord) {
    if (!ownerClient) return;
    setBusyAction(`preview:${record.id}`);
    clearPreview();
    try {
      const result = await ownerClient.preview(record.id);
      if (result.objectUrl) previewUrlRef.current = result.objectUrl;
      setPreview(result);
      toast.success("Record verified on-chain and decrypted in memory");
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDownload(record: OwnerRecord) {
    if (!ownerClient) return;
    setBusyAction(`download:${record.id}`);
    try {
      await ownerClient.saveDownload(record.id);
      celebrate({
        title: "Decrypted File Downloaded",
        badge: record.category,
        subtitle: "Verified against on-chain SHA-256 digest before saving locally.",
        confetti: false,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDelete(record: OwnerRecord) {
    if (!ownerClient) return;
    const confirmed = await confirm({
      tone: "danger",
      badge: "Irreversible Action",
      title: "Delete Medical Record?",
      description:
        "This permanently deletes the encrypted record and removes all shared clinician decryption keys. This action cannot be undone.",
      confirmLabel: "Delete Permanently",
      cancelLabel: "Keep Record",
      details: [
        { label: "Category", value: record.category },
        { label: "Record ID", value: record.id, mono: true },
        { label: "Uploaded", value: new Date(record.createdAt).toLocaleString() },
      ],
    });
    if (!confirmed) return;
    setBusyAction(`delete:${record.id}`);
    try {
      await ownerClient.remove(record.id);
      if (preview?.id === record.id) clearPreview();
      setPendingCleanupIds((prev) => prev.filter((id) => id !== record.id));
      toast.success("Record deleted");
      await loadRecords();
    } catch (err) {
      const msg = handleApiError(err);
      setPendingCleanupIds((prev) => (prev.includes(record.id) ? prev : [...prev, record.id]));
      toast.error(`Hidden from your records. Storage cleanup pending (${msg}).`);
      await loadRecords();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetryCleanup(id: string) {
    if (!ownerClient) return;
    setBusyAction(`cleanup:${id}`);
    try {
      await ownerClient.remove(id);
      setPendingCleanupIds((prev) => prev.filter((item) => item !== id));
      toast.success("Storage cleanup completed");
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  const stageSteps: { id: AnchorStage; label: string }[] = [
    { id: "uploaded", label: "Encrypted & Uploaded" },
    { id: "awaiting_wallet", label: "Wallet Signature" },
    { id: "mined", label: "Tx Mined" },
    { id: "awaiting_finality", label: "Finality Sync" },
  ];
  const stageOrder: Record<AnchorStage, number> = {
    idle: -1,
    encrypting: -1,
    uploaded: 0,
    awaiting_wallet: 1,
    mined: 2,
    awaiting_finality: 3,
  };

  return (
    <MotionFade className="space-y-6">
      {/* Upload & Anchor card */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Upload className="h-4 w-4" />
            </span>
            <div>
              <CardTitle>Encrypt &amp; Upload Record</CardTitle>
              <CardDescription>Encrypted in browser · Max 1 MiB</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleUpload} className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <EntitySelect
                label="Record Category"
                placeholder="Choose a medical category…"
                searchPlaceholder="Search lab, prescription, imaging…"
                options={CATEGORY_OPTIONS}
                value={categoryPreset}
                onChange={setCategoryPreset}
                disabled={busyAction !== null}
              />

              {categoryPreset === "__custom__" && (
                <Input
                  label="Custom category slug"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  maxLength={64}
                  required
                  disabled={busyAction !== null}
                  placeholder="e.g. cardiology-ecg"
                  hint="1–64 chars (letters, numbers, hyphens, underscores)."
                />
              )}

              <Button
                type="submit"
                size="lg"
                className="w-full sm:w-auto"
                isLoading={busyAction === "upload"}
                disabled={!selectedFile || !effectiveCategory || !canWriteChain || busyAction !== null}
              >
                <FileLock2 className="h-4 w-4" />
                Encrypt, Upload &amp; Anchor
              </Button>
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-medium leading-none text-foreground">
                Clinical Document
              </span>
              <input
                ref={fileInputRef}
                id="record-file"
                type="file"
                accept={CLINICAL_FILE_ACCEPT}
                disabled={busyAction !== null}
                onChange={(e) => void handleSelectFile(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={cn(
                  "flex min-h-[124px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center transition-all",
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
                  <div className="flex w-full items-center justify-between gap-3 text-left">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
                        <FileCheck2 className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {selectedFile.name}
                        </p>
                        <p className="text-2xs text-muted-foreground">
                          {formatFileSize(selectedFile.size)} · download envelope ~
                          {formatFileSize(4 * Math.ceil((selectedFile.size + 16) / 3))}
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
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <>
                    <UploadCloud className="mb-2 h-7 w-7 text-primary/80" />
                    <p className="text-sm font-medium text-foreground">
                      Drop a medical file here, or <span className="text-primary">browse</span>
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

          {stage !== "idle" && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {stageSteps.map((s, idx) => {
                    const reached = stageOrder[stage] >= idx;
                    return (
                      <span
                        key={s.id}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium",
                          reached
                            ? "bg-primary/10 text-primary"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {reached ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {s.label}
                      </span>
                    );
                  })}
                </div>
                {lastTxHash && <TxLink hash={lastTxHash} />}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* In-memory decrypted document preview modal */}
      <DocumentPreviewModal preview={preview} onClose={clearPreview} />

      {/* Records list */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Your Encrypted Vault</CardTitle>
          <RefreshButton
            loading={loadingList}
            disabled={busyAction !== null}
            onRefresh={loadRecords}
          />
        </CardHeader>
        <CardContent className="space-y-4">
          {records.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <EntitySelect
                label="Filter by Category"
                placeholder="All categories"
                searchPlaceholder="Filter categories…"
                options={filterCategoryOptions}
                value={categoryFilter}
                onChange={setCategoryFilter}
                clearable
              />
              <Input
                label="Upload Date (UTC)"
                type="date"
                value={dayFilter}
                onChange={(e) => setDayFilter(e.target.value)}
              />
            </div>
          )}

          {pendingCleanupIds.length > 0 && (
            <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
              <p className="font-medium text-foreground">
                Hidden from your records. Storage cleanup pending:
              </p>
              <div className="flex flex-wrap gap-2">
                {pendingCleanupIds.map((id) => (
                  <Button
                    key={id}
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    isLoading={busyAction === `cleanup:${id}`}
                    onClick={() => void handleRetryCleanup(id)}
                  >
                    Retry cleanup ({id.slice(0, 8)}…)
                  </Button>
                ))}
              </div>
            </div>
          )}

          {listError && (
            <div className="flex items-center justify-between rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <span>{listError}</span>
              <Button size="sm" variant="outline" onClick={() => void loadRecords()}>
                Retry
              </Button>
            </div>
          )}

          {loadingList ? (
            <SkeletonTable rows={4} />
          ) : visibleRecords.length === 0 ? (
            <EmptyState
              icon={<FileLock2 className="h-8 w-8" />}
              title={records.length === 0 ? "No records uploaded yet" : "No matching records"}
              description={
                records.length === 0
                  ? "Drop a medical file above to encrypt and anchor it on Base Sepolia."
                  : "Try clearing the category or date filter."
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <SortableTh
                      label="Category & ID"
                      field="category"
                      sort={sort}
                      onSort={handleSort}
                    />
                    <SortableTh
                      label="Uploaded"
                      field="date"
                      sort={sort}
                      onSort={handleSort}
                    />
                    <SortableTh
                      label="Status"
                      field="status"
                      sort={sort}
                      onSort={handleSort}
                    />
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRecords.map((record) => {
                    const submittedTx = submittedIds[record.id];
                    const authoredByOther = Boolean(
                      record.author &&
                        sessionWallet &&
                        record.author.toLowerCase() !== sessionWallet.toLowerCase(),
                    );
                    return (
                      <tr key={record.id} className="border-b border-border hover:bg-muted/30">
                        <td className="px-3 py-3">
                          <p className="font-medium text-foreground">{record.category}</p>
                          <p className="font-mono text-2xs text-muted-foreground">{record.id}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground">
                          {new Date(record.createdAt).toLocaleString()}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {record.confirmed ? (
                              <Badge variant="success">Confirmed</Badge>
                            ) : submittedTx ? (
                              <>
                                <Badge variant="info">Awaiting finality</Badge>
                                <TxLink hash={submittedTx} />
                              </>
                            ) : (
                              <Badge variant="warning">Pending anchor</Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {record.confirmed ? (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busyAction !== null || !canWriteChain}
                                  isLoading={busyAction === `preview:${record.id}`}
                                  onClick={() => void handlePreview(record)}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Preview
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={busyAction !== null || !canWriteChain}
                                  isLoading={busyAction === `download:${record.id}`}
                                  onClick={() => void handleDownload(record)}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  Download
                                </Button>
                              </>
                            ) : authoredByOther ? (
                              <Badge variant="outline">Clinician anchor pending</Badge>
                            ) : (
                              <Button
                                size="sm"
                                disabled={
                                  busyAction !== null || !canWriteChain || Boolean(submittedTx)
                                }
                                isLoading={busyAction === `anchor:${record.id}`}
                                onClick={() => void handleRetryAnchor(record)}
                              >
                                <Anchor className="h-3.5 w-3.5" />
                                {submittedTx ? "Awaiting finality" : "Anchor on-chain"}
                              </Button>
                            )}
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Delete record ${record.category}`}
                              disabled={busyAction !== null}
                              onClick={() => void handleDelete(record)}
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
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
    </MotionFade>
  );
}
