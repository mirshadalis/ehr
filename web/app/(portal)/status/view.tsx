"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  Link2,
  Server,
  XCircle,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { SessionGate } from "@/components/ehr/session-gate";
import { AddressChip } from "@/components/ehr/tx-badge";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  RefreshButton,
  Skeleton,
} from "@/components/ui";
import { apiUrl } from "@/lib/ehr/api-url";
import { BASE_SEPOLIA_CHAIN_ID, contractDeployments } from "@/lib/ehr/wallet-encryption";

const SERVICE_META = [
  { key: "api", label: "EHR API", icon: Server, detail: "HTTP endpoints & SIWE session auth" },
  { key: "database", label: "PostgreSQL Database", icon: Database, detail: "Profiles, metadata & checkpoints" },
  { key: "rpc", label: "Base Sepolia RPC", icon: Link2, detail: "Live on-chain grant & receipt checks" },
  { key: "pinata", label: "Pinata Storage", icon: HardDrive, detail: "Encrypted ciphertext pinning" },
  { key: "indexer", label: "Finality Indexer", icon: Activity, detail: "Confirmed records, approvals & bookings" },
] as const;

type ServiceKey = (typeof SERVICE_META)[number]["key"];
type HealthPayload = {
  services: Record<ServiceKey, "up" | "down">;
  lagBlocks: string | null;
};

type ContractTelemetry = {
  name: string;
  role: string;
  address: string;
  startBlock: number;
  lastProcessedBlock: string | null;
  lagBlocks: string | null;
};

type AdminSystemPayload = {
  checkedAt: string;
  status: "ok" | "degraded";
  chainId: number;
  finalizedBlock: string | null;
  lagBlocks: string | null;
  services: Record<ServiceKey, "up" | "down">;
  probes: {
    databaseMs: number | null;
    rpcMs: number | null;
    pinataMs: number | null;
  };
  contracts: ContractTelemetry[];
};

type LiveHealthResult = {
  payload: HealthPayload;
  system: AdminSystemPayload | null;
  httpStatus: number;
  latencyMs: number;
};

async function fetchHealth(
  includeAdminSystem: boolean,
  signal?: AbortSignal,
): Promise<LiveHealthResult> {
  const started = performance.now();
  const timeout = AbortSignal.timeout(8000);
  const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;

  if (includeAdminSystem) {
    try {
      const sysRes = await fetch(apiUrl("/admin/system"), {
        credentials: "include",
        cache: "no-store",
        signal: combinedSignal,
      });
      if (sysRes.ok) {
        const sys = (await sysRes.json()) as AdminSystemPayload;
        if (sys?.services) {
          return {
            payload: { services: sys.services, lagBlocks: sys.lagBlocks },
            system: sys,
            httpStatus: sys.status === "ok" ? 200 : 503,
            latencyMs: Math.round(performance.now() - started),
          };
        }
      }
    } catch {
      // Fall back to public /health endpoint below
    }
  }

  const response = await fetch(apiUrl("/health"), {
    cache: "no-store",
    signal: combinedSignal,
  });
  const latencyMs = Math.round(performance.now() - started);
  if (!response.ok && response.status !== 503) {
    throw new Error(`Status check failed (${response.status})`);
  }
  const data = (await response.json()) as HealthPayload;
  if (!data?.services) throw new Error("Invalid health payload");
  return { payload: data, system: null, httpStatus: response.status, latencyMs };
}

