"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { CheckCircle2, KeyRound, LogOut, Save } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { SessionGate } from "@/components/ehr/session-gate";
import { AddressChip } from "@/components/ehr/tx-badge";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  MotionFade,
  useSuccessFeedback,
} from "@/components/ui";
import { jsonRequest } from "@/lib/ehr/api-url";
import { readEncryptionKey } from "@/lib/ehr/wallet-encryption";

export function ProfileView() {
  const { sessionWallet, sessionVersion } = useEhr();
  return (
    <div className="space-y-6">
      <PageHeader title="Profile" />
      <SessionGate>
        <ProfileWorkspace key={`${sessionWallet ?? "guest"}-${sessionVersion}`} />
      </SessionGate>
    </div>
  );
}

function ProfileWorkspace() {
  const {
    isDemo,
    profile,
    sessionWallet,
    provider,
    ownerClient,
    isBaseSepolia,
    canWriteChain,
    requestJson,
    refreshSession,
    signOut,
    handleApiError,
  } = useEhr();
  const { celebrate } = useSuccessFeedback();

  const [name, setName] = useState(profile?.name ?? "");
  const [publishedKey, setPublishedKey] = useState<string | null | undefined>(
    isDemo ? "0x9f2a8b1c4d7e6f0a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef01" : undefined,
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo || !provider || !sessionWallet || !canWriteChain) return;
    let cancelled = false;
    readEncryptionKey(provider, sessionWallet)
      .then((key) => {
        if (!cancelled) setPublishedKey(key);
      })
      .catch(() => {
        if (!cancelled) setPublishedKey(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo, provider, sessionWallet, canWriteChain]);

  async function handleSaveName(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 120) {
      toast.error("Name must be 1 to 120 characters.");
      return;
    }
    setBusyAction("saveName");
    try {
      await requestJson("/me", jsonRequest("PATCH", { name: trimmed }));
      await refreshSession();
      celebrate({
        title: "Profile Saved",
        subtitle: `Display name updated to ${trimmed}.`,
        confetti: false,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePublishKey() {
    if (!ownerClient) return;
    setBusyAction("publishKey");
    try {
      const pub = await ownerClient.publishKey();
      setPublishedKey(pub);
      if (!isDemo && pub) {
        await requestJson("/me", jsonRequest("PATCH", { publicKey: pub })).catch(() => undefined);
      }
      celebrate({
        title: "Encryption Key Verified",
        badge: "X25519 On-Chain",
        subtitle: "Your public encryption key is active on Base Sepolia EHRRegistry.",
        confetti: true,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <MotionFade className="grid gap-6 lg:grid-cols-3">
      {/* Left profile summary card */}
      <Card className="lg:col-span-1">
        <CardContent className="flex flex-col items-center p-6 text-center">
          <Avatar name={profile?.name ?? "User"} size="xl" />
          <h2 className="mt-4 text-lg font-semibold">{profile?.name}</h2>
          <div className="mt-1.5 flex items-center gap-1.5">
            <Badge variant="default">{profile?.role}</Badge>
            <Badge variant={profile?.status === "ACTIVE" ? "success" : "warning"}>
              {profile?.status}
            </Badge>
          </div>

          {sessionWallet && (
            <div className="mt-4 w-full rounded-lg border border-border bg-muted/40 p-3 text-left">
              <p className="text-xs text-muted-foreground">Wallet</p>
              <div className="mt-1">
                <AddressChip address={sessionWallet} explorer />
              </div>
              <p className="mt-2 text-2xs text-muted-foreground">
                Network: {isBaseSepolia ? "Base Sepolia" : "Wrong network"}
              </p>
            </div>
          )}

          {profile?.registrationNumber && (
            <div className="mt-3 w-full rounded-lg border border-border bg-muted/40 p-3 text-left">
              <p className="text-xs text-muted-foreground">Registration number</p>
              <p className="mt-1 font-mono text-xs">{profile.registrationNumber}</p>
            </div>
          )}

          <Button
            variant="outline"
            className="mt-5 w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={async () => {
              const wasDemo = isDemo;
              await signOut();
              window.location.assign(wasDemo ? "/test" : "/login");
            }}
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </CardContent>
      </Card>

      {/* Right edit & encryption identity cards */}
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile Details</CardTitle>
            <CardDescription>
              Role and registration number cannot be changed after registration.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveName} className="space-y-4">
              <Input
                label="Display name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                required
                disabled={busyAction !== null}
                hint="1 to 120 characters."
              />
              <Button type="submit" isLoading={busyAction === "saveName"}>
                <Save className="h-4 w-4" />
                Save changes
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-primary" />
                <CardTitle>Encryption Key</CardTitle>
              </div>
              {publishedKey ? (
                <Badge variant="success">Published</Badge>
              ) : publishedKey === null ? (
                <Badge variant="warning">Not published</Badge>
              ) : (
                <Badge variant="secondary">Checking</Badge>
              )}
            </div>
            <CardDescription>
              Patients and doctors use your public key to share encrypted records with you.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {publishedKey && (
              <div className="rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-xs text-muted-foreground">Public key</p>
                <p className="mt-1 break-all font-mono text-xs text-foreground">{publishedKey}</p>
              </div>
            )}
            <Button
              disabled={!canWriteChain || busyAction !== null}
              isLoading={busyAction === "publishKey"}
              onClick={() => void handlePublishKey()}
            >
              <CheckCircle2 className="h-4 w-4" />
              {publishedKey ? "Verify Key" : "Publish Key"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </MotionFade>
  );
}
