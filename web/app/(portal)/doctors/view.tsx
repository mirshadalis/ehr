"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, Search, ShieldCheck, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { useEhr } from "@/components/providers/ehr-provider";
import { SessionGate } from "@/components/ehr/session-gate";
import { AddressChip } from "@/components/ehr/tx-badge";
import {
  Avatar,
  Badge,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  MotionFade,
  RefreshButton,
  SkeletonCard,
} from "@/components/ui";
import { findDoctorMeta } from "@/lib/ehr/clinical-types";

type DoctorEntry = { wallet: string; name: string };

export function DoctorsDirectoryView() {
  return (
    <div className="space-y-6">
      <PageHeader title="Doctors" />
      <SessionGate allowedRoles={["PATIENT"]}>
        <DoctorsWorkspace />
      </SessionGate>
    </div>
  );
}

function DoctorsWorkspace() {
  const { isDemo, isActivePatient, requestJson, handleApiError } = useEhr();
  const [doctors, setDoctors] = useState<DoctorEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    requestJson<DoctorEntry[]>("/doctors")
      .then((list) => {
        if (!cancelled) setDoctors(list);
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
  }, [requestJson, handleApiError, refreshTick]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return doctors;
    return doctors.filter(
      (doc) => doc.name.toLowerCase().includes(q) || doc.wallet.toLowerCase().includes(q),
    );
  }, [doctors, query]);

  return (
    <MotionFade className="space-y-6">
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-md flex-1">
            <Input
              label="Search verified doctors"
              placeholder="Search by doctor name or 0x wallet address…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              icon={<Search className="h-4 w-4" />}
            />
          </div>
          <RefreshButton
            loading={loading}
            label="Refresh directory"
            onRefresh={() => {
              setLoading(true);
              setRefreshTick((t) => t + 1);
            }}
          />
        </CardContent>
      </Card>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-8 w-8" />}
          title={doctors.length === 0 ? "No verified doctors yet" : "No matching doctors"}
          description={
            doctors.length === 0
              ? "Active doctors verified by a registry admin on Base Sepolia will appear here."
              : "Try searching with a different name or wallet prefix."
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((doc) => {
            const meta = isDemo ? findDoctorMeta(doc.wallet) : undefined;
            return (
              <Card
                key={doc.wallet}
                className="transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-dropdown"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={doc.name} size="md" />
                      <div className="min-w-0">
                        <CardTitle className="truncate">{doc.name}</CardTitle>
                        <CardDescription className="mt-0.5">
                          {meta ? `${meta.specialty} · ${meta.experience} experience` : "Verified Clinician"}
                        </CardDescription>
                      </div>
                    </div>
                    <Badge variant="success">ACTIVE</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {meta && (
                    <p className="text-xs text-muted-foreground">{meta.department}</p>
                  )}
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Wallet</p>
                    <AddressChip address={doc.wallet} explorer />
                  </div>

                  {isActivePatient && (
                    <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                      <Link
                        href={`/access?doctor=${encodeURIComponent(doc.wallet)}`}
                        className={buttonVariants({ size: "sm", variant: "outline", className: "flex-1" })}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Grant access
                      </Link>
                      <Link
                        href={`/appointments?doctor=${encodeURIComponent(doc.wallet)}`}
                        className={buttonVariants({ size: "sm", className: "flex-1" })}
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        Book slot
                      </Link>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </MotionFade>
  );
}
