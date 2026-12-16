"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { getAddress, isAddress, zeroAddress } from "viem";
import type { Address } from "viem";
import {
  CheckCircle2,
  Clock,
  Eye,
  KeyRound,
  ShieldBan,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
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
  Checkbox,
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
import { findDoctorMeta } from "@/lib/ehr/clinical-types";
import type { OwnerRecord } from "@/lib/ehr/owner-records";
import { readHasAccess, shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

type DoctorEntry = { wallet: string; name: string };
type AccessHistory = {
  grants: {
    name: "AccessGranted" | "AccessRevoked";
    doctor: string;
    expiresAt: string | null;
    transactionHash: string;
  }[];
  views: {
    recordId: string;
    doctor: string;
    doctorName: string | null;
    viewedAt: string;
  }[];
};

const DURATION_PRESETS: { id: string; label: string; subtitle: string; hours: number }[] = [
  { id: "24h", label: "24 Hours", subtitle: "Single visit window", hours: 24 },
  { id: "7d", label: "7 Days", subtitle: "Short follow-up period", hours: 24 * 7 },
  { id: "30d", label: "30 Days", subtitle: "Standard care episode", hours: 24 * 30 },
  { id: "90d", label: "90 Days", subtitle: "Quarterly chronic care", hours: 24 * 90 },
  { id: "custom", label: "Custom Date & Time", subtitle: "Pick exact expiry below", hours: 0 },
];

function toDatetimeLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function AccessView() {
  return (
    <div className="space-y-6">
      <PageHeader title="Sharing & Access" />
      <SessionGate allowedRoles={["PATIENT"]}>
        <AccessWorkspace />
      </SessionGate>
    </div>
  );
}

function AccessWorkspace() {
  const {
    isDemo,
    provider,
    sessionWallet,
    ownerClient,
    requestJson,
    trackTx,
    canWriteChain,
    sessionVersion,
    handleApiError,
  } = useEhr();
  const confirm = useConfirm();
  const { celebrate } = useSuccessFeedback();
  const searchParams = useSearchParams();
  const initialDoctor = searchParams.get("doctor") ?? "";

  const [directory, setDirectory] = useState<DoctorEntry[]>([]);
  const [records, setRecords] = useState<OwnerRecord[]>([]);
  const [history, setHistory] = useState<AccessHistory | null>(null);
  const [loading, setLoading] = useState(true);

  const [doctorWallet, setDoctorWallet] = useState(initialDoctor);
  const [useCustomWallet, setUseCustomWallet] = useState(false);
  const [durationPreset, setDurationPreset] = useState("30d");
  const [expiry, setExpiry] = useState(() =>
    toDatetimeLocal(new Date(Date.now() + 24 * 30 * 3600 * 1000)),
  );
  const [selectedRecordIds, setSelectedRecordIds] = useState<string[]>([]);
  const [liveHasAccess, setLiveHasAccess] = useState<boolean | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [shareSummary, setShareSummary] = useState<{
    doctor: Address;
    succeeded: string[];
    failed: string[];
  } | null>(null);
  const [pendingCleanupDoctor, setPendingCleanupDoctor] = useState<Address | null>(null);

  const confirmedRecords = useMemo(() => records.filter((r) => r.confirmed), [records]);
  const timezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Local time",
    [],
  );

  const doctorOptions = useMemo<EntityOption[]>(
    () =>
      directory.map((doc) => {
        const meta = isDemo ? findDoctorMeta(doc.wallet) : undefined;
        return {
          value: doc.wallet,
          label: doc.name,
          subtitle: meta
            ? `${meta.specialty} · ${shortAddress(doc.wallet, 5)}`
            : shortAddress(doc.wallet, 6),
          badge: "Verified",
          badgeVariant: "success",
          avatarName: doc.name,
          keywords: `${doc.name} ${doc.wallet} ${meta?.specialty ?? ""} ${meta?.department ?? ""}`,
        };
      }),
    [directory, isDemo],
  );

  const durationOptions = useMemo<EntityOption[]>(
    () =>
      DURATION_PRESETS.map((p) => ({
        value: p.id,
        label: p.label,
        subtitle: p.subtitle,
        badge: p.hours > 0 ? `${p.hours >= 24 ? `${p.hours / 24}d` : `${p.hours}h`}` : "Manual",
        badgeVariant: p.id === "30d" ? "default" : "secondary",
      })),
    [],
  );

  const selectedDoctorName = useMemo(
    () =>
      directory.find((d) => d.wallet.toLowerCase() === doctorWallet.trim().toLowerCase())?.name ??
      null,
    [directory, doctorWallet],
  );

  const loadAll = useCallback(async () => {
    if (!ownerClient) return;
    setLoading(true);
    try {
      const [docs, recs, hist] = await Promise.all([
        requestJson<DoctorEntry[]>("/doctors"),
        ownerClient.list(),
        requestJson<AccessHistory>("/access-history"),
      ]);
      setDirectory(docs);
      setRecords(recs);
      setHistory(hist);
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setLoading(false);
    }
  }, [ownerClient, requestJson, handleApiError]);

  useEffect(() => {
    if (!ownerClient) return;
    let cancelled = false;
    Promise.all([
      requestJson<DoctorEntry[]>("/doctors"),
      ownerClient.list(),
      requestJson<AccessHistory>("/access-history"),
    ])
      .then(([docs, recs, hist]) => {
        if (!cancelled) {
          setDirectory(docs);
          setRecords(recs);
          setHistory(hist);
        }
      })
      .catch((err) => {
        if (!cancelled) toast.error(handleApiError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ownerClient, requestJson, handleApiError, sessionVersion]);

  function handlePresetChange(presetId: string) {
    setDurationPreset(presetId);
    const match = DURATION_PRESETS.find((p) => p.id === presetId);
    if (match && match.hours > 0) {
      setExpiry(toDatetimeLocal(new Date(Date.now() + match.hours * 3600 * 1000)));
    }
  }

  function parseDoctor(): Address {
    const trimmed = doctorWallet.trim();
    if (!isAddress(trimmed) || getAddress(trimmed) === zeroAddress) {
      throw new Error("Select a verified doctor or enter a valid wallet address.");
    }
    return getAddress(trimmed);
  }

  function toggleRecordSelection(id: string) {
    setSelectedRecordIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function shareRecordBatch(recipient: Address, ids: string[]) {
    if (!ownerClient || ids.length === 0) return { succeeded: [] as string[], failed: [] as string[] };
    const succeeded: string[] = [];
    const failed: string[] = [];
    for (const id of ids) {
      try {
        await ownerClient.shareKey(id, recipient);
        succeeded.push(id);
      } catch {
        failed.push(id);
      }
    }
    setShareSummary((prev) => ({
      doctor: recipient,
      succeeded: Array.from(
        new Set([...(prev?.doctor === recipient ? prev.succeeded : []), ...succeeded]),
      ),
      failed,
    }));
    if (failed.length === 0) {
      toast.success(`Shared ${succeeded.length} of ${ids.length} record(s).`);
    } else {
      toast.warning(
        `Shared ${succeeded.length} of ${ids.length} record(s). Use "Finish sharing" to retry the remaining ${failed.length}.`,
      );
    }
    return { succeeded, failed };
  }

  async function handleGrantAndShare() {
    if (!ownerClient) return;
    setBusyAction("grant");
    setLastTxHash(null);
    setShareSummary(null);
    try {
      const recipient = parseDoctor();
      const timeMs = new Date(expiry).getTime();
      if (!Number.isFinite(timeMs) || timeMs <= Date.now()) {
        throw new Error("Choose a future access expiry date and time.");
      }
      const txHash = await ownerClient.grant(recipient, BigInt(Math.floor(timeMs / 1000)));
      setLastTxHash(txHash);
      trackTx(txHash, "Grant doctor access", "mined");
      if (!isDemo && provider && sessionWallet) {
        readHasAccess(provider, sessionWallet, recipient)
          .then(setLiveHasAccess)
          .catch(() => setLiveHasAccess(null));
      } else {
        setLiveHasAccess(true);
      }

      let sharedCount = 0;
      if (selectedRecordIds.length > 0) {
        const res = await shareRecordBatch(recipient, selectedRecordIds);
        sharedCount = res.succeeded.length;
      }

      celebrate({
        title: "Doctor Access Granted",
        badge: "Base Sepolia Confirmed",
        subtitle:
          sharedCount > 0
            ? `${selectedDoctorName ?? shortAddress(recipient, 5)} can now view ${sharedCount} shared record(s).`
            : `Permission active for ${selectedDoctorName ?? shortAddress(recipient, 5)} until ${new Date(timeMs).toLocaleDateString()}.`,
        confetti: true,
      });

      await loadAll();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShareOnly(targetDoctor?: Address, targetIds?: string[]) {
    if (!ownerClient) return;
    setBusyAction("share");
    try {
      const recipient = targetDoctor ?? parseDoctor();
      const ids = targetIds ?? selectedRecordIds;
      if (ids.length === 0) throw new Error("Select at least one confirmed record to share.");
      const res = await shareRecordBatch(recipient, ids);
      if (res.failed.length === 0 && res.succeeded.length > 0) {
        celebrate({
          title: "Record Keys Wrapped",
          badge: "X25519 Encrypted",
          subtitle: `Shared ${res.succeeded.length} record key(s) with ${selectedDoctorName ?? shortAddress(recipient, 5)}.`,
          confetti: false,
        });
      }
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRevoke() {
    if (!ownerClient) return;
    setBusyAction("revoke");
    setLastTxHash(null);
    try {
      const recipient = parseDoctor();
      const confirmed = await confirm({
        tone: "danger",
        badge: "Revoke On-Chain Grant",
        title: "Revoke Doctor Access?",
        description:
          "Ends on-chain record access and deletes all wrapped keys for this clinician. Files previously downloaded offline cannot be recalled.",
        confirmLabel: "Revoke Access",
        cancelLabel: "Cancel",
        details: [
          { label: "Clinician", value: selectedDoctorName ?? shortAddress(recipient, 6) },
          { label: "Wallet", value: recipient, mono: true },
        ],
      });
      if (!confirmed) {
        setBusyAction(null);
        return;
      }
      try {
        const txHash = await ownerClient.revoke(recipient);
        setLastTxHash(txHash);
        trackTx(txHash, "Revoke doctor access", "mined");
        setLiveHasAccess(false);
        setPendingCleanupDoctor(null);
        celebrate({
          title: "Access Revoked",
          badge: "Keys Removed",
          subtitle: `Ended on-chain access and removed wrapped keys for ${selectedDoctorName ?? shortAddress(recipient, 5)}.`,
          confetti: false,
        });
      } catch (revokeErr) {
        const msg = handleApiError(revokeErr);
        if (msg.toLowerCase().includes("clean up")) {
          setLiveHasAccess(false);
          setPendingCleanupDoctor(recipient);
        }
        toast.error(msg);
      }
      await loadAll();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCleanupKeys(target?: Address) {
    if (!ownerClient) return;
    setBusyAction("cleanup");
    try {
      const recipient = target ?? parseDoctor();
      await ownerClient.removeSharedKeys(recipient);
      setPendingCleanupDoctor(null);
      celebrate({
        title: "Shared Keys Cleaned Up",
        subtitle: "All remaining wrapped keys for this doctor were removed.",
        confetti: false,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <MotionFade className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Grant / Share / Revoke controls */}
        <Card className="lg:col-span-3">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <KeyRound className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle>Grant Access &amp; Share Keys</CardTitle>
                  <CardDescription>
                    Pick a verified clinician, choose an expiry window, and wrap selected record keys.
                  </CardDescription>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUseCustomWallet((prev) => !prev)}
                className="shrink-0 text-xs font-medium text-primary hover:underline"
              >
                {useCustomWallet ? "Pick from list" : "Custom wallet"}
              </button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {useCustomWallet ? (
              <Input
                label="Doctor wallet address"
                placeholder="0x..."
                value={doctorWallet}
                onChange={(e) => setDoctorWallet(e.target.value)}
                disabled={busyAction !== null}
                hint="Paste a verified Base Sepolia clinician address."
              />
            ) : (
              <EntitySelect
                label="Choose Doctor"
                placeholder="Search verified doctor by name, specialty, or wallet…"
                searchPlaceholder="Type doctor name or specialty…"
                emptyText="No verified doctors match your search"
                options={doctorOptions}
                value={doctorWallet}
                onChange={(val) => {
                  setDoctorWallet(val);
                  setLiveHasAccess(null);
                }}
                disabled={busyAction !== null}
                clearable
              />
            )}

            <div className="grid items-end gap-4 sm:grid-cols-2">
              <EntitySelect
                label="Access Window"
                placeholder="Select duration…"
                searchPlaceholder="Filter presets…"
                options={durationOptions}
                value={durationPreset}
                onChange={handlePresetChange}
                disabled={busyAction !== null}
              />

              <Input
                label={`Expires (${timezone})`}
                type="datetime-local"
                className="min-h-[52px]"
                value={expiry}
                onChange={(e) => {
                  setExpiry(e.target.value);
                  setDurationPreset("custom");
                }}
                disabled={busyAction !== null}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-foreground">
                  Records to share ({selectedRecordIds.length} of {confirmedRecords.length})
                </span>
                {confirmedRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedRecordIds(
                        selectedRecordIds.length === confirmedRecords.length
                          ? []
                          : confirmedRecords.map((r) => r.id),
                      )
                    }
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {selectedRecordIds.length === confirmedRecords.length
                      ? "Clear all"
                      : "Select all"}
                  </button>
                )}
              </div>
              {confirmedRecords.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  No confirmed records available yet. You can still grant access now and share keys
                  later.
                </p>
              ) : (
                <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-muted/20 p-2.5">
                  {confirmedRecords.map((rec) => {
                    const checked = selectedRecordIds.includes(rec.id);
                    return (
                      <div
                        key={rec.id}
                        className={cn(
                          "flex items-center justify-between rounded-lg border px-2.5 py-2 transition-colors",
                          checked
                            ? "border-primary/40 bg-primary/5"
                            : "border-transparent hover:bg-muted/60",
                        )}
                      >
                        <Checkbox
                          label={`${rec.category}`}
                          checked={checked}
                          onChange={() => toggleRecordSelection(rec.id)}
                          disabled={busyAction !== null}
                        />
                        <span className="font-mono text-2xs text-muted-foreground">
                          {rec.id.slice(0, 8)}… · {new Date(rec.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {liveHasAccess !== null && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-muted-foreground">Live on-chain status:</span>
                <Badge variant={liveHasAccess ? "success" : "secondary"}>
                  {liveHasAccess ? "Active" : "Ended / inactive"}
                </Badge>
              </div>
            )}

            {shareSummary && shareSummary.failed.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
                <span>
                  Shared {shareSummary.succeeded.length} of{" "}
                  {shareSummary.succeeded.length + shareSummary.failed.length} records.{" "}
                  {shareSummary.failed.length} remaining.
                </span>
                <Button
                  size="sm"
                  onClick={() => void handleShareOnly(shareSummary.doctor, shareSummary.failed)}
                  isLoading={busyAction === "share"}
                >
                  Finish sharing
                </Button>
              </div>
            )}

            {pendingCleanupDoctor && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
                <span>Access ended, but some shared keys remain.</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCleanupKeys(pendingCleanupDoctor)}
                  isLoading={busyAction === "cleanup"}
                >
                  Remove remaining keys
                </Button>
              </div>
            )}

            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button
                disabled={!canWriteChain || !doctorWallet.trim() || busyAction !== null}
                isLoading={busyAction === "grant"}
                onClick={() => void handleGrantAndShare()}
              >
                <ShieldCheck className="h-4 w-4" />
                {selectedRecordIds.length > 0
                  ? `Grant & Share (${selectedRecordIds.length})`
                  : "Grant Access"}
              </Button>
              <Button
                variant="secondary"
                disabled={
                  !canWriteChain ||
                  !doctorWallet.trim() ||
                  selectedRecordIds.length === 0 ||
                  busyAction !== null
                }
                isLoading={busyAction === "share"}
                onClick={() => void handleShareOnly()}
              >
                <KeyRound className="h-4 w-4" />
                Share Selected ({selectedRecordIds.length})
              </Button>
              <Button
                variant="destructive"
                disabled={!canWriteChain || !doctorWallet.trim() || busyAction !== null}
                isLoading={busyAction === "revoke"}
                onClick={() => void handleRevoke()}
              >
                <ShieldBan className="h-4 w-4" />
                Revoke
              </Button>
              <Button
                variant="outline"
                disabled={!doctorWallet.trim() || busyAction !== null}
                isLoading={busyAction === "cleanup"}
                onClick={() => void handleCleanupKeys()}
              >
                <Trash2 className="h-4 w-4" />
                Clean Keys
              </Button>
            </div>

            {lastTxHash && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>Transaction:</span>
                <TxLink hash={lastTxHash} />
              </div>
            )}

            {shareSummary && shareSummary.succeeded.length > 0 && (
              <div className="rounded-xl border border-success/30 bg-success/10 p-3 text-xs">
                <p className="font-semibold text-success">
                  Wrapped {shareSummary.succeeded.length} record key(s):
                </p>
                <ul className="mt-1 space-y-0.5 font-mono text-2xs text-foreground">
                  {shareSummary.succeeded.map((id) => {
                    const rec = records.find((r) => r.id === id);
                    return (
                      <li key={id} className="flex items-center gap-1.5">
                        <CheckCircle2 className="h-3 w-3 text-success" />
                        <span>{rec?.category ?? "Record"}</span>
                        <span className="text-muted-foreground">({id.slice(0, 8)}…)</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Verified Doctor Quick-Pick Cards */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>Verified Clinicians</CardTitle>
              <CardDescription>{directory.length} active on Base Sepolia</CardDescription>
            </div>
            <RefreshButton
              iconOnly
              ariaLabel="Refresh doctor directory"
              loading={loading}
              onRefresh={loadAll}
            />
          </CardHeader>
          <CardContent>
            {loading ? (
              <SkeletonTable rows={3} />
            ) : directory.length === 0 ? (
              <EmptyState
                icon={<Users className="h-8 w-8" />}
                title="No active doctors"
                description="Verified doctors appear here once approved on Base Sepolia."
              />
            ) : (
              <div className="space-y-2">
                {directory.map((doc) => {
                  const selected =
                    doctorWallet.trim().toLowerCase() === doc.wallet.toLowerCase();
                  const meta = isDemo ? findDoctorMeta(doc.wallet) : undefined;
                  return (
                    <button
                      key={doc.wallet}
                      type="button"
                      onClick={() => {
                        setDoctorWallet(doc.wallet);
                        setUseCustomWallet(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition-all",
                        selected
                          ? "border-primary bg-primary/5 shadow-card"
                          : "border-border hover:border-primary/30 hover:bg-muted/40",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={doc.name} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">{doc.name}</p>
                          <p className="truncate text-2xs text-muted-foreground">
                            {meta ? meta.specialty : shortAddress(doc.wallet, 5)}
                          </p>
                        </div>
                      </div>
                      <Badge variant={selected ? "default" : "outline"} className="shrink-0 text-2xs">
                        {selected ? (
                          <span className="inline-flex items-center gap-1">
                            <UserCheck className="h-3 w-3" />
                            Selected
                          </span>
                        ) : (
                          "Pick"
                        )}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Indexed Access History & Audit */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Finalized Grants &amp; Revocations</CardTitle>
              <CardDescription>Indexed from Base Sepolia registry events</CardDescription>
            </div>
            <RefreshButton loading={loading} onRefresh={loadAll} />
          </CardHeader>
          <CardContent>
            {loading ? (
              <SkeletonTable rows={3} />
            ) : !history || history.grants.length === 0 ? (
              <EmptyState
                icon={<Clock className="h-8 w-8" />}
                title="No finalized grant events"
                description="Grant or revoke events appear after Base Sepolia finality."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="px-3 py-2">Event</th>
                      <th className="px-3 py-2">Doctor</th>
                      <th className="px-3 py-2">Expiry</th>
                      <th className="px-3 py-2 text-right">Tx</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.grants.map((g, idx) => (
                      <tr key={g.transactionHash + idx} className="border-b border-border">
                        <td className="px-3 py-2.5">
                          <Badge
                            variant={g.name === "AccessGranted" ? "success" : "destructive"}
                          >
                            {g.name === "AccessGranted" ? "Granted" : "Revoked"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5">
                          <AddressChip address={g.doctor} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted-foreground">
                          {g.expiresAt
                            ? new Date(Number(g.expiresAt) * 1000).toLocaleString()
                            : "—"}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <TxLink hash={g.transactionHash} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Doctor Download Audit</CardTitle>
            <CardDescription>Recorded whenever a doctor fetches an encrypted record</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <SkeletonTable rows={3} />
            ) : !history || history.views.length === 0 ? (
              <EmptyState
                icon={<Eye className="h-8 w-8" />}
                title="No doctor views recorded"
                description="Audit entries appear here when an authorized doctor downloads your records."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="px-3 py-2">Doctor</th>
                      <th className="px-3 py-2">Record ID</th>
                      <th className="px-3 py-2 text-right">Viewed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.views.map((v, idx) => (
                      <tr key={v.viewedAt + idx} className="border-b border-border">
                        <td className="px-3 py-2.5">
                          {v.doctorName && (
                            <p className="text-xs font-medium text-foreground">{v.doctorName}</p>
                          )}
                          <AddressChip address={v.doctor} />
                        </td>
                        <td className="px-3 py-2.5 font-mono text-2xs text-muted-foreground">
                          {v.recordId.slice(0, 12)}…
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right text-xs text-muted-foreground">
                          {new Date(v.viewedAt).toLocaleString()}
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
    </MotionFade>
  );
}
