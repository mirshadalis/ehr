"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEhr } from "@/components/providers/ehr-provider";
import type { UserRole } from "@/components/providers/ehr-provider";
import { readDoctorStatus } from "@/lib/ehr/wallet-encryption";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  Skeleton,
} from "@/components/ui";
import { AddressChip, TxLink } from "./tx-badge";

export function WalletStatusBanners() {
  const {
    isDemo,
    authenticated,
    walletMismatch,
    connectedWallet,
    sessionWallet,
    isBaseSepolia,
    authStep,
    error,
    busy,
    connectAndSignIn,
    switchToBaseSepolia,
    clearError,
  } = useEhr();

  if (isDemo && !error) return null;

  return (
    <div className="space-y-3">
      {authStep && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-foreground"
        >
          <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-primary" />
          <span>{authStep}</span>
        </div>
      )}

      {walletMismatch && connectedWallet && sessionWallet && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-foreground">Different wallet selected</p>
              <p className="text-muted-foreground">
                Signed in as <AddressChip address={sessionWallet} />, but your browser wallet is on{" "}
                <AddressChip address={connectedWallet} />.
              </p>
            </div>
          </div>
          <Button size="sm" onClick={() => void connectAndSignIn()} isLoading={busy}>
            Sign in with active wallet
          </Button>
        </div>
      )}

      {authenticated && !isBaseSepolia && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-foreground">Switch to Base Sepolia</p>
              <p className="text-muted-foreground">
                On-chain actions are paused until your wallet is on Base Sepolia.
              </p>
            </div>
          </div>
          <Button size="sm" onClick={() => void switchToBaseSepolia()} isLoading={busy}>
            Switch network
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            className="text-xs font-medium underline hover:opacity-80"
          >
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

export function ProfileOnboardingCard() {
  const { registerProfile, retryDoctorOnChain, busy, canWriteChain, switchToBaseSepolia } = useEhr();
  const [role, setRole] = useState<"PATIENT" | "DOCTOR">("PATIENT");
  const [name, setName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setChainError(null);
    setTxHash(null);
    try {
      const result = await registerProfile({
        role,
        name,
        registrationNumber: role === "DOCTOR" ? registrationNumber : undefined,
      });
      if (result.txHash) setTxHash(result.txHash);
      if (result.chainError) setChainError(result.chainError);
    } catch {
      // Handled in provider
    }
  }

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Set up your profile</CardTitle>
        <CardDescription>
          Choose your role to finish creating your account.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <Select
            label="Role"
            value={role}
            onChange={(e) => setRole(e.target.value as "PATIENT" | "DOCTOR")}
            disabled={busy}
          >
            <option value="PATIENT">Patient</option>
            <option value="DOCTOR">Doctor</option>
          </Select>

          <Input
            label="Full name"
            placeholder={role === "DOCTOR" ? "Dr. Elena Vasquez" : "Alex Rivera"}
            maxLength={120}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={busy}
          />

          {role === "DOCTOR" && (
            <Input
              label="Registration number"
              placeholder="MED-2026-00412"
              maxLength={80}
              required
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              disabled={busy}
            />
          )}

          {role === "DOCTOR" && !canWriteChain && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
              <span>Switch to Base Sepolia to submit your application.</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void switchToBaseSepolia()}
              >
                Switch
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button type="submit" isLoading={busy}>
              {role === "DOCTOR" ? "Submit application" : "Continue"}
            </Button>
            {chainError && (
              <Button
                type="button"
                variant="outline"
                isLoading={busy}
                onClick={() => void retryDoctorOnChain()}
              >
                Retry transaction
              </Button>
            )}
          </div>

          {txHash && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Transaction:</span>
              <TxLink hash={txHash} />
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

export function DoctorStatusCard() {
  const {
    profile,
    provider,
    sessionWallet,
    isDemo,
    retryDoctorOnChain,
    refreshSession,
    trackTx,
    busy,
    canWriteChain,
  } = useEhr();
  const [txHash, setTxHash] = useState<string | null>(null);
  const [chainStatus, setChainStatus] = useState<0 | 1 | 2 | 3 | null>(null);

  useEffect(() => {
    if (isDemo || !provider || !sessionWallet || !canWriteChain) return;
    let cancelled = false;
    readDoctorStatus(provider, sessionWallet)
      .then((s) => {
        if (!cancelled) setChainStatus(s);
      })
      .catch(() => {
        if (!cancelled) setChainStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, provider, sessionWallet, canWriteChain, txHash]);

  if (!profile || profile.role !== "DOCTOR" || profile.status === "ACTIVE") return null;

  const isSuspended = profile.status === "SUSPENDED" || chainStatus === 3;
  const approvedSyncing = chainStatus === 2 && profile.status === "PENDING";
  const needsChainSubmit = !isSuspended && (chainStatus === 0 || chainStatus === null);

  const steps = [
    { label: "Profile saved", done: true },
    { label: "Application submitted", done: chainStatus !== null && chainStatus >= 1 },
    { label: "Awaiting review", done: chainStatus === 2 },
    { label: approvedSyncing ? "Approved, syncing" : "Active", done: false },
  ];

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {isSuspended ? (
              <ShieldAlert className="h-5 w-5 text-destructive" />
            ) : (
              <Clock className="h-5 w-5 text-warning" />
            )}
            <CardTitle>
              {isSuspended
                ? "Account suspended"
                : approvedSyncing
                  ? "Approved, syncing"
                  : "Application pending"}
            </CardTitle>
          </div>
          <Badge variant={isSuspended ? "destructive" : approvedSyncing ? "info" : "warning"}>
            {approvedSyncing ? "SYNCING" : profile.status}
          </Badge>
        </div>
        <CardDescription>
          {isSuspended
            ? "Doctor access is currently suspended."
            : approvedSyncing
              ? "Your account is verified on Base Sepolia. Refresh in a moment once the indexer catches up."
              : chainStatus === 1
                ? "Your on-chain application is submitted and awaiting administrator review."
                : "Your profile is saved. Submit your application on Base Sepolia so an administrator can verify it."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!isSuspended && (
          <div className="flex flex-wrap gap-2">
            {steps.map((s) => (
              <span
                key={s.label}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                  s.done ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"
                }`}
              >
                {s.done ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                {s.label}
              </span>
            ))}
          </div>
        )}

        <div className="grid gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Name</p>
            <p className="font-medium">{profile.name}</p>
          </div>
          {profile.registrationNumber && (
            <div>
              <p className="text-xs text-muted-foreground">Registration number</p>
              <p className="font-mono text-xs">{profile.registrationNumber}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {needsChainSubmit && (
            <Button
              disabled={busy || !canWriteChain}
              isLoading={busy}
              onClick={async () => {
                try {
                  const hash = await retryDoctorOnChain();
                  if (hash) {
                    setTxHash(hash);
                    setChainStatus(1);
                    trackTx(hash, "Doctor application", "mined");
                  }
                } catch {
                  // Handled in provider
                }
              }}
            >
              Submit application
            </Button>
          )}
          <Button variant="outline" disabled={busy} onClick={() => void refreshSession()}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </Button>
        </div>

        {txHash && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Transaction:</span>
            <TxLink hash={txHash} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function SessionGate({
  allowedRoles,
  children,
}: {
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const {
    loading,
    authenticated,
    walletMismatch,
    needsProfile,
    profile,
    sessionVersion,
  } = useEhr();

  useEffect(() => {
    if (!loading && !authenticated && !walletMismatch) {
      router.replace("/login");
    } else if (!loading && authenticated && needsProfile) {
      router.replace("/register");
    }
  }, [loading, authenticated, walletMismatch, needsProfile, router]);

  if (loading || (!authenticated && !walletMismatch) || needsProfile) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  if (walletMismatch) {
    return <WalletStatusBanners />;
  }

  if (profile?.role === "DOCTOR" && profile.status !== "ACTIVE") {
    return (
      <div className="space-y-4">
        <WalletStatusBanners />
        <DoctorStatusCard />
      </div>
    );
  }

  if (allowedRoles && profile && !allowedRoles.includes(profile.role)) {
    return (
      <div className="space-y-4">
        <WalletStatusBanners />
        <Card className="max-w-xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-muted-foreground" />
              <CardTitle>Not available for your role</CardTitle>
            </div>
            <CardDescription>
              This page is only accessible to {allowedRoles.join(" or ").toLowerCase()} accounts.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div key={sessionVersion} className="space-y-6">
      <WalletStatusBanners />
      {children}
    </div>
  );
}
