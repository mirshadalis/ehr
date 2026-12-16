"use client";

import {
  adminNavigation,
  doctorNavigation,
  patientNavigation,
  pendingNavigation,
} from "@/config/navigation";
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { setSidebarOpen, toggleCollapse } from "@/store/slices/sidebar-slice";
import type { NavItem } from "@/types";
import { LogoMark } from "@/components/ui/logo";
import { Tooltip } from "@/components/ui/tooltip";
import { useEhr } from "@/components/providers/ehr-provider";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronsUpDown,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/dashboard" || href === "/doctor") return pathname === href;
  return pathname === href || pathname.startsWith(href + "/");
}

interface NavLinkProps {
  item: NavItem;
  collapsed: boolean;
  onNavigate: () => void;
}

function NavLink({ item, collapsed, onNavigate }: NavLinkProps) {
  const pathname = usePathname();
  const children = item.children ?? [];
  const hasChildren = children.length > 0;
  const childActive = children.some((child) => child.href === pathname);
  const [manualOpen, setManualOpen] = useState<boolean | null>(null);
  const open = manualOpen ?? childActive;
  const Icon = item.icon;
  const active = hasChildren ? childActive : isRouteActive(pathname, item.href);

  const itemClass = cn(
    "group relative flex w-full items-center gap-2.5 rounded-[5px] px-3 py-2 text-left text-[13px] font-medium transition-all duration-150",
    active
      ? "bg-[#ECEDF7] font-semibold text-[#2E37A4] dark:bg-[#031633] dark:text-[#E2EEFF]"
      : "text-sidebar-foreground hover:translate-x-[2px] hover:bg-muted hover:text-[#2E37A4] dark:hover:bg-[#06081F] dark:hover:text-[#D9DCFF]",
    collapsed && "justify-center px-2 hover:translate-x-0",
  );

  const activeBar =
    active && !collapsed ? (
      <motion.span
        layoutId="sidebar-active-indicator"
        transition={{ type: "spring", stiffness: 420, damping: 32 }}
        className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-[#2E37A4] dark:bg-[#E2EEFF]"
      />
    ) : null;

  const content = (
    <>
      {activeBar}
      {Icon && (
        <Icon
          className={cn(
            "h-[16px] w-[16px] shrink-0 transition-transform duration-150 group-hover:scale-105",
            active
              ? "text-[#2E37A4] dark:text-[#E2EEFF]"
              : "text-muted-foreground dark:text-[#97AAC1]",
          )}
        />
      )}
      {!collapsed && (
        <>
          <span className="flex-1 truncate">{item.title}</span>
          {item.badge && (
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-2xs font-semibold text-primary">
              {item.badge}
            </span>
          )}
          {hasChildren && (
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 text-muted-foreground transition-transform duration-200",
                open && "rotate-180",
              )}
            />
          )}
        </>
      )}
    </>
  );

  if (hasChildren && !collapsed) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setManualOpen(!open)}
          aria-expanded={open}
          className={itemClass}
        >
          {content}
        </button>

        {open && (
          <div className="ml-[22px] mt-1 space-y-0.5 border-l border-border pl-3">
            {children.map((child) => {
              const isChildActive = pathname === child.href;
              return (
                <Link
                  key={child.href}
                  href={child.href}
                  onClick={onNavigate}
                  aria-current={isChildActive ? "page" : undefined}
                  className={cn(
                    "block rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
                    isChildActive ? "font-semibold text-primary" : "text-muted-foreground hover:text-primary",
                  )}
                >
                  {child.title}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <Tooltip content={item.title} side="right" disabled={!collapsed}>
      <Link
        href={hasChildren ? children[0].href : item.href}
        onClick={onNavigate}
        aria-label={collapsed ? item.title : undefined}
        aria-current={active && !hasChildren ? "page" : undefined}
        className={itemClass}
      >
        {content}
      </Link>
    </Tooltip>
  );
}

export function Sidebar() {
  const { isOpen, isCollapsed } = useAppSelector((state) => state.sidebar);
  const dispatch = useAppDispatch();
  const { isActivePatient, isActiveDoctor, isActiveAdmin } = useEhr();
  const closeMobile = () => dispatch(setSidebarOpen(false));

  const groups = isActivePatient
    ? patientNavigation
    : isActiveDoctor
      ? doctorNavigation
      : isActiveAdmin
        ? adminNavigation
        : pendingNavigation;

  const homeHref = isActiveAdmin ? "/admin" : "/dashboard";
  const clinicTitle = isActivePatient
    ? "Patient Care Portal"
    : isActiveDoctor
      ? "Doctor Clinic Desk"
      : isActiveAdmin
        ? "Registry Admin HQ"
        : "EHR";

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={closeMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-sidebar-border bg-sidebar transition-all duration-200",
          "lg:relative lg:z-auto",
          isCollapsed ? "w-[68px]" : "w-[264px]",
          isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
      >
        {/* Preclinic 56px Sidebar Logo Header + Collapse Circle */}
        <div className="flex h-[56px] items-center justify-between border-b border-sidebar-border px-4">
          {!isCollapsed ? (
            <Link href={homeHref} aria-label="EHR" onClick={closeMobile}>
              <LogoMark />
            </Link>
          ) : (
            <Link href={homeHref} aria-label="EHR" className="mx-auto" onClick={closeMobile}>
              <LogoMark showWordmark={false} />
            </Link>
          )}

          <Tooltip content={isCollapsed ? "Expand sidebar" : "Collapse sidebar"} side="right">
            <button
              type="button"
              onClick={() => dispatch(toggleCollapse())}
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-border bg-muted text-muted-foreground transition-all duration-150 hover:scale-105 hover:bg-accent hover:text-primary active:scale-95 lg:flex"
            >
              {isCollapsed ? <ArrowRight className="h-3 w-3" /> : <ArrowLeft className="h-3 w-3" />}
            </button>
          </Tooltip>

          <button
            onClick={closeMobile}
            className="rounded-md p-1 text-muted-foreground hover:text-foreground lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Preclinic Signature Clinic Switcher Card (Trustcare Clinic pattern) */}
        {!isCollapsed && (
          <div className="px-3.5 pt-4 pb-1">
            <div className="flex items-center justify-between gap-2.5 rounded-[6px] border border-border bg-card px-3 py-2.5 shadow-card dark:border-[#202A36] dark:bg-[#03041A]">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2E37A4] text-white">
                  <Activity className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold leading-tight text-[#0A1B39] dark:text-[#D9DCFF]">
                    {clinicTitle}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    Base Sepolia · 84532
                  </p>
                </div>
              </div>
              <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </div>
          </div>
        )}

        {/* Navigation Sections */}
        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
          <div className="space-y-5">
            {groups.map((group) => (
              <div key={group.label}>
                {!isCollapsed && (
                  <p className="mb-1.5 px-3 text-[11px] font-semibold text-muted-foreground">
                    {group.label}
                  </p>
                )}
                <div className="space-y-0.5">
                  {group.items.map((item) => (
                    <NavLink
                      key={item.href}
                      item={item}
                      collapsed={isCollapsed}
                      onNavigate={closeMobile}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>
      </aside>
    </>
  );
}
