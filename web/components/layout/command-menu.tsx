"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import {
  Activity,
  BarChart3,
  CalendarClock,
  ClipboardList,
  FileLock2,
  HeartPulse,
  LayoutDashboard,
  Moon,
  Pill,
  ScrollText,
  Search,
  Server,
  ShieldCheck,
  Stethoscope,
  Sun,
  UserCircle,
  Users,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useEhr } from "@/components/providers/ehr-provider";

type CommandAction = {
  id: string;
  label: string;
  keywords: string;
  href?: string;
  onSelect?: () => void;
  icon: typeof Search;
  group: string;
};

export function CommandMenu() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const { profile } = useEhr();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const actions = useMemo<CommandAction[]>(() => {
    const role = profile?.role;
    const list: CommandAction[] = [];

    if (role === "PATIENT") {
      list.push(
        { id: "dash", label: "Patient Overview", keywords: "dashboard home", href: "/dashboard", icon: LayoutDashboard, group: "Navigation" },
        { id: "rec", label: "Medical Records", keywords: "upload encrypt download files", href: "/records", icon: FileLock2, group: "Navigation" },
        { id: "acc", label: "Sharing & Access", keywords: "grant revoke doctor permissions", href: "/access", icon: ShieldCheck, group: "Navigation" },
        { id: "vit", label: "Personal Vitals", keywords: "steps sleep heart rate fitbit", href: "/vitals", icon: HeartPulse, group: "Navigation" },
        { id: "docs", label: "Verified Doctors", keywords: "directory search physicians", href: "/doctors", icon: Users, group: "Navigation" },
        { id: "appt", label: "Book & Manage Appointments", keywords: "slots schedule escrow", href: "/appointments", icon: CalendarClock, group: "Navigation" },
        { id: "prof", label: "Profile & Encryption Key", keywords: "account wallet key", href: "/profile", icon: UserCircle, group: "Account" },
        { id: "logs", label: "Activity Logs", keywords: "audit trail history tags export csv json", href: "/logs", icon: ScrollText, group: "Account" },
      );
    } else if (role === "DOCTOR") {
      list.push(
        { id: "dash", label: "Doctor Overview", keywords: "dashboard home clinical", href: "/dashboard", icon: LayoutDashboard, group: "Navigation" },
        { id: "pts", label: "My Patients & Charts", keywords: "roster records chart", href: "/doctor", icon: Stethoscope, group: "Clinical" },
        { id: "ana", label: "Patient Analytics", keywords: "vitals bp labs hba1c ldl trends", href: "/doctor/analytics", icon: BarChart3, group: "Clinical" },
        { id: "soap", label: "Write SOAP Encounter Note", keywords: "clinical note charting", href: "/doctor?tab=soap", icon: ClipboardList, group: "Clinical" },
        { id: "rx", label: "Issue e-Prescription", keywords: "medication prescription rx", href: "/doctor?tab=rx", icon: Pill, group: "Clinical" },
        { id: "appt", label: "Appointments & Fees", keywords: "slots schedule fee escrow", href: "/appointments", icon: CalendarClock, group: "Navigation" },
        { id: "prof", label: "Profile & X25519 Key", keywords: "account encryption key", href: "/profile", icon: UserCircle, group: "Account" },
        { id: "logs", label: "Activity Logs", keywords: "audit trail clinical history tags export", href: "/logs", icon: ScrollText, group: "Account" },
      );
    } else if (role === "ADMIN") {
      list.push(
        { id: "adm", label: "Admin Executive Dashboard", keywords: "analytics doctors disputes audit", href: "/admin", icon: Activity, group: "Governance" },
        { id: "stat", label: "System Status & Indexer", keywords: "health rpc pinata database", href: "/status", icon: Server, group: "Governance" },
        { id: "prof", label: "Admin Profile", keywords: "account wallet", href: "/profile", icon: UserCircle, group: "Account" },
        { id: "logs", label: "System Audit Logs (PHI Redacted)", keywords: "audit global logs tags export csv json", href: "/logs", icon: ScrollText, group: "Account" },
      );
    }

    list.push({
      id: "theme",
      label: resolvedTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
      keywords: "theme appearance dark light mode",
      icon: resolvedTheme === "dark" ? Sun : Moon,
      group: "Appearance",
      onSelect: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
    });

    return list;
  }, [profile?.role, resolvedTheme, setTheme]);

  const groups = useMemo(() => {
    const map = new Map<string, CommandAction[]>();
    for (const item of actions) {
      const existing = map.get(item.group) ?? [];
      existing.push(item);
      map.set(item.group, existing);
    }
    return Array.from(map.entries());
  }, [actions]);

  function runAction(action: CommandAction) {
    setOpen(false);
    if (action.href) {
      router.push(action.href);
    } else {
      action.onSelect?.();
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open quick search"
        className="hidden h-8 w-[200px] items-center justify-between rounded-[5px] border border-border bg-card px-2.5 text-xs text-muted-foreground shadow-card transition-colors hover:border-primary/40 hover:text-foreground dark:border-[#10122C] dark:bg-transparent dark:text-[#DBE0E6] dark:hover:border-[#202A36] md:inline-flex lg:w-[230px]"
      >
        <span className="inline-flex items-center gap-2">
          <Search className="h-3.5 w-3.5 text-muted-foreground dark:text-[#DBE0E6]" />
          <span>Search</span>
        </span>
        <kbd className="inline-flex h-5 w-5 items-center justify-center rounded border border-border bg-muted font-sans text-[11px] font-medium text-foreground dark:border-[#202A36] dark:bg-[#090C2A] dark:text-[#D9DCFF]">
          ⌘
        </kbd>
      </button>

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/25 backdrop-blur-xs animate-fade-in" />
          <Dialog.Content className="fixed left-1/2 top-[16vh] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-card shadow-modal animate-fade-in-down">
            <Dialog.Title className="sr-only">Quick Command Palette</Dialog.Title>
            <Dialog.Description className="sr-only">
              Navigate pages or run role-specific actions
            </Dialog.Description>
            <Command label="Command Menu" className="w-full">
              <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <Command.Input
                  placeholder="Jump to a page, action, or setting…"
                  className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  ESC
                </kbd>
              </div>

              <Command.List className="max-h-80 overflow-y-auto p-2">
                <Command.Empty className="py-8 text-center text-xs text-muted-foreground">
                  No matching commands.
                </Command.Empty>

                {groups.map(([groupName, items]) => (
                  <Command.Group
                    key={groupName}
                    heading={groupName}
                    className="mb-1.5 [&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-2xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground"
                  >
                    {items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <Command.Item
                          key={item.id}
                          value={`${item.label} ${item.keywords}`}
                          onSelect={() => runAction(item)}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground transition-colors aria-selected:bg-primary/10 aria-selected:text-primary"
                        >
                          <Icon className="h-4 w-4 shrink-0 opacity-80" />
                          <span className="truncate font-medium">{item.label}</span>
                        </Command.Item>
                      );
                    })}
                  </Command.Group>
                ))}
              </Command.List>
            </Command>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
