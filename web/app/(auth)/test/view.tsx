"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, HeartPulse, ShieldCheck, Stethoscope } from "lucide-react";
import {
  AuthTransitionOverlay,
  type AuthTransitionState,
} from "@/components/ehr/auth-transition";
import { AuthBrand } from "@/components/layout/auth-brand";
import { useEhr } from "@/components/providers/ehr-provider";
import { Badge, Button, Input, MotionFade } from "@/components/ui";
import { DEMO_CREDENTIALS } from "@/lib/ehr/demo-store";
import type { DemoCredential } from "@/lib/ehr/demo-store";
import { homeFor } from "@/lib/ehr/route-access";
import { shortAddress } from "@/lib/ehr/wallet-encryption";

const ROLE_DETAILS: Record<
  DemoCredential["role"],
  {
    icon: typeof HeartPulse;
    tag: string;
  }
> = {
  PATIENT: {
    icon: HeartPulse,
    tag: "MRN-40219 · 34y Male · Blood O+",
  },
  DOCTOR: {
    icon: Stethoscope,
    tag: "MED-2026-00412 · Internal Medicine",
  },
  ADMIN: {
    icon: ShieldCheck,
    tag: "Registry Governance · Live /health",
  },
};

export function DemoSignInView() {
  const router = useRouter();
  const { signInDemo } = useEhr();
  const [email, setEmail] = useState("patient@demo.ehr");
  const [password, setPassword] = useState("patient123");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transition, setTransition] = useState<AuthTransitionState | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, []);

  function launch(role: "PATIENT" | "DOCTOR" | "ADMIN", userName?: string) {
    const destinationLabel =
      role === "ADMIN"
        ? "Opening Admin Dashboard"
        : role === "DOCTOR"
          ? "Opening Doctor Workstation"
          : "Opening Patient Portal";
    const target = homeFor(role);
    router.prefetch(target);
    setTransition({
      active: true,
      stage: "authenticating",
      userName,
      destinationLabel,
    });
    const t1 = window.setTimeout(() => {
      setTransition((prev) => (prev ? { ...prev, stage: "ready" } : prev));
    }, 480);
    const t2 = window.setTimeout(() => {
      router.replace(target);
    }, 1260);
    timersRef.current.push(t1, t2);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (transition?.active) return;
    setError(null);
    try {
      const match = DEMO_CREDENTIALS.find(
        (c) => c.email.toLowerCase() === email.trim().toLowerCase(),
      );
      const role = signInDemo(email, password);
      launch(role, match?.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid credentials");
    }
  }

  function handleSelectAccount(cred: DemoCredential) {
    setEmail(cred.email);
    setPassword(cred.password);
    setError(null);
  }

  function handleQuickOpen(cred: DemoCredential) {
    if (transition?.active) return;
    setEmail(cred.email);
    setPassword(cred.password);
    setError(null);
    const role = signInDemo(cred.email, cred.password);
    launch(role, cred.name);
  }

  return (
    <>
      <AuthTransitionOverlay state={transition} />
      <MotionFade className="grid w-full max-w-4xl overflow-hidden rounded-lg border border-border bg-card shadow-modal lg:grid-cols-12">
      {/* Left 7 cols: Compact Clean Test Account Roster */}
      <div className="clinical-banner relative flex flex-col justify-between overflow-hidden p-7 text-white lg:col-span-7 lg:p-8">
        <div className="clinical-grid-pattern pointer-events-none absolute inset-0 opacity-20" />

        <div className="relative z-10">
          <span className="inline-flex rounded bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold">
            Offline Clinic Sandbox
          </span>
          <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-white">
            Test Accounts
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-white/85">
            Sign in with any role below to test isolated Patient, Doctor, and Admin workflows.
          </p>
        </div>

        <div className="relative z-10 mt-6 space-y-2.5">
          {DEMO_CREDENTIALS.map((cred) => {
            const detail = ROLE_DETAILS[cred.role];
            const Icon = detail.icon;
            const selected = email.toLowerCase() === cred.email.toLowerCase();
            return (
              <div
                key={cred.role}
                onClick={() => handleSelectAccount(cred)}
                className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-[6px] border p-3.5 text-xs backdrop-blur-xs transition-all ${
                  selected
                    ? "border-white/50 bg-white/15"
                    : "border-white/20 bg-white/10 hover:bg-white/15"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-white">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-[13px] font-bold text-white">{cred.name}</p>
                      <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                        {cred.role}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-white/80">{detail.tag}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-white/95">
                      {cred.email} / {cred.password} · {shortAddress(cred.wallet, 4)}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  className="h-7 shrink-0 bg-white px-2.5 text-[11px] text-[#2E37A4] hover:bg-white/90"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleQuickOpen(cred);
                  }}
                >
                  Sign In
                  <ArrowRight className="h-3 w-3" />
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right 5 cols: Credential Sign-In Form */}
      <div className="flex items-center justify-center p-7 lg:col-span-5 lg:p-8">
        <div className="w-full max-w-sm space-y-5">
          <AuthBrand />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-foreground">Sandbox Sign In</h1>
              <Badge variant="default">Test Mode</Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Click a test account on the left to fill, or sign in directly.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-[5px] border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Test Email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              label="Password"
              type={showPassword ? "text" : "password"}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              }
            />
            <Button type="submit" size="lg" className="w-full">
              Sign In
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <p className="text-xs text-muted-foreground">
            Have a Base Sepolia wallet?{" "}
            <Link href="/login" className="font-semibold text-primary hover:underline">
              Wallet Sign In
            </Link>
          </p>
        </div>
      </div>
    </MotionFade>
    </>
  );
}
