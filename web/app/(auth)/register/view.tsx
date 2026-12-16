"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Wallet } from "lucide-react";
import { AuthBrand } from "@/components/layout/auth-brand";
import { useEhr } from "@/components/providers/ehr-provider";
import { TxLink } from "@/components/ehr/tx-badge";
import { Button, EntitySelect, Input, MotionFade, useSuccessFeedback } from "@/components/ui";
import type { EntityOption } from "@/components/ui";

const ROLE_OPTIONS: EntityOption[] = [
  {
    value: "PATIENT",
    label: "Patient",
    subtitle: "Store encrypted records, share keys & book visits",
    badge: "Personal",
    badgeVariant: "info",
  },
  {
    value: "DOCTOR",
    label: "Doctor / Clinician",
    subtitle: "Chart encounters, patient analytics & escrow slots",
    badge: "Requires Admin Verify",
    badgeVariant: "warning",
  },
];

export function RegisterView() {
  const router = useRouter();
  const {
    authenticated,
    needsProfile,
    profile,
    canWriteChain,
    busy,
    error,
    connectAndSignIn,
    switchToBaseSepolia,
    registerProfile,
    retryDoctorOnChain,
  } = useEhr();
  const { celebrate } = useSuccessFeedback();

  const [role, setRole] = useState<"PATIENT" | "DOCTOR">("PATIENT");
  const [name, setName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [txHash, setTxHash] = useState<string | null>(null);
  const [chainError, setChainError] = useState<string | null>(null);

  useEffect(() => {
    if (authenticated && !needsProfile && profile) {
      router.replace(profile.role === "ADMIN" ? "/admin" : "/dashboard");
    }
  }, [authenticated, needsProfile, profile, router]);

  async function handleSubmit(e: FormEvent) {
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
      if (result.chainError) {
        setChainError(result.chainError);
      } else {
        celebrate({
          title: role === "DOCTOR" ? "Doctor Application Submitted" : "Account Created",
          badge: role,
          subtitle:
            role === "DOCTOR"
              ? "Your clinician profile and on-chain application are recorded."
              : "Welcome to EHR. Your encrypted workspace is ready.",
          confetti: true,
        });
        router.replace("/dashboard");
      }
    } catch {
      // Handled in provider
    }
  }

  return (
    <MotionFade className="grid w-full max-w-4xl overflow-hidden rounded-lg border border-border bg-card shadow-modal lg:grid-cols-2">
      <div className="clinical-banner relative hidden flex-col justify-between overflow-hidden p-10 text-white lg:flex">
        <div className="clinical-grid-pattern pointer-events-none absolute inset-0 opacity-20" />
        <div className="relative z-10">
          <span className="inline-flex rounded bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold">
            Profile Registration
          </span>
          <h2 className="mt-3 text-3xl font-bold leading-tight tracking-tight text-white">
            Create Your Clinic Account
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-white/85">
            Register as a patient to manage encrypted health records, or apply as a verified
            clinician to chart encounters and publish escrow slots.
          </p>
        </div>
        <div className="relative z-10 border-t border-white/15 pt-4 font-mono text-[11px] text-white/80">
          EHRRegistry · Base Sepolia (84532)
        </div>
      </div>

      <div className="flex items-center justify-center p-8 lg:p-10">
        <div className="w-full max-w-sm space-y-6">
          <AuthBrand />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Create Account</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {authenticated
                ? "Enter your details below"
                : "Connect your wallet first to set up your profile"}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          {!authenticated ? (
            <Button
              size="lg"
              className="w-full"
              isLoading={busy}
              onClick={() => void connectAndSignIn()}
            >
              <Wallet className="h-4 w-4" />
              Connect Wallet
            </Button>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <EntitySelect
                label="Account Role"
                placeholder="Choose role…"
                searchPlaceholder="Filter roles…"
                options={ROLE_OPTIONS}
                value={role}
                onChange={(val) => setRole((val as "PATIENT" | "DOCTOR") || "PATIENT")}
                disabled={busy}
              />

              <Input
                label="Full Name"
                placeholder={role === "DOCTOR" ? "Dr. Elena Vasquez" : "Alex Rivera"}
                maxLength={120}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
              />

              {role === "DOCTOR" && (
                <Input
                  label="Medical Registration Number"
                  placeholder="MED-2026-00412"
                  maxLength={80}
                  required
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                  disabled={busy}
                />
              )}

              {role === "DOCTOR" && !canWriteChain && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs">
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

              <Button type="submit" size="lg" className="w-full" isLoading={busy}>
                {role === "DOCTOR" ? "Submit Application" : "Create Account"}
              </Button>

              {chainError && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  isLoading={busy}
                  onClick={() => void retryDoctorOnChain()}
                >
                  Retry Application Transaction
                </Button>
              )}

              {txHash && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Transaction:</span>
                  <TxLink hash={txHash} />
                </div>
              )}
            </form>
          )}

          <p className="text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Sign In
            </Link>
          </p>
        </div>
      </div>
    </MotionFade>
  );
}
