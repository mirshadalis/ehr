"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatEther, getAddress, isAddress, parseEther } from "viem";
import type { Address, Hex } from "viem";
import {
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Coins,
  PlusCircle,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { SessionGate } from "@/components/ehr/session-gate";
import { AddressChip, TxLink } from "@/components/ehr/tx-badge";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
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
import {
  activeEscrowAddress,
  appointmentKey,
  isLegacyEscrow,
} from "@/lib/ehr/appointment-wallet";
import type { Appointment, Slot } from "@/lib/ehr/appointment-wallet";
import { findDoctorMeta } from "@/lib/ehr/clinical-types";
import { shortAddress } from "@/lib/ehr/wallet-encryption";

type DoctorEntry = { wallet: string; name: string };

const FEE_PRESETS = ["0", "0.005", "0.008", "0.01"];

function toDatetimeLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function next30MinBoundary(hoursAhead: number, fixedHour?: number): string {
  const now = new Date();
  if (fixedHour !== undefined) {
    const target = new Date(now.getTime() + hoursAhead * 3600 * 1000);
    target.setHours(fixedHour, 0, 0, 0);
    return toDatetimeLocal(target);
  }
  const ms = now.getTime() + hoursAhead * 3600 * 1000;
  const rounded = Math.ceil(ms / (30 * 60 * 1000)) * (30 * 60 * 1000);
  return toDatetimeLocal(new Date(rounded));
}

function statusBadgeVariant(
  status: string,
): "success" | "info" | "warning" | "destructive" | "secondary" {
  switch (status) {
    case "BOOKED":
      return "info";
    case "COMPLETED":
    case "CLAIMED":
      return "success";
    case "DISPUTED":
      return "destructive";
    case "CANCELLED":
      return "secondary";
    default:
      return "warning";
  }
}

export function AppointmentsView() {
  return (
    <div className="space-y-6">
      <PageHeader title="Appointments" />
      <SessionGate allowedRoles={["PATIENT", "DOCTOR"]}>
        <AppointmentsWorkspace />
      </SessionGate>
    </div>
  );
}

function AppointmentsWorkspace() {
  const {
    isDemo,
    appointmentWallet,
    requestJson,
    isActiveDoctor,
    sessionWallet,
    canWriteChain,
    sessionVersion,
    trackTx,
    handleApiError,
  } = useEhr();
  const confirm = useConfirm();
  const { celebrate } = useSuccessFeedback();

  const searchParams = useSearchParams();
  const queryDoctor = searchParams.get("doctor") ?? "";
  const [directory, setDirectory] = useState<DoctorEntry[]>([]);
  const [doctorInput, setDoctorInput] = useState(
    isActiveDoctor && sessionWallet ? sessionWallet : queryDoctor,
  );
  const [useCustomWallet, setUseCustomWallet] = useState(false);
  const [shownDoctor, setShownDoctor] = useState<Address | null>(null);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [bookings, setBookings] = useState<Appointment[] | null>(null);
  const [loadingBookings, setLoadingBookings] = useState(true);
  const [currentFee, setCurrentFee] = useState<{ amountWei: bigint; configured: boolean } | null>(
    null,
  );

  const [feeEth, setFeeEth] = useState("0.005");
  const [slotTime, setSlotTime] = useState(() => next30MinBoundary(24, 9));
  const [bookingHash, setBookingHash] = useState("");
  const [lastTxHash, setLastTxHash] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const timezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Local time",
    [],
  );

  useEffect(() => {
    const id = window.setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const doctorOptions = useMemo<EntityOption[]>(
    () =>
      directory.map((doc) => {
        const meta = isDemo ? findDoctorMeta(doc.wallet) : undefined;
        return {
          value: doc.wallet,
          label: doc.name,
          subtitle: meta
            ? `${meta.specialty} · ${meta.department}`
            : shortAddress(doc.wallet, 6),
          badge: meta ? meta.experience : "Verified",
          badgeVariant: "success",
          avatarName: doc.name,
          keywords: `${doc.name} ${doc.wallet} ${meta?.specialty ?? ""}`,
        };
      }),
    [directory, isDemo],
  );

  const selectedDoctorEntry = useMemo(
    () =>
      directory.find((d) => d.wallet.toLowerCase() === (shownDoctor ?? doctorInput).toLowerCase()) ??
      null,
    [directory, shownDoctor, doctorInput],
  );

  const formatSlotDate = useCallback(
    (seconds: string) => {
      const d = new Date(Number(seconds) * 1000);
      return `${d.toLocaleString()} (${timezone})`;
    },
    [timezone],
  );

  const loadBookings = useCallback(async () => {
    if (!appointmentWallet) return;
    setLoadingBookings(true);
    try {
      const [list, docs] = await Promise.all([
        appointmentWallet.appointments(),
        requestJson<DoctorEntry[]>("/doctors").catch(() => []),
      ]);
      setBookings(list);
      setDirectory(docs);
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setLoadingBookings(false);
    }
  }, [appointmentWallet, requestJson, handleApiError]);

  useEffect(() => {
    if (!appointmentWallet) return;
    let cancelled = false;
    Promise.all([
      appointmentWallet.appointments(),
      requestJson<DoctorEntry[]>("/doctors").catch(() => []),
    ])
      .then(([list, docs]) => {
        if (!cancelled) {
          setBookings(list);
          setDirectory(docs);
        }
      })
      .catch((err) => {
        if (!cancelled) toast.error(handleApiError(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingBookings(false);
      });
    if (isActiveDoctor && canWriteChain) {
      appointmentWallet
        .getFee()
        .then((res) => {
          if (!cancelled) setCurrentFee(res);
        })
        .catch(() => {
          if (!cancelled) setCurrentFee(null);
        });
    }
    const autoDoctor =
      isActiveDoctor && sessionWallet
        ? sessionWallet
        : !isActiveDoctor && queryDoctor && isAddress(queryDoctor)
          ? getAddress(queryDoctor)
          : null;
    if (autoDoctor) {
      appointmentWallet
        .slots(autoDoctor)
        .then((slotList) => {
          if (!cancelled) {
            setDoctorInput(autoDoctor);
            setSlots(slotList);
            setShownDoctor(autoDoctor);
          }
        })
        .catch(() => {
          // User can still load slots manually
        });
    }
    return () => {
      cancelled = true;
    };
  }, [
    appointmentWallet,
    requestJson,
    isActiveDoctor,
    sessionWallet,
    queryDoctor,
    canWriteChain,
    handleApiError,
    sessionVersion,
  ]);

  async function handleLoadSlots(target?: string) {
    if (!appointmentWallet) return;
    const raw = (target ?? doctorInput).trim();
    if (!isAddress(raw)) {
      toast.error("Select a doctor or enter a valid wallet address.");
      return;
    }
    const addr = getAddress(raw);
    setBusyAction("loadSlots");
    try {
      const list = await appointmentWallet.slots(addr);
      setSlots(list);
      setShownDoctor(addr);
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSetFee() {
    if (!appointmentWallet) return;
    if (!/^\d+(\.\d{1,18})?$/.test(feeEth.trim())) {
      toast.error("Enter a valid Base Sepolia test ETH amount (up to 18 decimals).");
      return;
    }
    setBusyAction("setFee");
    setLastTxHash(null);
    try {
      const wei = parseEther(feeEth.trim());
      const hash = await appointmentWallet.setFee(wei);
      setLastTxHash(hash);
      setCurrentFee({ amountWei: wei, configured: true });
      trackTx(hash, `Set fee (${feeEth.trim()} ETH)`, "mined");
      celebrate({
        title: "Consultation Fee Updated",
        badge: `${feeEth.trim()} ETH`,
        subtitle: "Your new consultation fee is live on the active escrow contract.",
        confetti: false,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePublishSlot() {
    if (!appointmentWallet) return;
    const startSec = Math.floor(new Date(slotTime).getTime() / 1000);
    if (!Number.isFinite(startSec) || startSec <= Date.now() / 1000 || startSec % 1800 !== 0) {
      toast.error(
        "Choose a future 30-minute boundary (e.g. :00 or :30). The escrow contract enforces 30-minute non-overlapping slots.",
      );
      return;
    }
    setBusyAction("publishSlot");
    setLastTxHash(null);
    try {
      const hash = await appointmentWallet.publish(BigInt(startSec));
      setLastTxHash(hash);
      trackTx(hash, "Publish 30-min slot", "mined");
      celebrate({
        title: "Availability Slot Published",
        badge: "30-Min Escrow Slot",
        subtitle: `Slot opens on ${new Date(startSec * 1000).toLocaleString()}.`,
        confetti: true,
      });
      if (sessionWallet) {
        const refreshed = await appointmentWallet.slots(sessionWallet);
        setSlots(refreshed);
        setShownDoctor(sessionWallet);
      }
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleWithdrawSlot(slot: Slot) {
    if (!appointmentWallet) return;
    setBusyAction(`withdraw:${slot.slotId}`);
    setLastTxHash(null);
    try {
      const hash = await appointmentWallet.withdraw(slot.slotId);
      setLastTxHash(hash);
      trackTx(hash, "Withdraw slot", "mined");
      setSlots((prev) => prev?.filter((s) => s.slotId !== slot.slotId) ?? null);
      celebrate({
        title: "Slot Withdrawn",
        subtitle: "The 30-minute slot has been removed from booking availability.",
        confetti: false,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleBookSlot(slot: Slot) {
    if (!appointmentWallet || !shownDoctor) return;
    const ethDisplay = formatEther(BigInt(slot.amountWei));
    const cutoff = new Date((Number(slot.slotStart) - 86400) * 1000).toLocaleString();
    const isFree = BigInt(slot.amountWei) === BigInt(0);
    const confirmed = await confirm({
      tone: "primary",
      badge: isFree ? "Free Consultation" : `${ethDisplay} ETH Escrow`,
      title: "Confirm Appointment Booking",
      description: isFree
        ? "Reserve this 30-minute consultation slot on Base Sepolia."
        : "Consultation funds are locked in smart-contract escrow until the visit completes.",
      confirmLabel: isFree ? "Book Free Slot" : `Book · ${ethDisplay} ETH`,
      cancelLabel: "Cancel",
      details: [
        { label: "Clinician", value: selectedDoctorEntry?.name ?? shortAddress(shownDoctor, 6) },
        { label: "Date & Time", value: formatSlotDate(slot.slotStart) },
        { label: "Escrow Fee", value: isFree ? "0 ETH (Free)" : `${ethDisplay} Base Sepolia ETH`, mono: true },
        { label: "Free Cancel Until", value: cutoff },
      ],
    });
    if (!confirmed) return;
    setBusyAction(`book:${slot.slotId}`);
    setLastTxHash(null);
    try {
      const hash = await appointmentWallet.book(shownDoctor, slot);
      setBookingHash(hash);
      setLastTxHash(hash);
      trackTx(hash, `Book slot (${ethDisplay} ETH)`, isDemo ? "synced" : "submitted");
      setSlots((prev) => prev?.filter((s) => s.slotId !== slot.slotId) ?? null);
      if (isDemo) {
        await loadBookings();
      }
      celebrate({
        title: "Appointment Booked!",
        badge: `${ethDisplay} ETH Escrow`,
        subtitle: isDemo
          ? `Confirmed with ${selectedDoctorEntry?.name ?? shortAddress(shownDoctor, 5)} for ${new Date(Number(slot.slotStart) * 1000).toLocaleString()}.`
          : "Payment submitted on-chain. Verify the hash below once finalized — never pay twice.",
        confetti: true,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyBooking() {
    if (!appointmentWallet) return;
    const trimmed = bookingHash.trim();
    if (!/^0x[0-9a-f]{64}$/i.test(trimmed)) {
      toast.error("Enter a valid 32-byte transaction hash (0x...).");
      return;
    }
    setBusyAction("verify");
    try {
      const booking = await appointmentWallet.verify(trimmed as Hex);
      setBookings((prev) => [
        booking,
        ...(prev ?? []).filter((item) => appointmentKey(item) !== appointmentKey(booking)),
      ]);
      celebrate({
        title: "Booking Verified",
        badge: `Appointment #${booking.id}`,
        subtitle: "Finalized escrow booking added to your appointments list.",
        confetti: true,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSettle(
    action: "complete" | "cancel" | "claim" | "dispute",
    booking: Appointment,
  ) {
    if (!appointmentWallet) return;
    const amountEth = formatEther(BigInt(booking.amountWei));
    const dialogConfig =
      action === "complete"
        ? {
            tone: "success" as const,
            badge: "Release Escrow",
            title: "Release Consultation Payment?",
            description:
              "Marks the appointment complete and immediately releases escrowed funds to the clinician.",
            confirmLabel: "Release Payment",
          }
        : action === "cancel"
          ? {
              tone: "warning" as const,
              badge: "Cancel Booking",
              title: "Cancel Appointment & Refund?",
              description:
                "Cancels this booked consultation and refunds the escrowed amount back to the patient.",
              confirmLabel: "Cancel & Refund",
            }
          : action === "claim"
            ? {
                tone: "success" as const,
                badge: "Clinician Settlement",
                title: "Claim Consultation Escrow?",
                description:
                  "Claims the completed consultation payout from the escrow contract to your wallet.",
                confirmLabel: "Claim Funds",
              }
            : {
                tone: "danger" as const,
                badge: "Escrow Hold",
                title: "Open Escrow Dispute?",
                description:
                  "Freezes the consultation funds in escrow until a registry administrator reviews and resolves the dispute.",
                confirmLabel: "Submit Dispute",
              };
    const confirmed = await confirm({
      ...dialogConfig,
      cancelLabel: "Back",
      details: [
        { label: "Appointment", value: `#${booking.id}`, mono: true },
        { label: "Slot Time", value: formatSlotDate(booking.slotStart) },
        { label: "Amount", value: `${amountEth} Base Sepolia ETH`, mono: true },
        { label: "Clinician", value: shortAddress(booking.doctor, 6), mono: true },
      ],
    });
    if (!confirmed) return;
    setBusyAction(`settle:${appointmentKey(booking)}:${action}`);
    setLastTxHash(null);
    try {
      const hash = await appointmentWallet.settle(action, booking);
      setLastTxHash(hash);
      trackTx(
        hash,
        `${action === "complete" ? "Release payment" : action} #${booking.id}`,
        isDemo ? "synced" : "mined",
      );
      if (isDemo) {
        await loadBookings();
      } else {
        setBookings(
          (prev) =>
            prev?.map((item) =>
              appointmentKey(item) === appointmentKey(booking)
                ? { ...item, status: "AWAITING FINALITY" }
                : item,
            ) ?? null,
        );
      }
      celebrate({
        title:
          action === "complete"
            ? "Payment Released"
            : action === "claim"
              ? "Escrow Claimed"
              : action === "cancel"
                ? "Appointment Cancelled"
                : "Dispute Submitted",
        badge: `Appointment #${booking.id}`,
        subtitle:
          action === "complete" || action === "claim"
            ? `${amountEth} test ETH settled on Base Sepolia.`
            : "Escrow status updated on-chain.",
        confetti: action === "complete" || action === "claim",
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <MotionFade className="space-y-6">
      {/* Doctor fee & slot publishing */}
      {isActiveDoctor && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Coins className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle>Consultation Fee</CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-1.5">
                    <span>Active escrow:</span>
                    <AddressChip address={activeEscrowAddress} explorer />
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {currentFee && (
                <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Current on-chain fee</span>
                  <strong className="font-mono text-foreground">
                    {!currentFee.configured
                      ? "Not set yet"
                      : currentFee.amountWei === BigInt(0)
                        ? "0 ETH (Free visit)"
                        : `${formatEther(currentFee.amountWei)} test ETH`}
                  </strong>
                </div>
              )}

              <div className="space-y-2">
                <Input
                  label="New Fee (Base Sepolia ETH)"
                  placeholder="0.005"
                  inputMode="decimal"
                  value={feeEth}
                  onChange={(e) => setFeeEth(e.target.value)}
                  disabled={busyAction !== null}
                />
                <div className="flex flex-wrap gap-1.5">
                  {FEE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setFeeEth(preset)}
                      className="rounded-md border border-border bg-muted/50 px-2.5 py-1 font-mono text-2xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                    >
                      {preset === "0" ? "Free (0 ETH)" : `${preset} ETH`}
                    </button>
                  ))}
                </div>
              </div>

              <Button
                disabled={!canWriteChain || busyAction !== null}
                isLoading={busyAction === "setFee"}
                onClick={() => void handleSetFee()}
              >
                Update On-Chain Fee
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-info/10 text-info">
                  <PlusCircle className="h-4 w-4" />
                </span>
                <div>
                  <CardTitle>Publish 30-Minute Slot</CardTitle>
                  <CardDescription>
                    Enforced 30-minute boundaries ({timezone}).
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSlotTime(next30MinBoundary(1))}
                  className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  In ~1 hr
                </button>
                <button
                  type="button"
                  onClick={() => setSlotTime(next30MinBoundary(24, 9))}
                  className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  Tomorrow 9:00 AM
                </button>
                <button
                  type="button"
                  onClick={() => setSlotTime(next30MinBoundary(24, 14))}
                  className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  Tomorrow 2:00 PM
                </button>
                <button
                  type="button"
                  onClick={() => setSlotTime(next30MinBoundary(48, 10))}
                  className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  In 2 Days 10:00 AM
                </button>
              </div>

              <Input
                label={`Slot start (${timezone})`}
                type="datetime-local"
                step={1800}
                value={slotTime}
                onChange={(e) => setSlotTime(e.target.value)}
                disabled={busyAction !== null}
              />

              <Button
                disabled={!canWriteChain || busyAction !== null}
                isLoading={busyAction === "publishSlot"}
                onClick={() => void handlePublishSlot()}
              >
                <PlusCircle className="h-4 w-4" />
                Publish 30-Minute Slot
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Slot explorer & booking */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Search className="h-4 w-4" />
              </span>
              <div>
                <CardTitle>
                  {isActiveDoctor ? "Your Published Slots" : "Pick a Doctor & Book Slot"}
                </CardTitle>
              </div>
            </div>
            {!isActiveDoctor && (
              <button
                type="button"
                onClick={() => setUseCustomWallet((prev) => !prev)}
                className="text-xs font-medium text-primary hover:underline"
              >
                {useCustomWallet ? "Pick from list" : "Custom wallet"}
              </button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isActiveDoctor && (
            <div className="max-w-xl">
              {useCustomWallet ? (
                <Input
                  label="Doctor wallet address"
                  placeholder="0x..."
                  value={doctorInput}
                  onChange={(e) => {
                    setDoctorInput(e.target.value);
                    setSlots(null);
                    setShownDoctor(null);
                  }}
                  disabled={busyAction !== null}
                />
              ) : (
                <EntitySelect
                  label="Select Doctor"
                  placeholder="Search doctor by name or specialty…"
                  searchPlaceholder="Search Dr. Elena, Cardiology, etc…"
                  emptyText="No verified doctors match your query"
                  options={doctorOptions}
                  value={doctorInput}
                  onChange={(next) => {
                    setDoctorInput(next);
                    setSlots(null);
                    setShownDoctor(null);
                    if (next) void handleLoadSlots(next);
                  }}
                  disabled={busyAction !== null}
                  clearable
                />
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={busyAction !== null || !doctorInput.trim()}
              isLoading={busyAction === "loadSlots"}
              onClick={() => void handleLoadSlots()}
            >
              <CalendarClock className="h-4 w-4" />
              {isActiveDoctor ? "Load My Published Slots" : "Refresh Available Slots"}
            </Button>
            {lastTxHash && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>Latest tx:</span>
                <TxLink hash={lastTxHash} />
              </div>
            )}
          </div>

          {slots !== null && shownDoctor && (
            slots.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="h-8 w-8" />}
                title="No finalized slots available"
                description="Newly published slots appear here once Base Sepolia finalizes them."
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {slots.map((slot) => {
                  const startDate = new Date(Number(slot.slotStart) * 1000);
                  const endDate = new Date((Number(slot.slotStart) + 1800) * 1000);
                  const cancelCutoff = new Date((Number(slot.slotStart) - 86400) * 1000);
                  const isFree = BigInt(slot.amountWei) === BigInt(0);
                  const ethDisplay = formatEther(BigInt(slot.amountWei));

                  return (
                    <div
                      key={slot.slotId}
                      className="flex flex-col justify-between rounded-xl border border-border bg-muted/20 p-4 transition-all hover:border-primary/40 hover:bg-card hover:shadow-dropdown"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                            <Calendar className="h-3.5 w-3.5" />
                            {startDate.toLocaleDateString(undefined, {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                          <Badge variant={isFree ? "success" : "secondary"} className="font-mono text-2xs">
                            {isFree ? "Free" : `${ethDisplay} ETH`}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                          <Clock className="h-4 w-4 text-muted-foreground" />
                          <span>
                            {startDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            {" – "}
                            {endDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>

                        <p className="text-2xs text-muted-foreground">
                          Free cancel before {cancelCutoff.toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
                        </p>
                      </div>

                      <div className="mt-4 pt-3 border-t border-border/70">
                        {isActiveDoctor ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full"
                            disabled={!canWriteChain || busyAction !== null}
                            isLoading={busyAction === `withdraw:${slot.slotId}`}
                            onClick={() => void handleWithdrawSlot(slot)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Withdraw Slot
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            className="w-full"
                            disabled={!canWriteChain || busyAction !== null}
                            isLoading={busyAction === `book:${slot.slotId}`}
                            onClick={() => void handleBookSlot(slot)}
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {isFree ? "Book Free Slot" : `Book · ${ethDisplay} ETH`}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          )}

          {/* Patient booking verification by txHash */}
          {!isActiveDoctor && (
            <div className="rounded-xl border border-border bg-muted/25 p-4">
              <p className="text-sm font-semibold">Verify booking by transaction hash</p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Input
                    label="Booking transaction hash"
                    placeholder="0x..."
                    value={bookingHash}
                    onChange={(e) => setBookingHash(e.target.value)}
                    disabled={busyAction !== null}
                  />
                </div>
                <Button
                  disabled={!/^0x[0-9a-f]{64}$/i.test(bookingHash.trim()) || busyAction !== null}
                  isLoading={busyAction === "verify"}
                  onClick={() => void handleVerifyBooking()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Verify Booking
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Booked Appointments */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Your Appointments</CardTitle>
          <RefreshButton loading={loadingBookings} onRefresh={loadBookings} />
        </CardHeader>
        <CardContent>
          {loadingBookings ? (
            <SkeletonTable rows={3} />
          ) : !bookings || bookings.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-8 w-8" />}
              title="No finalized bookings"
              description="Booked appointments will appear here once finalized on Base Sepolia."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-3 py-2">Appointment</th>
                    <th className="px-3 py-2">Slot Time ({timezone})</th>
                    <th className="px-3 py-2">{isActiveDoctor ? "Patient" : "Doctor"}</th>
                    <th className="px-3 py-2">Fee</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Settlement</th>
                  </tr>
                </thead>
                <tbody>
                  {bookings.map((booking) => {
                    const start = Number(booking.slotStart);
                    const legacy = isLegacyEscrow(booking.escrow);
                    const actions: ("complete" | "cancel" | "claim" | "dispute")[] = [];
                    if (booking.status === "BOOKED") {
                      if (
                        (isActiveDoctor && nowSec < start) ||
                        (!isActiveDoctor && nowSec + 86400 <= start)
                      ) {
                        actions.push("cancel");
                      }
                      if (isActiveDoctor && nowSec >= start + 259200) {
                        actions.push("claim");
                      }
                      if (!isActiveDoctor) {
                        actions.push("complete");
                        if (nowSec < start + 259200) actions.push("dispute");
                      }
                    }

                    return (
                      <tr key={appointmentKey(booking)} className="border-b border-border">
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold">#{booking.id}</span>
                            {legacy && <Badge variant="outline">Legacy</Badge>}
                          </div>
                          <div className="mt-1">
                            <TxLink hash={booking.transactionHash} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                          <p>{new Date(start * 1000).toLocaleString()}</p>
                          {booking.status === "BOOKED" && (
                            <p className="mt-0.5 text-2xs text-muted-foreground">
                              {isActiveDoctor
                                ? `Claim after ${new Date((start + 259200) * 1000).toLocaleString()}`
                                : `Cancel before ${new Date((start - 86400) * 1000).toLocaleString()}`}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <AddressChip
                            address={isActiveDoctor ? booking.patient : booking.doctor}
                          />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">
                          {formatEther(BigInt(booking.amountWei))} ETH
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={statusBadgeVariant(booking.status)}>
                            {booking.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {actions.length === 0 ? (
                              <span className="text-2xs text-muted-foreground">
                                {booking.status === "DISPUTED"
                                  ? "Awaiting admin"
                                  : "Settled"}
                              </span>
                            ) : (
                              actions.map((action) => (
                                <Button
                                  key={action}
                                  size="sm"
                                  variant={
                                    action === "complete" || action === "claim"
                                      ? "success"
                                      : action === "dispute"
                                        ? "destructive"
                                        : "outline"
                                  }
                                  disabled={!canWriteChain || busyAction !== null}
                                  isLoading={
                                    busyAction === `settle:${appointmentKey(booking)}:${action}`
                                  }
                                  onClick={() => void handleSettle(action, booking)}
                                >
                                  {action === "complete"
                                    ? "Release payment"
                                    : action[0].toUpperCase() + action.slice(1)}
                                </Button>
                              ))
                            )}
                          </div>
                        </td>
                      </tr>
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
