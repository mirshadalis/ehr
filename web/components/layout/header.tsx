"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  FlaskConical,
  Menu,
  Moon,
  RotateCcw,
  Server,
  Sun,
} from "lucide-react";
import { useAppDispatch } from "@/store/hooks";
import { setSidebarOpen } from "@/store/slices/sidebar-slice";
import { cn } from "@/lib/utils";
import { UserMenu } from "./user-menu";
import { CommandMenu } from "./command-menu";
import { TransactionTray } from "@/components/ehr/tx-tray";
import { useEhr } from "@/components/providers/ehr-provider";
import { Tooltip } from "@/components/ui/tooltip";

export function Header() {
  const dispatch = useAppDispatch();
  const { resolvedTheme, setTheme } = useTheme();
  const {
    isDemo,
    profile,
    isActiveAdmin,
    isBaseSepolia,
    connectedWallet,
    switchToBaseSepolia,
    resetDemo,
    busy,
  } = useEhr();

  const iconCircle =
    "flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-card transition-all duration-200 hover:-translate-y-[1px] hover:border-primary/35 hover:bg-muted hover:text-primary active:scale-95 dark:border-[#10122C] dark:bg-transparent dark:text-[#DBE0E6] dark:hover:bg-[#10122C] dark:hover:text-[#E2EEFF]";

  const roleLabel = profile
    ? profile.role.charAt(0) + profile.role.slice(1).toLowerCase()
    : "Demo";

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card px-4 dark:border-[#10122C] dark:bg-[#03041A] lg:px-5">
      <div className="flex h-[56px] items-center justify-between gap-3">
        {/* Left: Mobile Menu + Preclinic Search Bar + Network/Sandbox Badge */}
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => dispatch(setSidebarOpen(true))}
            className={cn(iconCircle, "lg:hidden")}
            aria-label="Open sidebar"
          >
            <Menu className="h-4 w-4" />
          </button>

          <CommandMenu />

          {isDemo ? (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-primary/25 bg-[#ECEDF7] px-2.5 py-1 text-[11px] font-semibold text-[#2E37A4] dark:border-[#3538CD]/60 dark:bg-[#031633] dark:text-[#98A2FF]">
                <FlaskConical className="h-3 w-3" />
                <span>{roleLabel} Sandbox</span>
              </span>
              <Tooltip content="Reset sandbox data" side="bottom">
                <button
                  type="button"
                  onClick={resetDemo}
                  aria-label="Reset sandbox data"
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[5px] border border-border bg-card px-2 text-[11px] font-medium text-muted-foreground shadow-card transition-all duration-150 hover:-translate-y-[1px] hover:border-primary/35 hover:bg-muted hover:text-foreground active:scale-95 dark:border-[#10122C] dark:bg-[#090C2A] dark:text-[#D9DCFF] dark:hover:bg-[#031633]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span className="hidden xl:inline">Reset</span>
                </button>
              </Tooltip>
            </div>
          ) : connectedWallet ? (
            isBaseSepolia ? (
              <span className="hidden items-center gap-1.5 rounded-[5px] border border-success/35 bg-success/10 px-2.5 py-1 text-[11px] font-semibold text-success sm:inline-flex">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Base Sepolia</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void switchToBaseSepolia()}
                className="inline-flex items-center gap-1.5 rounded-[5px] border border-warning/40 bg-warning/10 px-2.5 py-1 text-[11px] font-semibold text-warning hover:bg-warning/20"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Switch Network</span>
              </button>
            )
          ) : null}
        </div>

        {/* Right: Preclinic Signature Gradient CTA + Circular Action Icons + Avatar */}
        <div className="flex items-center gap-2">
          <Link
            href={isActiveAdmin ? "/status" : "/appointments"}
            className="btn-sheen preclinic-gradient relative hidden h-8 items-center gap-1.5 overflow-hidden rounded-[5px] px-3 text-xs font-semibold text-white shadow-card transition-all duration-200 hover:-translate-y-[1px] hover:shadow-[0_6px_16px_-4px_rgb(14_147_132/0.45)] active:translate-y-0 active:scale-[0.98] sm:inline-flex"
          >
            {isActiveAdmin ? (
              <>
                <Server className="h-3.5 w-3.5" />
                <span>System Health</span>
              </>
            ) : (
              <>
                <CalendarPlus className="h-3.5 w-3.5" />
                <span>Appointments</span>
              </>
            )}
          </Link>

          <TransactionTray />

          <Tooltip
            content={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            side="bottom"
          >
            <button
              type="button"
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className={iconCircle}
              aria-label="Toggle theme"
            >
              <Sun className="hidden h-4 w-4 dark:block" />
              <Moon className="h-4 w-4 dark:hidden" />
            </button>
          </Tooltip>

          <UserMenu />
        </div>
      </div>
    </header>
  );
}
