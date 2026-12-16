"use client";

import { useEhr } from "@/components/providers/ehr-provider";
import { Button } from "@/components/ui/button";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn, getInitials } from "@/lib/utils";
import { Activity, ChevronDown, Copy, LogOut, User } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

export function UserMenu() {
  const router = useRouter();
  const { isDemo, authenticated, sessionWallet, profile, busy, signOut } = useEhr();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!authenticated || !sessionWallet) {
    return (
      <Link href="/login">
        <Button size="sm">Sign In</Button>
      </Link>
    );
  }

  const displayName = profile?.name || shortAddress(sessionWallet);
  const roleLabel = profile
    ? profile.role.charAt(0) + profile.role.slice(1).toLowerCase()
    : "Guest";

  const itemClass =
    "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

  return (
    <div ref={rootRef} className="relative ml-1">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open account menu"
        className="flex h-8 items-center gap-2 rounded-full border border-border bg-card px-1 shadow-card transition-colors hover:bg-muted dark:border-[#10122C] dark:bg-transparent dark:hover:bg-[#10122C] sm:pr-2.5"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2E37A4] text-[10px] font-bold text-white">
          {profile?.name ? getInitials(profile.name) : "0x"}
        </span>
        <span className="hidden text-left md:block">
          <span className="block max-w-[140px] truncate text-xs font-semibold leading-none text-[#0A1B39] dark:text-[#D9DCFF]">
            {displayName}
          </span>
          <span className="mt-0.5 block text-[10px] text-muted-foreground">{roleLabel}</span>
        </span>
        <ChevronDown
          className={cn(
            "hidden h-3.5 w-3.5 text-muted-foreground transition-transform duration-200 sm:block",
            open && "rotate-180",
          )}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account menu"
          className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-border bg-card p-1.5 shadow-dropdown"
        >
          <div className="border-b border-border px-2.5 pb-2.5 pt-1.5">
            <p className="truncate text-sm font-semibold">{displayName}</p>
            <p className="truncate font-mono text-2xs text-muted-foreground">
              {shortAddress(sessionWallet, 6)}
            </p>
          </div>
          <div className="py-1">
            <Link
              href="/profile"
              role="menuitem"
              onClick={() => setOpen(false)}
              className={itemClass}
            >
              <User className="h-4 w-4 text-muted-foreground" />
              Profile
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(sessionWallet);
                  toast.success("Address copied");
                } catch {
                  toast.error("Could not copy address");
                }
                setOpen(false);
              }}
              className={itemClass}
            >
              <Copy className="h-4 w-4 text-muted-foreground" />
              Copy Address
            </button>
            {profile?.role === "ADMIN" && (
              <Link
                href="/status"
                role="menuitem"
                onClick={() => setOpen(false)}
                className={itemClass}
              >
                <Activity className="h-4 w-4 text-muted-foreground" />
                Service Status
              </Link>
            )}
          </div>
          <div className="border-t border-border pt-1">
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={async () => {
                setOpen(false);
                await signOut();
                router.push(isDemo ? "/test" : "/login");
              }}
              className={cn(itemClass, "text-destructive hover:bg-destructive/10")}
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
