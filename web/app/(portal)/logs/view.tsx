"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { formatEther } from "viem";
import type { Address, Hex } from "viem";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  FileSpreadsheet,
  FilterX,
  Info,
  Plus,
  ScrollText,
  Search,
  Tag,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { SessionGate } from "@/components/ehr/session-gate";
import { AddressChip, TxLink } from "@/components/ehr/tx-badge";
import {
  AnimatedCounter,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  EntitySelect,
  Input,
  MotionFade,
  RefreshButton,
  SkeletonTable,
} from "@/components/ui";
import type { EntityOption } from "@/components/ui";
import {
  buildLogsCsv,
  buildLogsJson,
  filterAndProjectLogs,
  normalizeTag,
  PRESET_LOG_TAGS,
  type ActivityLogEntry,
  type LogCategory,
  type LogSeverity,
  type RenderedActivityLog,
} from "@/lib/ehr/activity-logs";
import type { Appointment } from "@/lib/ehr/appointment-wallet";
import { triggerBlobDownload } from "@/lib/ehr/preview-detect";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

type LogSortField = "timestamp" | "title" | "category" | "severity";
type SortDir = "asc" | "desc";

const CATEGORY_META: Record<
  LogCategory,
  { label: string; badgeVariant: "default" | "info" | "success" | "warning" | "secondary" }
> = {
  records: { label: "Records", badgeVariant: "info" },
  access: { label: "Access & Keys", badgeVariant: "default" },
  appointments: { label: "Appointments", badgeVariant: "success" },
  governance: { label: "Governance", badgeVariant: "warning" },
  account: { label: "Account", badgeVariant: "secondary" },
};

const SEVERITY_RANK: Record<LogSeverity, number> = {
  critical: 3,
  warning: 2,
  success: 1,
  info: 0,
};

const CATEGORY_OPTIONS: EntityOption[] = [
  { value: "", label: "All Categories", badge: "All", badgeVariant: "secondary" },
  { value: "records", label: "Medical Records", subtitle: "Uploads, anchors, deletions", badge: "Records", badgeVariant: "info" },
  { value: "access", label: "Access & Views", subtitle: "Grants, revocations, chart reads", badge: "Access", badgeVariant: "default" },
  { value: "appointments", label: "Appointments & Escrow", subtitle: "Bookings, fees, settlements", badge: "Escrow", badgeVariant: "success" },
  { value: "governance", label: "Governance & Disputes", subtitle: "Clinician approvals, escalations", badge: "Admin", badgeVariant: "warning" },
  { value: "account", label: "Account & Keys", subtitle: "Profile edits, X25519 keys", badge: "Account", badgeVariant: "secondary" },
];

const SEVERITY_OPTIONS: EntityOption[] = [
  { value: "", label: "All Severities", badge: "All", badgeVariant: "secondary" },
  { value: "critical", label: "Critical", subtitle: "Disputes, suspensions", badge: "Critical", badgeVariant: "destructive" },
  { value: "warning", label: "Warning", subtitle: "Pending anchors, revocations, deletes", badge: "Warning", badgeVariant: "warning" },
  { value: "success", label: "Success", subtitle: "Confirmed on-chain events", badge: "Success", badgeVariant: "success" },
  { value: "info", label: "Info", subtitle: "Reads, rate updates, metadata", badge: "Info", badgeVariant: "info" },
];

const ROLE_OPTIONS: EntityOption[] = [
  { value: "", label: "All Roles", badge: "Global", badgeVariant: "secondary" },
  { value: "PATIENT", label: "Patient Events", subtitle: "PHI redacted to wallet hash", badge: "PATIENT", badgeVariant: "info" },
  { value: "DOCTOR", label: "Doctor Events", subtitle: "Clinical & schedule activity", badge: "DOCTOR", badgeVariant: "default" },
  { value: "ADMIN", label: "Admin Governance", subtitle: "Verifications & disputes", badge: "ADMIN", badgeVariant: "warning" },
];