export function StatusView() {
  const { isDemo, isActiveAdmin } = useEhr();
  const useAdminSystem = !isDemo && isActiveAdmin;

  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [system, setSystem] = useState<AdminSystemPayload | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(true);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setUnavailable(false);
    try {
      const result = await fetchHealth(useAdminSystem, signal);
      if (!signal?.aborted) {
        setHealth(result.payload);
        setSystem(result.system);
        setHttpStatus(result.httpStatus);
        setLatencyMs(result.latencyMs);
        setCheckedAt(new Date().toLocaleTimeString());
      }
    } catch {
      if (!signal?.aborted) {
        // Keep last successful observation visible when a refresh fails (§9)
        setUnavailable(true);
      }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [useAdminSystem]);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(useAdminSystem, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setHealth(result.payload);
          setSystem(result.system);
          setHttpStatus(result.httpStatus);
          setLatencyMs(result.latencyMs);
          setUnavailable(false);
          setCheckedAt(new Date().toLocaleTimeString());
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setUnavailable(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [useAdminSystem]);

  const allOperational =
    Boolean(health) &&
    !unavailable &&
    Object.values(health!.services).every((state) => state === "up");

  const indexerOnlyDegraded =
    Boolean(health) &&
    !unavailable &&
    health!.services.api === "up" &&
    health!.services.database === "up" &&
    health!.services.rpc === "up" &&
    health!.services.pinata === "up" &&
    health!.services.indexer === "down";

  const statusTone: "success" | "warning" | "destructive" = unavailable
    ? "destructive"
    : allOperational
      ? "success"
      : indexerOnlyDegraded
        ? "warning"
        : health
          ? "destructive"
          : "success";

  const statusLabel = unavailable
    ? "Unavailable"
    : allOperational
      ? "Operational"
      : indexerOnlyDegraded
        ? "Indexer Syncing"
        : health
          ? "Degraded"
          : httpStatus === 200
            ? "Operational"
            : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Service Status"
        actions={
          <RefreshButton
            loading={busy}
            label="Refresh"
            loadingLabel="Checking…"
            onRefresh={() => refresh()}
          />
        }
      />

      <SessionGate allowedRoles={["ADMIN"]}>

      {/* Backend Health Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-border bg-card px-4 py-2.5 text-xs shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <span className="relative flex h-2 w-2 shrink-0">
            <span
              className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                statusTone === "success"
                  ? "bg-success"
                  : statusTone === "warning"
                    ? "bg-warning"
                    : "bg-destructive"
              }`}
            />
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${
                statusTone === "success"
                  ? "bg-success"
                  : statusTone === "warning"
                    ? "bg-warning"
                    : "bg-destructive"
              }`}
            />
          </span>
          <span className="font-semibold text-foreground">EHR Backend Health</span>
          <span className="font-mono text-2xs text-muted-foreground">
            {system ? "/api/admin/system" : "/api/health"}
          </span>
          {system?.finalizedBlock && (
            <span className="font-mono text-2xs text-muted-foreground">
              · Finalized #{Number(system.finalizedBlock).toLocaleString()}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-2xs text-muted-foreground">
          {statusLabel && <Badge variant={statusTone}>{statusLabel}</Badge>}
          {latencyMs !== null && <span>{latencyMs} ms</span>}
          {system?.probes.databaseMs !== null && system?.probes.databaseMs !== undefined && (
            <span>DB {system.probes.databaseMs} ms</span>
          )}
          {system?.probes.rpcMs !== null && system?.probes.rpcMs !== undefined && (
            <span>RPC {system.probes.rpcMs} ms</span>
          )}
          {checkedAt && <span>Checked {checkedAt}</span>}
        </div>
      </div>

      {unavailable && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive"
        >
          <XCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Status unavailable</p>
            <p className="mt-0.5 text-xs">
              Could not reach the API health endpoint.
              {checkedAt ? ` Showing last successful check from ${checkedAt}.` : ""}
            </p>
          </div>
        </div>
      )}

      {indexerOnlyDegraded && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div>
            <p className="font-semibold text-foreground">Syncing behind chain finality</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Sign-in still works, but recent records, doctor approvals, slots, and appointments may
              take longer to appear until the indexer catches up.
            </p>
          </div>
        </div>
      )}

      {/* Service dependency cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {busy && !health ? (
          Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)
        ) : (
          SERVICE_META.map(({ key, label, icon: Icon, detail }) => {
            const state = health?.services[key];
            const isUp = state === "up";
            return (
              <Card key={key}>
                <CardContent className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 text-primary" />
                      <h2 className="text-sm font-semibold">{label}</h2>
                    </div>
                    {state ? (
                      <Badge variant={isUp ? "success" : "destructive"}>
                        {isUp ? "Up" : "Down"}
                      </Badge>
                    ) : (
                      <Badge variant="secondary">Unknown</Badge>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">{detail}</p>
                </CardContent>
              </Card>
            );
          })
        )}

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold">Finality Lag</h2>
              </div>
              {checkedAt && (
                <span className="text-2xs text-muted-foreground">Checked {checkedAt}</span>
              )}
            </div>
            <p className="mt-2 font-mono text-lg font-semibold">
              {health?.lagBlocks !== null && health?.lagBlocks !== undefined
                ? `${health.lagBlocks} blocks`
                : "—"}
            </p>
            <p className="mt-1 text-2xs text-muted-foreground">
              Blocks behind Base Sepolia finalized head.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Base Sepolia contracts */}
      <Card>
        <CardHeader>
          <CardTitle>Base Sepolia Contracts (Chain ID {BASE_SEPOLIA_CHAIN_ID})</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="data-table w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="px-3 py-2">Contract</th>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Deployment Block</th>
                  {system && <th className="px-3 py-2">Indexed Block / Lag</th>}
                  <th className="px-3 py-2 text-right">Address</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-border">
                  <td className="px-3 py-2.5 font-medium">EHRRegistry</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="success">Active</Badge>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                    {contractDeployments.deploymentBlocks.EHRRegistry.toLocaleString()}
                  </td>
                  {system && (
                    <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                      {(() => {
                        const row = system.contracts.find(
                          (c) => c.address.toLowerCase() === contractDeployments.EHRRegistry.toLowerCase(),
                        );
                        return row?.lastProcessedBlock
                          ? `#${Number(row.lastProcessedBlock).toLocaleString()} (${row.lagBlocks ?? "—"} lag)`
                          : "Not indexed";
                      })()}
                    </td>
                  )}
                  <td className="px-3 py-2.5 text-right">
                    <AddressChip address={contractDeployments.EHRRegistry} explorer />
                  </td>
                </tr>
                <tr className="border-b border-border">
                  <td className="px-3 py-2.5 font-medium">ConsultationEscrow</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="success">Active Escrow</Badge>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                    {contractDeployments.deploymentBlocks.ConsultationEscrow.toLocaleString()}
                  </td>
                  {system && (
                    <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                      {(() => {
                        const row = system.contracts.find(
                          (c) => c.address.toLowerCase() === contractDeployments.ConsultationEscrow.toLowerCase(),
                        );
                        return row?.lastProcessedBlock
                          ? `#${Number(row.lastProcessedBlock).toLocaleString()} (${row.lagBlocks ?? "—"} lag)`
                          : "Not indexed";
                      })()}
                    </td>
                  )}
                  <td className="px-3 py-2.5 text-right">
                    <AddressChip address={contractDeployments.ConsultationEscrow} explorer />
                  </td>
                </tr>
                {contractDeployments.legacyEscrows.map((legacy) => (
                  <tr key={legacy.address} className="border-b border-border">
                    <td className="px-3 py-2.5 font-medium">ConsultationEscrow (Legacy)</td>
                    <td className="px-3 py-2.5">
                      <Badge variant="outline">Historical Settlement Only</Badge>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                      {legacy.startBlock.toLocaleString()}
                    </td>
                    {system && (
                      <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground">
                        {(() => {
                          const row = system.contracts.find(
                            (c) => c.address.toLowerCase() === legacy.address.toLowerCase(),
                          );
                          return row?.lastProcessedBlock
                            ? `#${Number(row.lastProcessedBlock).toLocaleString()} (${row.lagBlocks ?? "—"} lag)`
                            : "Not indexed";
                        })()}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-right">
                      <AddressChip address={legacy.address} explorer />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      </SessionGate>
    </div>
  );
}
