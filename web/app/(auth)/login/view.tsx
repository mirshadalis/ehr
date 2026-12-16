"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, RefreshCw, Wallet } from "lucide-react";
import {
  AuthTransitionOverlay,
  type AuthTransitionState,
} from "@/components/ehr/auth-transition";
import { AuthBrand } from "@/components/layout/auth-brand";
import { useEhr } from "@/components/providers/ehr-provider";
import { Button, MotionFade } from "@/components/ui";

export function LoginView() {
  const router = useRouter();
  const {
    authenticated,
    needsProfile,
    profile,
    walletAvailable,
    isBaseSepolia,
    connectedWallet,
    authStep,
    error,
    busy,
    connectAndSignIn,
    switchToBaseSepolia,
  } = useEhr();
  const [transition, setTransition] = useState<AuthTransitionState | null>(null);

  useEffect(() => {
    if (!authenticated) return;
    const target = needsProfile
      ? "/register"
      : profile?.role === "ADMIN"
        ? "/admin"
        : "/dashboard";
    const destinationLabel = needsProfile
      ? "Opening Account Setup"
      : profile?.role === "ADMIN"
        ? "Opening Admin Dashboard"
        : profile?.role === "DOCTOR"
          ? "Opening Doctor Workstation"
          : "Opening Patient Portal";
    router.prefetch(target);
    const t0 = window.setTimeout(() => {
      setTransition({
        active: true,
        stage: "ready",
        userName: profile?.name,
        destinationLabel,
      });
    }, 0);
    const t1 = window.setTimeout(() => {
      router.replace(target);
    }, 820);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
    };
  }, [authenticated, needsProfile, profile, router]);

  return (
    <>
      <AuthTransitionOverlay state={transition} />
      <MotionFade className="grid w-full max-w-4xl overflow-hidden rounded-lg border border-border bg-card shadow-modal lg:grid-cols-2">
      <div className="clinical-banner relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:flex">
        <div className="clinical-grid-pattern pointer-events-none absolute inset-0 opacity-20" />
        <div className="relative z-10">
          <span className="inline-flex rounded bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold">
            Base Sepolia · Chain 84532
          </span>
          <h2 className="mt-3 text-3xl font-bold leading-tight tracking-tight text-white">
            Welcome Back to EHR
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-white/85">
            Sign in with your Base Sepolia wallet to access encrypted medical records, doctor
            charting, patient analytics, and escrow consultations.
          </p>
        </div>

        <div className="relative z-10 space-y-2 border-t border-white/15 pt-4 font-mono text-[11px] text-white/80">
          <div className="flex justify-between">
            <span>Encryption</span>
            <span className="font-semibold text-white">AES-256-GCM · X25519</span>
          </div>
          <div className="flex justify-between">
            <span>Network</span>
            <span className="font-semibold text-white">Base Sepolia (84532)</span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center p-8 lg:p-10">
        <div className="w-full max-w-sm space-y-6">
          <AuthBrand />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Sign In</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Connect your browser wallet to continue
            </p>
          </div>

          {!walletAvailable && (
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 text-warning" />
                No wallet detected
              </div>
              <p className="mt-1 text-muted-foreground">
                Install MetaMask or another browser wallet, or use a demo account below.
              </p>
            </div>
          )}

          {connectedWallet && !isBaseSepolia && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
              <span>Switch network to Base Sepolia.</span>
              <Button size="sm" variant="outline" onClick={() => void switchToBaseSepolia()}>
                Switch
              </Button>
            </div>
          )}

          {authStep && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-lg border border-primary/30 bg-primary/5 p-3 text-xs text-foreground"
            >
              <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-primary" />
              <span>{authStep}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <div className="space-y-3">
            <Button
              size="lg"
              className="w-full"
              disabled={!walletAvailable || busy}
              isLoading={busy}
              onClick={() => void connectAndSignIn()}
            >
              <Wallet className="h-4 w-4" />
              Connect Wallet
            </Button>

            <Link href="/test" className="block">
              <Button variant="outline" size="lg" className="w-full">
                Sign In with Demo Account
              </Button>
            </Link>
          </div>

          <p className="text-sm text-muted-foreground">
            Don&apos;t have a profile yet?{" "}
            <Link href="/register" className="font-medium text-primary hover:underline">
              Create account
            </Link>
          </p>
        </div>
      </div>
    </MotionFade>
    </>
  );
}