function tagChipClass(tag: string): string {
  switch (tag) {
    case "urgent":
    case "flagged":
      return "border-destructive/35 bg-destructive/10 text-destructive";
    case "compliance":
    case "audit-ready":
      return "border-primary/30 bg-primary/10 text-primary dark:text-[#98A2FF]";
    case "reviewed":
      return "border-success/35 bg-success/10 text-success";
    case "billing":
      return "border-warning/35 bg-warning/10 text-warning";
    default:
      return "border-border bg-muted/60 text-foreground dark:bg-[#090C2A] dark:text-[#D9DCFF]";
  }
}

function SeverityIcon({ severity }: { severity: LogSeverity }) {
  switch (severity) {
    case "critical":
      return <AlertOctagon className="h-4 w-4 shrink-0 text-destructive" />;
    case "warning":
      return <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />;
    case "success":
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />;
    default:
      return <Info className="h-4 w-4 shrink-0 text-info" />;
  }
}

export function ActivityLogsView() {
  return (
    <SessionGate>
      <ActivityLogsWorkspace />
    </SessionGate>
  );
}

function ActivityLogsWorkspace() {
  const {
    isDemo,
    profile,
    sessionWallet,
    ownerClient,
    appointmentWallet,
    requestJson,
    transactions,
    getDemoLogs,
    addLogTag,
    removeLogTag,
    liveTagOverrides,
    logVersion,
    sessionVersion,
  } = useEhr();

  const viewerRole = profile?.role ?? "PENDING";
  const isAdmin = viewerRole === "ADMIN";

  const [liveEntries, setLiveEntries] = useState<ActivityLogEntry[]>([]);
  const [loadingLive, setLoadingLive] = useState(!isDemo);

  // Filters
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Sorting & expansion & inline tagging
  const [sortField, setSortField] = useState<LogSortField>("timestamp");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [taggingId, setTaggingId] = useState<string | null>(null);
  const [customTagInput, setCustomTagInput] = useState("");

  const collectLiveLogs = useCallback(async (): Promise<ActivityLogEntry[]> => {
    if (isDemo || !sessionWallet) return [];
    const assembled: ActivityLogEntry[] = [];

    let loadedFromServer = false;
    try {
      const serverLogs = await requestJson<ActivityLogEntry[]>("/logs");
      if (Array.isArray(serverLogs)) {
        assembled.push(...serverLogs);
        loadedFromServer = true;
      }
    } catch {
      // Fall back to assembling logs from individual endpoints if /logs is unavailable
    }

    if (!loadedFromServer && viewerRole === "PATIENT" && ownerClient) {
      const [recs, hist, appts] = await Promise.all([
        ownerClient.list().catch(() => []),
        requestJson<{
          grants: { name: "AccessGranted" | "AccessRevoked"; doctor: string; expiresAt: string | null; transactionHash: string }[];
          views: { recordId: string; doctor: string; doctorName: string | null; viewedAt: string }[];
        }>("/access-history").catch(() => ({ grants: [], views: [] })),
        appointmentWallet?.appointments().catch(() => []) ?? Promise.resolve([]),
      ]);

      for (const r of recs) {
        assembled.push({
          id: `live-rec-${r.id}`,
          timestamp: r.createdAt,
          roleScope: "PATIENT",
          category: "records",
          severity: r.confirmed ? "success" : "warning",
          action: r.confirmed ? "RecordAnchored" : "RecordUploaded",
          title: r.confirmed
            ? `Anchored ${r.category} on Base Sepolia`
            : `Uploaded ${r.category} (Pending Anchor)`,
          adminRedactedTitle: `Patient Record Event (${r.category})`,
          detail: `Record ${r.id} (${r.category})`,
          adminRedactedDetail: `Record ${r.id} (${r.category})`,
          actorWallet: sessionWallet,
          actorLabel: profile?.name,
          resourceId: r.id,
          tags: [],
        });
      }
      for (const v of hist.views) {
        assembled.push({
          id: `live-view-${v.recordId}-${v.viewedAt}`,
          timestamp: v.viewedAt,
          roleScope: "DOCTOR",
          category: "access",
          severity: "info",
          action: "RecordViewed",
          title: `${v.doctorName ?? shortAddress(v.doctor, 5)} viewed record`,
          adminRedactedTitle: "Clinician Accessed Authorized Record",
          detail: `Authorized read on record ${v.recordId}`,
          adminRedactedDetail: `Authorized read on record ${v.recordId}`,
          actorWallet: v.doctor as Address,
          actorLabel: v.doctorName ?? undefined,
          targetWallet: sessionWallet,
          resourceId: v.recordId,
          tags: [],
        });
      }
      for (const g of hist.grants) {
        assembled.push({
          id: `live-grant-${g.transactionHash}`,
          timestamp: new Date().toISOString(),
          roleScope: "PATIENT",
          category: "access",
          severity: g.name === "AccessGranted" ? "success" : "warning",
          action: g.name,
          title:
            g.name === "AccessGranted"
              ? `Granted Access to ${shortAddress(g.doctor, 5)}`
              : `Revoked Access for ${shortAddress(g.doctor, 5)}`,
          adminRedactedTitle: g.name,
          detail: `On-chain access event for ${g.doctor}`,
          adminRedactedDetail: `On-chain access event for ${shortAddress(g.doctor, 5)}`,
          actorWallet: sessionWallet,
          targetWallet: g.doctor as Address,
          txHash: g.transactionHash as Hex,
          tags: [],
        });
      }
      for (const a of appts as Appointment[]) {
        const eth = formatEther(BigInt(a.amountWei));
        assembled.push({
          id: `live-appt-${a.escrow}-${a.id}`,
          timestamp: new Date(Number(a.slotStart) * 1000).toISOString(),
          roleScope: "PATIENT",
          category: "appointments",
          severity: a.status === "DISPUTED" ? "critical" : a.status === "CANCELLED" ? "warning" : "success",
          action: `Appointment${a.status}`,
          title: `Appointment #${a.id} — ${a.status}`,
          adminRedactedTitle: `Escrow Appointment #${a.id} (${a.status})`,
          detail: `${eth} Base Sepolia ETH with ${shortAddress(a.doctor, 5)}`,
          adminRedactedDetail: `${eth} Base Sepolia ETH on escrow ${shortAddress(a.escrow, 4)}`,
          actorWallet: sessionWallet,
          targetWallet: a.doctor,
          resourceId: `appointment:#${a.id}`,
          txHash: a.transactionHash,
          tags: [],
        });
      }
    } else if (!loadedFromServer && viewerRole === "DOCTOR" && appointmentWallet) {
      const appts = await appointmentWallet.appointments().catch(() => []);
      for (const a of appts) {
        const eth = formatEther(BigInt(a.amountWei));
        assembled.push({
          id: `live-doc-appt-${a.escrow}-${a.id}`,
          timestamp: new Date(Number(a.slotStart) * 1000).toISOString(),
          roleScope: "DOCTOR",
          category: "appointments",
          severity: a.status === "DISPUTED" ? "critical" : a.status === "CANCELLED" ? "warning" : "success",
          action: `Appointment${a.status}`,
          title: `Consultation #${a.id} — ${a.status}`,
          adminRedactedTitle: `Escrow Appointment #${a.id} (${a.status})`,
          detail: `${eth} Base Sepolia ETH · Patient ${shortAddress(a.patient, 5)}`,
          adminRedactedDetail: `${eth} Base Sepolia ETH on escrow ${shortAddress(a.escrow, 4)}`,
          actorWallet: sessionWallet,
          targetWallet: a.patient,
          resourceId: `appointment:#${a.id}`,
          txHash: a.transactionHash,
          tags: [],
        });
      }
    } else if (!loadedFromServer && viewerRole === "ADMIN") {
      const [audit, disputes] = await Promise.all([
        requestJson<{ action: string; doctor: Address; transactionHash: string }[]>("/admin/audit").catch(() => []),
        requestJson<Appointment[]>("/admin/appointments/disputes").catch(() => []),
      ]);
      for (const ev of audit) {
        assembled.push({
          id: `live-admin-${ev.transactionHash}`,
          timestamp: new Date().toISOString(),
          roleScope: "ADMIN",
          category: "governance",
          severity: ev.action === "DoctorSuspended" ? "critical" : "success",
          action: ev.action,
          title: `${ev.action} (${shortAddress(ev.doctor, 5)})`,
          adminRedactedTitle: `${ev.action} (${shortAddress(ev.doctor, 5)})`,
          detail: `EHRRegistry governance event for ${ev.doctor}`,
          adminRedactedDetail: `EHRRegistry governance event for ${ev.doctor}`,
          actorWallet: sessionWallet,
          targetWallet: ev.doctor,
          txHash: ev.transactionHash as Hex,
          tags: ["compliance"],
        });
      }
      for (const d of disputes) {
        const eth = formatEther(BigInt(d.amountWei));
        assembled.push({
          id: `live-dispute-${d.escrow}-${d.id}`,
          timestamp: new Date(Number(d.slotStart) * 1000).toISOString(),
          roleScope: "PATIENT",
          category: "appointments",
          severity: "critical",
          action: "AppointmentDisputed",
          title: `Escrow Dispute #${d.id} (${eth} ETH)`,
          adminRedactedTitle: `Escrow Dispute #${d.id} (${eth} ETH)`,
          detail: `Frozen on escrow ${shortAddress(d.escrow, 4)}`,
          adminRedactedDetail: `Escrow appointment #${d.id} (${eth} ETH) frozen awaiting admin resolution.`,
          actorWallet: d.patient,
          targetWallet: d.doctor,
          resourceId: `appointment:#${d.id}`,
          txHash: d.transactionHash,
          tags: ["urgent", "billing"],
        });
      }
    }

    for (const tx of transactions) {
      if (!assembled.some((a) => a.txHash?.toLowerCase() === tx.hash.toLowerCase())) {
        assembled.push({
          id: `live-tx-${tx.hash}`,
          timestamp: new Date(tx.createdAt).toISOString(),
          roleScope: viewerRole === "PENDING" ? "PATIENT" : viewerRole,
          category: "account",
          severity: tx.status === "failed" ? "critical" : "success",
          action: "OnChainTx",
          title: tx.label,
          adminRedactedTitle: tx.label,
          detail: `Transaction status: ${tx.status}`,
          adminRedactedDetail: `Transaction status: ${tx.status}`,
          actorWallet: sessionWallet,
          txHash: tx.hash,
          tags: [],
        });
      }
    }

    return assembled;
  }, [isDemo, sessionWallet, viewerRole, ownerClient, appointmentWallet, requestJson, profile?.name, transactions]);

  async function handleRefreshLive() {
    setLoadingLive(true);
    try {
      setLiveEntries(await collectLiveLogs());
    } finally {
      setLoadingLive(false);
    }
  }

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    collectLiveLogs()
      .then((list) => {
        if (!cancelled) setLiveEntries(list);
      })
      .finally(() => {
        if (!cancelled) setLoadingLive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, collectLiveLogs, sessionVersion]);

  const rawEntries = useMemo(() => {
    void logVersion;
    return isDemo ? getDemoLogs() : liveEntries;
  }, [isDemo, getDemoLogs, liveEntries, logVersion]);

  const scopedLogs = useMemo(
    () =>
      filterAndProjectLogs(
        rawEntries,
        viewerRole,
        sessionWallet,
        isDemo ? undefined : liveTagOverrides,
      ),
    [rawEntries, viewerRole, sessionWallet, isDemo, liveTagOverrides],
  );

  // Build dynamic tag filter options
  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const log of scopedLogs) {
      for (const tag of log.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [scopedLogs]);

  const tagOptions = useMemo<EntityOption[]>(() => {
    const opts: EntityOption[] = [
      { value: "", label: "All Tags", badge: `${scopedLogs.length}`, badgeVariant: "secondary" },
      { value: "__untagged__", label: "Untagged Only", subtitle: "Entries with no tags yet", badge: "None", badgeVariant: "outline" },
    ];
    for (const [tag, count] of allTags) {
      opts.push({
        value: tag,
        label: `#${tag}`,
        badge: `${count}`,
        badgeVariant: tag === "urgent" || tag === "flagged" ? "destructive" : "secondary",
      });
    }
    return opts;
  }, [allTags, scopedLogs.length]);

  const hasActiveFilters = Boolean(
    query.trim() || categoryFilter || severityFilter || tagFilter || roleFilter || dateFrom || dateTo,
  );

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = scopedLogs.filter((log) => {
      if (categoryFilter && log.category !== categoryFilter) return false;
      if (severityFilter && log.severity !== severityFilter) return false;
      if (roleFilter && log.roleScope !== roleFilter) return false;
      if (tagFilter === "__untagged__" && log.tags.length > 0) return false;
      if (tagFilter && tagFilter !== "__untagged__" && !log.tags.includes(tagFilter)) return false;
      if (dateFrom && log.timestamp.slice(0, 10) < dateFrom) return false;
      if (dateTo && log.timestamp.slice(0, 10) > dateTo) return false;
      if (q) {
        const haystack = [
          log.title,
          log.detail,
          log.action,
          log.category,
          log.severity,
          log.roleScope,
          log.actorDisplay,
          log.actorWallet,
          log.targetDisplay ?? "",
          log.targetWallet ?? "",
          log.resourceId ?? "",
          log.txHash ?? "",
          ...log.tags,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortField === "timestamp") {
        cmp = Date.parse(a.timestamp) - Date.parse(b.timestamp);
      } else if (sortField === "title") {
        cmp = a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      } else if (sortField === "category") {
        cmp = a.category.localeCompare(b.category);
      } else {
        cmp = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      }
      if (cmp === 0) cmp = Date.parse(b.timestamp) - Date.parse(a.timestamp);
      return cmp * dir;
    });
  }, [
    scopedLogs,
    query,
    categoryFilter,
    severityFilter,
    roleFilter,
    tagFilter,
    dateFrom,
    dateTo,
    sortField,
    sortDir,
  ]);

  function toggleSort(field: LogSortField) {
    if (sortField === field) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir(field === "title" || field === "category" ? "asc" : "desc");
    }
  }

  function clearAllFilters() {
    setQuery("");
    setCategoryFilter("");
    setSeverityFilter("");
    setTagFilter("");
    setRoleFilter("");
    setDateFrom("");
    setDateTo("");
  }

  function handleAddTag(logId: string, rawTag: string) {
    const added = addLogTag(logId, rawTag);
    if (!added) {
      toast.error("Enter a valid tag (letters, numbers, hyphens).");
      return;
    }
    setCustomTagInput("");
    toast.success(`Added tag #${added}`);
  }

  function handleCustomTagSubmit(e: FormEvent, logId: string) {
    e.preventDefault();
    if (!customTagInput.trim()) return;
    handleAddTag(logId, customTagInput);
  }

  function handleExportCsv() {
    if (filteredLogs.length === 0) {
      toast.info("No matching logs to export.");
      return;
    }
    const csv = buildLogsCsv(filteredLogs);
    const bytes = new TextEncoder().encode(csv);
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `ehr-logs-${viewerRole.toLowerCase()}-${stamp}.csv`;
    triggerBlobDownload(bytes, fileName, "text/csv;charset=utf-8");
    toast.success(`Exported ${filteredLogs.length} log entries to ${fileName}`);
  }

  function handleExportJson() {
    if (filteredLogs.length === 0) {
      toast.info("No matching logs to export.");
      return;
    }
    const activeFilters: Record<string, string> = {};
    if (query.trim()) activeFilters.search = query.trim();
    if (categoryFilter) activeFilters.category = categoryFilter;
    if (severityFilter) activeFilters.severity = severityFilter;
    if (tagFilter) activeFilters.tag = tagFilter;
    if (roleFilter) activeFilters.role = roleFilter;
    if (dateFrom) activeFilters.dateFrom = dateFrom;
    if (dateTo) activeFilters.dateTo = dateTo;

    const json = buildLogsJson(filteredLogs, {
      viewerRole,
      phiRedacted: isAdmin,
      activeFilters,
    });
    const bytes = new TextEncoder().encode(json);
    const stamp = new Date().toISOString().slice(0, 10);
    const fileName = `ehr-logs-${viewerRole.toLowerCase()}-${stamp}.json`;
    triggerBlobDownload(bytes, fileName, "application/json;charset=utf-8");
    toast.success(`Exported ${filteredLogs.length} log entries to ${fileName}`);
  }

  const onChainCount = useMemo(
    () => filteredLogs.filter((l) => Boolean(l.txHash)).length,
    [filteredLogs],
  );
  const taggedCount = useMemo(
    () => filteredLogs.filter((l) => l.tags.length > 0).length,
    [filteredLogs],
  );
  const alertCount = useMemo(
    () => filteredLogs.filter((l) => l.severity === "critical" || l.severity === "warning").length,
    [filteredLogs],
  );

  function renderSortButton(field: LogSortField, label: string) {
    const active = sortField === field;
    return (
      <button
        type="button"
        onClick={() => toggleSort(field)}
        className={cn(
          "group inline-flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left font-semibold transition-colors hover:text-foreground",
          active ? "text-primary" : "text-muted-foreground",
        )}
      >
        <span>{label}</span>
        {active ? (
          sortDir === "asc" ? (
            <ArrowUp className="h-3.5 w-3.5 text-primary" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5 text-primary" />
          )
        ) : (
          <ArrowUpDown className="h-3.5 w-3.5 opacity-45 group-hover:opacity-100" />
        )}
      </button>
    );
  }

  return (
    <MotionFade className="space-y-6">
      <PageHeader
        title={isAdmin ? "System Audit Logs" : "Activity Logs"}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <RefreshButton
              loading={loadingLive}
              label="Refresh"
              onRefresh={async () => {
                if (!isDemo) await handleRefreshLive();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={filteredLogs.length === 0}
              onClick={handleExportCsv}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={filteredLogs.length === 0}
              onClick={handleExportJson}
            >
              <FileJson className="h-3.5 w-3.5" />
              Export JSON
            </Button>
          </div>
        }
      />

      {/* Compact 4-Tile Summary Bar */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Matching Events</p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                <AnimatedCounter value={filteredLogs.length} />
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                  / {scopedLogs.length}
                </span>
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <ScrollText className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">On-Chain Anchored</p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                <AnimatedCounter value={onChainCount} />
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-success/10 text-success">
              <CheckCircle2 className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Tagged Entries</p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                <AnimatedCounter value={taggedCount} />
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-info/10 text-info">
              <Tag className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Warnings &amp; Critical</p>
              <p className="mt-1 text-2xl font-bold text-foreground">
                <AnimatedCounter value={alertCount} />
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </span>
          </CardContent>
        </Card>
      </div>

      {/* Filter & Search Toolbar */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
          <CardTitle>Filters</CardTitle>
          {hasActiveFilters && (
            <Button size="sm" variant="ghost" onClick={clearAllFilters}>
              <FilterX className="h-3.5 w-3.5" />
              Clear filters
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="md:col-span-2">
              <Input
                label="Search logs"
                placeholder="Search action, summary, wallet, record ID, tx hash, or #tag…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                icon={<Search className="h-4 w-4" />}
              />
            </div>
            <EntitySelect
              label="Category"
              placeholder="All categories"
              searchPlaceholder="Filter category…"
              options={
                isAdmin
                  ? CATEGORY_OPTIONS
                  : CATEGORY_OPTIONS.filter((c) => c.value !== "governance")
              }
              value={categoryFilter}
              onChange={setCategoryFilter}
              clearable
            />
            <EntitySelect
              label="Severity"
              placeholder="All severities"
              searchPlaceholder="Filter severity…"
              options={SEVERITY_OPTIONS}
              value={severityFilter}
              onChange={setSeverityFilter}
              clearable
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <EntitySelect
              label="Filter by Tag"
              placeholder="All tags"
              searchPlaceholder="Search tags…"
              options={tagOptions}
              value={tagFilter}
              onChange={setTagFilter}
              clearable
            />
            {isAdmin && (
              <EntitySelect
                label="Role Scope"
                placeholder="All roles"
                searchPlaceholder="Filter by role…"
                options={ROLE_OPTIONS}
                value={roleFilter}
                onChange={setRoleFilter}
                clearable
              />
            )}
            <Input
              label="From Date (UTC)"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
            <Input
              label="To Date (UTC)"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>

          {/* Quick Tag Filter Pills */}
          {allTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
              <span className="mr-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
                Quick tags:
              </span>
              {allTags.slice(0, 10).map(([tag, count]) => {
                const active = tagFilter === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTagFilter(active ? "" : tag)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-2xs font-semibold transition-all",
                      active
                        ? "border-primary bg-primary text-white"
                        : tagChipClass(tag),
                    )}
                  >
                    <span>#{tag}</span>
                    <span className="opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Audit Log Table */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>
            Audit Entries{" "}
            <span className="ml-1 text-xs font-normal text-muted-foreground">
              ({filteredLogs.length} / {scopedLogs.length})
            </span>
          </CardTitle>
          <div className="flex items-center gap-1.5 text-2xs text-muted-foreground">
            <Download className="h-3.5 w-3.5" />
            <span>Exports active view</span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loadingLive ? (
            <div className="p-5">
              <SkeletonTable rows={5} />
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<ScrollText className="h-8 w-8" />}
                title={scopedLogs.length === 0 ? "No activity logs yet" : "No matching log entries"}
                description={
                  scopedLogs.length === 0
                    ? "Actions you take across records, sharing, and appointments will appear here."
                    : "Try clearing one or more filters to view all authorized logs."
                }
                action={
                  hasActiveFilters
                    ? { label: "Clear filters", onClick: clearAllFilters }
                    : undefined
                }
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="w-8 px-2 py-2.5" aria-label="Expand details" />
                    <th
                      aria-sort={
                        sortField === "timestamp"
                          ? sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-3 py-2.5"
                    >
                      {renderSortButton("timestamp", "Timestamp")}
                    </th>
                    <th
                      aria-sort={
                        sortField === "title"
                          ? sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-3 py-2.5"
                    >
                      {renderSortButton("title", "Event & Details")}
                    </th>
                    <th
                      aria-sort={
                        sortField === "category"
                          ? sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-3 py-2.5"
                    >
                      {renderSortButton("category", "Category")}
                    </th>
                    <th
                      aria-sort={
                        sortField === "severity"
                          ? sortDir === "asc"
                            ? "ascending"
                            : "descending"
                          : "none"
                      }
                      className="px-3 py-2.5"
                    >
                      {renderSortButton("severity", "Severity")}
                    </th>
                    <th className="px-3 py-2.5">Tags</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.map((log: RenderedActivityLog) => {
                    const expanded = expandedId === log.id;
                    const editingTags = taggingId === log.id;
                    const catMeta = CATEGORY_META[log.category];

                    return (
                      <Fragment key={log.id}>
                        <tr className="border-b border-border align-top transition-colors hover:bg-muted/25">
                          <td className="px-2 py-3">
                            <button
                              type="button"
                              aria-label={expanded ? "Collapse log details" : "Expand log details"}
                              aria-expanded={expanded}
                              onClick={() => setExpandedId(expanded ? null : log.id)}
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              {expanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          </td>

                          <td className="whitespace-nowrap px-3 py-3">
                            <p className="font-mono text-xs font-medium text-foreground">
                              {new Date(log.timestamp).toLocaleDateString()}
                            </p>
                            <p className="font-mono text-2xs text-muted-foreground">
                              {new Date(log.timestamp).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                                second: "2-digit",
                              })}
                            </p>
                          </td>

                          <td className="min-w-[280px] max-w-md px-3 py-3">
                            <div className="flex items-start gap-2">
                              <SeverityIcon severity={log.severity} />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="font-semibold text-foreground">{log.title}</p>
                                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground dark:bg-[#090C2A]">
                                    {log.action}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-xs text-muted-foreground">{log.detail}</p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
                                  <span>Actor: {log.actorDisplay}</span>
                                  {log.targetDisplay && <span>· Target: {log.targetDisplay}</span>}
                                  {log.txHash && <TxLink hash={log.txHash} />}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="whitespace-nowrap px-3 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <Badge variant={catMeta.badgeVariant}>{catMeta.label}</Badge>
                              {isAdmin && (
                                <Badge variant="outline" className="font-mono text-[10px]">
                                  {log.roleScope}
                                </Badge>
                              )}
                            </div>
                          </td>

                          <td className="whitespace-nowrap px-3 py-3">
                            <Badge
                              variant={
                                log.severity === "critical"
                                  ? "destructive"
                                  : log.severity === "warning"
                                    ? "warning"
                                    : log.severity === "success"
                                      ? "success"
                                      : "info"
                              }
                            >
                              {log.severity.toUpperCase()}
                            </Badge>
                          </td>

                          <td className="min-w-[200px] px-3 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {log.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-semibold",
                                    tagChipClass(tag),
                                  )}
                                >
                                  <span>#{tag}</span>
                                  <button
                                    type="button"
                                    aria-label={`Remove tag ${tag}`}
                                    onClick={() => removeLogTag(log.id, tag)}
                                    className="cursor-pointer rounded-full opacity-70 hover:opacity-100"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </span>
                              ))}
                              <button
                                type="button"
                                onClick={() => {
                                  setTaggingId(editingTags ? null : log.id);
                                  setCustomTagInput("");
                                }}
                                aria-label={`Add tag to ${log.action}`}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-border px-2 py-0.5 text-2xs font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                              >
                                <Plus className="h-3 w-3" />
                                Tag
                              </button>
                            </div>

                            {editingTags && (
                              <div className="mt-2 space-y-2 rounded-lg border border-border bg-card p-2.5 shadow-dropdown dark:bg-[#090C2A]">
                                <div className="flex flex-wrap gap-1">
                                  {PRESET_LOG_TAGS.filter((t) => !log.tags.includes(t)).map(
                                    (preset) => (
                                      <button
                                        key={preset}
                                        type="button"
                                        onClick={() => handleAddTag(log.id, preset)}
                                        className={cn(
                                          "cursor-pointer rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-85",
                                          tagChipClass(preset),
                                        )}
                                      >
                                        +{preset}
                                      </button>
                                    ),
                                  )}
                                </div>
                                <form
                                  onSubmit={(e) => handleCustomTagSubmit(e, log.id)}
                                  className="flex items-center gap-1.5"
                                >
                                  <input
                                    type="text"
                                    value={customTagInput}
                                    onChange={(e) => setCustomTagInput(e.target.value)}
                                    placeholder="Custom tag (e.g. q4-audit)…"
                                    maxLength={28}
                                    aria-label="Custom tag name"
                                    className="h-7 flex-1 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus:border-primary"
                                  />
                                  <Button
                                    type="submit"
                                    size="sm"
                                    disabled={!normalizeTag(customTagInput)}
                                    className="h-7 px-2 text-2xs"
                                  >
                                    Add
                                  </Button>
                                </form>
                              </div>
                            )}
                          </td>
                        </tr>

                        {expanded && (
                          <tr className="border-b border-border bg-muted/20 dark:bg-[#090C2A]/60">
                            <td colSpan={6} className="px-5 py-3.5">
                              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                                <div>
                                  <p className="text-2xs font-medium text-muted-foreground">
                                    Event ID &amp; UTC Timestamp
                                  </p>
                                  <p className="mt-1 font-mono text-2xs text-foreground">
                                    {log.id}
                                  </p>
                                  <p className="font-mono text-2xs text-muted-foreground">
                                    {log.timestamp}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-2xs font-medium text-muted-foreground">
                                    Actor Wallet
                                  </p>
                                  <div className="mt-1">
                                    <AddressChip address={log.actorWallet} explorer />
                                  </div>
                                </div>
                                <div>
                                  <p className="text-2xs font-medium text-muted-foreground">
                                    Target / Resource
                                  </p>
                                  {log.targetWallet ? (
                                    <div className="mt-1">
                                      <AddressChip address={log.targetWallet} explorer />
                                    </div>
                                  ) : (
                                    <p className="mt-1 text-2xs text-muted-foreground">—</p>
                                  )}
                                  {log.resourceId && (
                                    <p className="mt-1 break-all font-mono text-2xs text-foreground">
                                      {log.resourceId}
                                    </p>
                                  )}
                                </div>
                                <div>
                                  <p className="text-2xs font-medium text-muted-foreground">
                                    Verification &amp; Privacy
                                  </p>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                    {log.txHash ? (
                                      <TxLink hash={log.txHash} />
                                    ) : (
                                      <Badge variant="secondary">Off-chain event</Badge>
                                    )}
                                    {log.phiRedacted && (
                                      <Badge variant="outline">PHI Redacted</Badge>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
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
