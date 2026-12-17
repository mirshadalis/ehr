"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  HardDrive,
  Link2,
  Moon,
  Server,
  Sun,
  XCircle,
} from "lucide-react";
import { useEhr } from "@/components/providers/ehr-provider";
import { AddressChip } from "@/components/ehr/tx-badge";
import { LogoMark } from "@/components/ui/logo";
import { SmoothScrollProvider } from "@/components/ui/interactive";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  RefreshButton,
  Skeleton,
  Tooltip,
} from "@/components/ui";
import { siteConfig } from "@/config/site";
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
  return (
    <SmoothScrollProvider>
      <StatusContent />
    </SmoothScrollProvider>
  );
}

function StatusContent() {
  const { resolvedTheme, setTheme } = useTheme();
  const { authenticated, profile, isDemo, isActiveAdmin } = useEhr();
  const useAdminSystem = !isDemo && isActiveAdmin;
  const portalHref = profile?.role === "ADMIN" ? "/admin" : "/dashboard";

  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [system, setSystem] = useState<AdminSystemPayload | null>(null);
  const [httpStatus, setHttpStatus] = useState<number | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(true);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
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
          setUnavailable(true);
        }
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [useAdminSystem],
  );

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
      ? "All Systems Operational"
      : indexerOnlyDegraded
        ? "Indexer Syncing"
        : health
          ? "Degraded"
          : httpStatus === 200
            ? "All Systems Operational"
            : null;

  return (
    <div className="clinical-hero-bg flex min-h-screen flex-col">
      {/* Public Top Bar */}
      <header className="sticky top-0 z-30 border-b border-border/80 bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex h-[60px] max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" aria-label="EHR home" className="transition-opacity hover:opacity-85">
              <LogoMark />
            </Link>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <span className="text-xs font-semibold tracking-wide text-muted-foreground">
              System Status
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Tooltip
              content={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              side="bottom"
            >
              <button
                type="button"
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-card transition-colors hover:border-primary/35 hover:bg-muted hover:text-primary"
                aria-label="Toggle theme"
              >
                <Sun className="hidden h-4 w-4 dark:block" />
                <Moon className="h-4 w-4 dark:hidden" />
              </button>
            </Tooltip>

            {authenticated ? (
              <Link href={portalHref}>
                <Button size="sm" variant="outline" className="h-8 text-xs">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Portal
                </Button>
              </Link>
            ) : (
              <>
                <Link
                  href="/test"
                  className="hidden rounded-[5px] border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-card transition-colors hover:border-primary/35 hover:bg-muted sm:inline-block"
                >
                  Offline Demo
                </Link>
                <Link href="/login">
                  <Button size="sm" className="h-8 text-xs">
                    Sign In
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-8 sm:px-6 lg:py-10">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Service Status
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Real-time infrastructure health across the EHR API, Neon PostgreSQL, Base Sepolia RPC,
              Pinata IPFS, and finality indexer.
            </p>
          </div>
          <RefreshButton
            loading={busy}
            label="Refresh"
            loadingLabel="Checking…"
            onRefresh={() => refresh()}
          />
        </div>

        {/* Backend Health Summary */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-border bg-card px-4 py-3 text-xs shadow-card">
          <div className="flex flex-wrap items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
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
                className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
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
                Sign-in and core API routes are up, while newly submitted on-chain records,
                approvals, and bookings wait for the finality indexer to catch up.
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
                  ? `${Number(health.lagBlocks).toLocaleString()} blocks`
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
                            (c) =>
                              c.address.toLowerCase() ===
                              contractDeployments.EHRRegistry.toLowerCase(),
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
                            (c) =>
                              c.address.toLowerCase() ===
                              contractDeployments.ConsultationEscrow.toLowerCase(),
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
      </main>

      <footer className="border-t border-border bg-card py-4">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 text-center text-xs text-muted-foreground sm:px-6">
          <span>&copy; 2026 {siteConfig.name}</span>
          <span aria-hidden="true">·</span>
          <span>
            Designed &amp; developed by{" "}
            <a
              href={siteConfig.author.url}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
            >
              {siteConfig.author.name}
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
