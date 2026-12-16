import type { Address, Hex } from "viem";

function shortAddress(address: string, chars = 4): string {
  if (!address || address.length < chars * 2 + 4) return address;
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

export type LogRoleScope = "PATIENT" | "DOCTOR" | "ADMIN";
export type LogCategory = "records" | "access" | "appointments" | "governance" | "account";
export type LogSeverity = "success" | "info" | "warning" | "critical";

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  roleScope: LogRoleScope;
  category: LogCategory;
  severity: LogSeverity;
  action: string;
  title: string;
  adminRedactedTitle: string;
  detail: string;
  adminRedactedDetail: string;
  actorWallet: Address;
  actorLabel?: string;
  targetWallet?: Address;
  targetLabel?: string;
  resourceId?: string;
  txHash?: Hex;
  tags: string[];
}

export interface RenderedActivityLog {
  id: string;
  timestamp: string;
  roleScope: LogRoleScope;
  category: LogCategory;
  severity: LogSeverity;
  action: string;
  title: string;
  detail: string;
  actorWallet: Address;
  actorDisplay: string;
  targetWallet?: Address;
  targetDisplay?: string;
  resourceId?: string;
  txHash?: Hex;
  tags: string[];
  phiRedacted: boolean;
}

export const PRESET_LOG_TAGS = [
  "reviewed",
  "flagged",
  "compliance",
  "billing",
  "urgent",
  "audit-ready",
] as const;

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
}

/**
 * Projects a raw ActivityLogEntry for the active viewer's RBAC role:
 * - PATIENT: only events owned by or targeting this patient wallet (e.g. doctor viewed their record).
 * - DOCTOR: only events authored by or targeting this doctor wallet (never admin governance or other doctors).
 * - ADMIN: all system-wide events across every role, strictly redacting all patient PHI (names, filenames, clinical text).
 */
export function filterAndProjectLogs(
  entries: ActivityLogEntry[],
  viewerRole: LogRoleScope | "PENDING",
  viewerWallet: Address | null,
  tagOverrides?: Record<string, string[]>,
): RenderedActivityLog[] {
  const walletLower = viewerWallet?.toLowerCase() ?? "";

  const scoped = entries.filter((entry) => {
    if (viewerRole === "ADMIN") return true;
    if (viewerRole === "PATIENT") {
      if (entry.roleScope === "ADMIN") return false;
      if (entry.roleScope === "PATIENT") {
        return !walletLower || entry.actorWallet.toLowerCase() === walletLower;
      }
      // Show doctors viewing/adding records ONLY when this patient is the target
      if (entry.roleScope === "DOCTOR") {
        return Boolean(walletLower && entry.targetWallet?.toLowerCase() === walletLower);
      }
      return false;
    }
    if (viewerRole === "DOCTOR") {
      if (entry.roleScope === "ADMIN") return false;
      if (entry.roleScope === "DOCTOR") {
        return !walletLower || entry.actorWallet.toLowerCase() === walletLower;
      }
      // Show patient grant/revoke/booking events ONLY when this doctor is the target
      if (entry.roleScope === "PATIENT" && (entry.category === "access" || entry.category === "appointments")) {
        return Boolean(walletLower && entry.targetWallet?.toLowerCase() === walletLower);
      }
      return false;
    }
    // PENDING: only own account events
    return Boolean(walletLower && entry.actorWallet.toLowerCase() === walletLower);
  });

  const isAdmin = viewerRole === "ADMIN";

  return scoped.map((entry) => {
    const mergedTags = tagOverrides?.[entry.id] ?? entry.tags;

    if (isAdmin) {
      const actorIsPatient = entry.roleScope === "PATIENT";
      const targetIsPatient =
        entry.targetWallet !== undefined &&
        (entry.roleScope === "DOCTOR" ||
          (entry.roleScope === "ADMIN" && entry.category === "appointments"));

      return {
        id: entry.id,
        timestamp: entry.timestamp,
        roleScope: entry.roleScope,
        category: entry.category,
        severity: entry.severity,
        action: entry.action,
        title: entry.adminRedactedTitle,
        detail: entry.adminRedactedDetail,
        actorWallet: entry.actorWallet,
        actorDisplay: actorIsPatient
          ? `Patient (${shortAddress(entry.actorWallet, 4)})`
          : entry.actorLabel ?? shortAddress(entry.actorWallet, 5),
        targetWallet: entry.targetWallet,
        targetDisplay: entry.targetWallet
          ? targetIsPatient
            ? `Patient (${shortAddress(entry.targetWallet, 4)})`
            : entry.targetLabel ?? shortAddress(entry.targetWallet, 5)
          : undefined,
        resourceId: entry.resourceId,
        txHash: entry.txHash,
        tags: mergedTags,
        phiRedacted: true,
      };
    }

    return {
      id: entry.id,
      timestamp: entry.timestamp,
      roleScope: entry.roleScope,
      category: entry.category,
      severity: entry.severity,
      action: entry.action,
      title: entry.title,
      detail: entry.detail,
      actorWallet: entry.actorWallet,
      actorDisplay: entry.actorLabel ?? shortAddress(entry.actorWallet, 5),
      targetWallet: entry.targetWallet,
      targetDisplay: entry.targetWallet
        ? entry.targetLabel ?? shortAddress(entry.targetWallet, 5)
        : undefined,
      resourceId: entry.resourceId,
      txHash: entry.txHash,
      tags: mergedTags,
      phiRedacted: false,
    };
  });
}

function escapeCsvCell(value: string): string {
  // Neutralize spreadsheet formula injection (CWE-1236) on leading formula triggers
  const safeValue = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

export function buildLogsCsv(logs: RenderedActivityLog[]): string {
  const headers = [
    "timestamp_utc",
    "log_id",
    "role_scope",
    "category",
    "severity",
    "action",
    "title",
    "detail",
    "actor",
    "actor_wallet",
    "target",
    "target_wallet",
    "resource_id",
    "tx_hash",
    "tags",
    "phi_redacted",
  ];
  const rows = logs.map((l) => [
    l.timestamp,
    l.id,
    l.roleScope,
    l.category,
    l.severity,
    l.action,
    l.title,
    l.detail,
    l.actorDisplay,
    l.actorWallet,
    l.targetDisplay ?? "",
    l.targetWallet ?? "",
    l.resourceId ?? "",
    l.txHash ?? "",
    l.tags.join(";"),
    String(l.phiRedacted),
  ]);

  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

export function buildLogsJson(
  logs: RenderedActivityLog[],
  meta: {
    viewerRole: string;
    phiRedacted: boolean;
    activeFilters: Record<string, string>;
  },
): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      portal: "EHR (Base Sepolia)",
      viewerRole: meta.viewerRole,
      phiRedacted: meta.phiRedacted,
      activeFilters: meta.activeFilters,
      totalRecords: logs.length,
      logs,
    },
    null,
    2,
  );
}
