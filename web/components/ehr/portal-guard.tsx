"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useEhr } from "@/components/providers/ehr-provider";
import { Skeleton, SkeletonCard, SkeletonTable } from "@/components/ui/skeleton";
import { canAccess, homeFor } from "@/lib/ehr/route-access";
import type { PortalRole } from "@/lib/ehr/route-access";

function FullPageLoader() {
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="space-y-2">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-6 w-56" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SkeletonTable rows={4} />
        </div>
        <SkeletonCard />
      </div>
    </div>
  );
}

// Blocks the whole portal shell (sidebar + header) until the session and role are verified
export function PortalGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { loading, authenticated, walletMismatch, needsProfile, profile } = useEhr();

  const role: PortalRole | null = !profile
    ? null
    : profile.role === "DOCTOR" && profile.status !== "ACTIVE"
      ? "PENDING"
      : profile.role;

  let redirectTo: string | null = null;
  if (!loading) {
    if (!authenticated && !walletMismatch) redirectTo = "/login";
    else if (needsProfile) redirectTo = "/register";
    else if (role && !canAccess(role, pathname)) redirectTo = homeFor(role);
  }

  useEffect(() => {
    if (redirectTo) router.replace(redirectTo);
  }, [redirectTo, router]);

  if (loading || redirectTo || (!role && !walletMismatch)) return <FullPageLoader />;
  return <>{children}</>;
}
