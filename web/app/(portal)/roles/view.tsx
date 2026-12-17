"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Edit3,
  KeyRound,
  LogOut,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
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
  EmptyState,
  Input,
  MotionFade,
  RefreshButton,
  SkeletonTable,
  useConfirm,
  useSuccessFeedback,
} from "@/components/ui";
import { jsonRequest } from "@/lib/ehr/api-url";
import type {
  AccountStatus,
  AdminPlatformAccount,
  AdminRolesResponse,
  PlatformRoleEntry,
  SystemRole,
} from "@/lib/ehr/admin-roles-types";
import { shortAddress } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

function roleBadgeVariant(role: SystemRole): "default" | "info" | "cyan" {
  if (role === "ADMIN") return "default";
  if (role === "DOCTOR") return "cyan";
  return "info";
}

function statusBadgeVariant(status: AccountStatus): "success" | "warning" | "destructive" {
  if (status === "ACTIVE") return "success";
  if (status === "PENDING") return "warning";
  return "destructive";
}

export function RolesView() {
  return (
    <SessionGate allowedRoles={["ADMIN"]}>
      <RolesWorkspace />
    </SessionGate>
  );
}

function RolesWorkspace() {
  const { requestJson, sessionWallet, sessionVersion, handleApiError } = useEhr();
  const confirm = useConfirm();
  const { celebrate } = useSuccessFeedback();

  const [tab, setTab] = useState<"accounts" | "roles">("accounts");
  const [rolesData, setRolesData] = useState<AdminRolesResponse | null>(null);
  const [accounts, setAccounts] = useState<AdminPlatformAccount[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  // Modals
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AdminPlatformAccount | null>(null);
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<PlatformRoleEntry | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rolesRes, accountsRes] = await Promise.all([
        requestJson<AdminRolesResponse>("/admin/roles"),
        requestJson<AdminPlatformAccount[]>("/admin/accounts"),
      ]);
      setRolesData(rolesRes);
      setAccounts(accountsRes);
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setLoading(false);
    }
  }, [requestJson, handleApiError]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      requestJson<AdminRolesResponse>("/admin/roles"),
      requestJson<AdminPlatformAccount[]>("/admin/accounts"),
    ])
      .then(([rolesRes, accountsRes]) => {
        if (!cancelled) {
          setRolesData(rolesRes);
          setAccounts(accountsRes);
        }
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
  }, [requestJson, handleApiError, sessionVersion]);

  const roles = useMemo(() => rolesData?.roles ?? [], [rolesData]);
  const permissionsCatalog = useMemo(() => rolesData?.permissionsCatalog ?? [], [rolesData]);

  const roleBySlug = useMemo(() => {
    const map = new Map<string, PlatformRoleEntry>();
    for (const r of roles) map.set(r.slug, r);
    return map;
  }, [roles]);

  const filteredAccounts = useMemo(() => {
    const list = accounts ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((a) => {
      if (roleFilter !== "ALL" && a.role !== roleFilter) return false;
      if (statusFilter !== "ALL" && a.status !== statusFilter) return false;
      if (q) {
        const customName = a.roleSlug ? (roleBySlug.get(a.roleSlug)?.name ?? a.roleSlug) : "";
        return (
          a.wallet.toLowerCase().includes(q) ||
          (a.name ?? "").toLowerCase().includes(q) ||
          (a.registrationNumber ?? "").toLowerCase().includes(q) ||
          a.role.toLowerCase().includes(q) ||
          customName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [accounts, search, roleFilter, statusFilter, roleBySlug]);

  const summary = useMemo(() => {
    const list = accounts ?? [];
    return {
      total: list.length,
      active: list.filter((a) => a.status === "ACTIVE").length,
      suspended: list.filter((a) => a.status === "SUSPENDED").length,
      sessions: list.reduce((sum, a) => sum + (a.activeSessions ?? 0), 0),
    };
  }, [accounts]);

  async function handleQuickToggleStatus(acct: AdminPlatformAccount) {
    const suspending = acct.status !== "SUSPENDED";
    const confirmed = await confirm({
      tone: suspending ? "danger" : "success",
      badge: suspending ? "Revoke Platform Access" : "Restore Platform Access",
      title: suspending
        ? `Suspend ${acct.name ?? shortAddress(acct.wallet, 5)}?`
        : `Restore ${acct.name ?? shortAddress(acct.wallet, 5)}?`,
      description: suspending
        ? "Immediately revokes platform access and terminates all active browser sessions for this wallet. Encrypted records remain untouched."
        : "Restores active platform sign-in access for this wallet under its assigned role.",
      confirmLabel: suspending ? "Suspend & Kick Sessions" : "Restore Access",
      cancelLabel: "Cancel",
      details: [
        { label: "Wallet", value: acct.wallet, mono: true },
        { label: "Role", value: acct.roleSlug ? `${acct.role} (${acct.roleSlug})` : acct.role },
      ],
    });
    if (!confirmed) return;
    setBusyKey(`status:${acct.wallet}`);
    try {
      const nextRevoked = suspending
        ? Array.from(new Set([...acct.revokedPermissions, "portal:access"]))
        : acct.revokedPermissions.filter((p) => p !== "portal:access");
      await requestJson(
        `/admin/accounts/${encodeURIComponent(acct.wallet)}`,
        jsonRequest("PATCH", {
          status: suspending ? "SUSPENDED" : "ACTIVE",
          revokedPermissions: nextRevoked,
        }),
      );
      await loadAll();
      celebrate({
        title: suspending ? "Platform Access Revoked" : "Platform Access Restored",
        badge: shortAddress(acct.wallet, 5),
        subtitle: suspending
          ? "Account suspended and active sessions terminated."
          : "Account can sign in to the portal again.",
        confetti: !suspending,
      });
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevokeSessions(acct: AdminPlatformAccount) {
    setBusyKey(`sessions:${acct.wallet}`);
    try {
      const res = await requestJson<{ revokedSessions: number }>(
        `/admin/accounts/${encodeURIComponent(acct.wallet)}/revoke-sessions`,
        { method: "POST" },
      );
      toast.success(`Terminated ${res.revokedSessions} active session(s).`);
      await loadAll();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteRole(role: PlatformRoleEntry) {
    const confirmed = await confirm({
      tone: "danger",
      badge: "Delete Custom Role",
      title: `Delete "${role.name}"?`,
      description:
        "Any accounts currently assigned to this custom role will revert to their base system role.",
      confirmLabel: "Delete Role",
      cancelLabel: "Cancel",
      details: [
        { label: "Slug", value: role.slug, mono: true },
        { label: "Base Role", value: role.baseRole },
        { label: "Assigned Accounts", value: String(role.assignedCount) },
      ],
    });
    if (!confirmed) return;
    setBusyKey(`delRole:${role.slug}`);
    try {
      await requestJson(`/admin/roles/${encodeURIComponent(role.slug)}`, { method: "DELETE" });
      toast.success(`Deleted custom role "${role.name}".`);
      await loadAll();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <MotionFade className="space-y-5">
      <PageHeader
        title="Roles & Platform Access"
        actions={
          <>
            <RefreshButton loading={loading} onRefresh={loadAll} />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingRole(null);
                setRoleModalOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Create Role
            </Button>
            <Button size="sm" onClick={() => setAddAccountOpen(true)}>
              <UserPlus className="h-3.5 w-3.5" />
              Add Account
            </Button>
          </>
        }
      />

      {/* Platform Scope & Zero-PHI Notice */}
      <div className="flex items-start gap-2.5 rounded-[6px] border border-primary/25 bg-[#ECEDF7]/70 px-3.5 py-2.5 text-xs text-foreground dark:border-[#3538CD]/50 dark:bg-[#031633]/70">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p className="leading-relaxed">
          <strong className="font-semibold">Platform access governance only:</strong> Roles and
          permission revocations control EHR portal sign-in and workspace capabilities. Patient
          names are redacted here, and administrators never hold decryption keys or access clinical
          records.
        </p>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Platform Accounts", value: summary.total, tone: "text-foreground" },
          { label: "Active Access", value: summary.active, tone: "text-[#27AE60]" },
          { label: "Suspended / Revoked", value: summary.suspended, tone: "text-[#EF1E1E]" },
          { label: "Platform Roles", value: roles.length, tone: "text-primary" },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-[6px] border border-border bg-card px-4 py-3 shadow-card"
          >
            <p className="text-[11px] font-medium text-muted-foreground">{card.label}</p>
            <p className={cn("mt-1 text-xl font-bold tabular-nums", card.tone)}>{card.value}</p>
          </div>
        ))}
      </div>

      {/* Tab Bar */}
      <div className="inline-flex rounded-[6px] border border-border bg-card p-1 shadow-card">
        <button
          type="button"
          onClick={() => setTab("accounts")}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-semibold transition-colors",
            tab === "accounts"
              ? "bg-primary text-white"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Users className="h-3.5 w-3.5" />
          Platform Accounts ({summary.total})
        </button>
        <button
          type="button"
          onClick={() => setTab("roles")}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-semibold transition-colors",
            tab === "roles"
              ? "bg-primary text-white"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <KeyRound className="h-3.5 w-3.5" />
          Platform Roles ({roles.length})
        </button>
      </div>

      {/* TAB 1: PLATFORM ACCOUNTS */}
      {tab === "accounts" && (
        <Card>
          <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <CardTitle>Platform Accounts &amp; Permissions</CardTitle>
              <CardDescription>
                Assign roles, revoke individual platform permissions, or suspend accounts and kill
                active sessions
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search wallet, name, role…"
                  className="h-8 w-full rounded-[5px] border border-input bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <select
                aria-label="Filter by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="h-8 rounded-[5px] border border-input bg-background px-2.5 text-xs font-medium text-foreground"
              >
                <option value="ALL">All Roles</option>
                <option value="ADMIN">ADMIN</option>
                <option value="DOCTOR">DOCTOR</option>
                <option value="PATIENT">PATIENT</option>
              </select>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 rounded-[5px] border border-input bg-background px-2.5 text-xs font-medium text-foreground"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="PENDING">PENDING</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading && !accounts ? (
              <div className="p-5">
                <SkeletonTable rows={4} />
              </div>
            ) : filteredAccounts.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Users className="h-8 w-8" />}
                  title="No matching accounts"
                  description="Adjust your filters or provision a new wallet account."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="px-4 py-3">Account</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Revoked Scopes</th>
                      <th className="px-4 py-3 text-right">Sessions</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAccounts.map((acct) => {
                      const isSelf =
                        sessionWallet &&
                        acct.wallet.toLowerCase() === sessionWallet.toLowerCase();
                      const displayName =
                        acct.role === "PATIENT"
                          ? `Patient (${shortAddress(acct.wallet, 4)})`
                          : acct.name ?? shortAddress(acct.wallet, 5);
                      const customRole = acct.roleSlug ? roleBySlug.get(acct.roleSlug) : null;

                      return (
                        <tr key={acct.wallet} className="border-b border-border">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <Avatar name={displayName} size="sm" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <p className="truncate text-[13px] font-semibold text-foreground">
                                    {displayName}
                                  </p>
                                  {isSelf && <Badge variant="outline">You</Badge>}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                                  <AddressChip address={acct.wallet} />
                                  {acct.registrationNumber && (
                                    <span className="font-mono text-[10px] text-muted-foreground">
                                      {acct.registrationNumber}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant={roleBadgeVariant(acct.role)}>{acct.role}</Badge>
                              {customRole && (
                                <Badge variant="secondary">{customRole.name}</Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={statusBadgeVariant(acct.status)}>{acct.status}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            {acct.revokedPermissions.length === 0 ? (
                              <span className="text-xs text-muted-foreground">None</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {acct.revokedPermissions.slice(0, 2).map((perm) => (
                                  <Badge key={perm} variant="destructive" className="text-[10px]">
                                    {perm}
                                  </Badge>
                                ))}
                                {acct.revokedPermissions.length > 2 && (
                                  <Badge variant="outline" className="text-[10px]">
                                    +{acct.revokedPermissions.length - 2}
                                  </Badge>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                            {acct.activeSessions}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyKey !== null}
                                onClick={() => setEditingAccount(acct)}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Manage
                              </Button>
                              {!isSelf && acct.activeSessions > 0 && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busyKey !== null}
                                  isLoading={busyKey === `sessions:${acct.wallet}`}
                                  onClick={() => void handleRevokeSessions(acct)}
                                  title="Terminate active sessions"
                                >
                                  <LogOut className="h-3.5 w-3.5" />
                                  Kick
                                </Button>
                              )}
                              {!isSelf && (
                                <Button
                                  size="sm"
                                  variant={acct.status === "SUSPENDED" ? "success" : "destructive"}
                                  disabled={busyKey !== null}
                                  isLoading={busyKey === `status:${acct.wallet}`}
                                  onClick={() => void handleQuickToggleStatus(acct)}
                                >
                                  {acct.status === "SUSPENDED" ? (
                                    <>
                                      <CheckCircle2 className="h-3.5 w-3.5" />
                                      Restore
                                    </>
                                  ) : (
                                    <>
                                      <ShieldOff className="h-3.5 w-3.5" />
                                      Revoke
                                    </>
                                  )}
                                </Button>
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
      )}

      {/* TAB 2: PLATFORM ROLES & PERMISSIONS */}
      {tab === "roles" && (
        <div className="grid gap-4 md:grid-cols-2">
          {roles.map((role) => (
            <Card key={role.slug} className="flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{role.name}</CardTitle>
                      <Badge variant={roleBadgeVariant(role.baseRole)}>{role.baseRole}</Badge>
                      <Badge variant={role.isSystem ? "outline" : "secondary"}>
                        {role.isSystem ? "System" : "Custom"}
                      </Badge>
                    </div>
                    <CardDescription className="mt-1">
                      {role.description ?? "Custom platform access role"}
                    </CardDescription>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {role.assignedCount} user{role.assignedCount === 1 ? "" : "s"}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Platform Permissions ({role.permissions.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {role.permissions.length === 0 ? (
                      <span className="text-xs text-muted-foreground">No permissions granted</span>
                    ) : (
                      role.permissions.map((permKey) => {
                        const meta = permissionsCatalog.find((p) => p.key === permKey);
                        return (
                          <Badge key={permKey} variant="outline" className="text-[11px]">
                            {meta?.label ?? permKey}
                          </Badge>
                        );
                      })
                    )}
                  </div>
                </div>

                {!role.isSystem && (
                  <div className="flex justify-end gap-2 border-t border-border pt-3">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingRole(role);
                        setRoleModalOpen(true);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit Role
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busyKey !== null}
                      isLoading={busyKey === `delRole:${role.slug}`}
                      onClick={() => void handleDeleteRole(role)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* MODAL: ADD / PROVISION ACCOUNT */}
      {addAccountOpen && (
        <AddAccountModal
          roles={roles}
          requestJson={requestJson}
          handleApiError={handleApiError}
          onClose={() => setAddAccountOpen(false)}
          onSaved={() => void loadAll()}
        />
      )}

      {/* MODAL: MANAGE ACCOUNT ROLE & PERMISSIONS */}
      {editingAccount && (
        <ManageAccountModal
          account={editingAccount}
          isSelf={Boolean(
            sessionWallet && editingAccount.wallet.toLowerCase() === sessionWallet.toLowerCase(),
          )}
          roles={roles}
          permissionsCatalog={permissionsCatalog}
          requestJson={requestJson}
          handleApiError={handleApiError}
          onClose={() => setEditingAccount(null)}
          onSaved={() => void loadAll()}
        />
      )}

      {/* MODAL: CREATE / EDIT CUSTOM ROLE */}
      {roleModalOpen && (
        <RoleEditorModal
          initial={editingRole}
          permissionsCatalog={permissionsCatalog}
          requestJson={requestJson}
          handleApiError={handleApiError}
          onClose={() => {
            setRoleModalOpen(false);
            setEditingRole(null);
          }}
          onSaved={() => void loadAll()}
        />
      )}
    </MotionFade>
  );
}

function AddAccountModal({
  roles,
  requestJson,
  handleApiError,
  onClose,
  onSaved,
}: {
  roles: PlatformRoleEntry[];
  requestJson: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  handleApiError: (err: unknown) => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [wallet, setWallet] = useState("");
  const [selectedRoleSlug, setSelectedRoleSlug] = useState("admin");
  const [status, setStatus] = useState<AccountStatus>("ACTIVE");
  const [name, setName] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const chosenRole = roles.find((r) => r.slug === selectedRoleSlug);
  const baseRole: SystemRole = chosenRole?.baseRole ?? "ADMIN";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await requestJson(
        "/admin/accounts",
        jsonRequest("POST", {
          wallet: wallet.trim(),
          role: baseRole,
          roleSlug: chosenRole?.isSystem ? undefined : selectedRoleSlug,
          status,
          name: baseRole === "PATIENT" ? undefined : name.trim(),
          registrationNumber: baseRole === "DOCTOR" ? registrationNumber.trim() : undefined,
        }),
      );
      toast.success("Platform account provisioned.");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground">Add Platform Account</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Assign a wallet to a built-in or custom platform role.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <Input
            label="Wallet Address (0x…)"
            placeholder="0x..."
            value={wallet}
            onChange={(e) => setWallet(e.target.value)}
            required
          />

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-foreground">Assigned Role</label>
            <select
              value={selectedRoleSlug}
              onChange={(e) => setSelectedRoleSlug(e.target.value)}
              className="h-9 w-full rounded-[5px] border border-input bg-background px-3 text-xs font-medium text-foreground"
            >
              {roles.map((r) => (
                <option key={r.slug} value={r.slug}>
                  {r.name} ({r.baseRole}{r.isSystem ? "" : " · Custom"})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-foreground">Initial Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AccountStatus)}
              className="h-9 w-full rounded-[5px] border border-input bg-background px-3 text-xs font-medium text-foreground"
            >
              <option value="ACTIVE">ACTIVE (Can sign in immediately)</option>
              <option value="PENDING">PENDING (Awaiting approval)</option>
            </select>
          </div>

          {baseRole !== "PATIENT" && (
            <Input
              label="Display Name"
              placeholder={baseRole === "DOCTOR" ? "Dr. Jordan Lee" : "Compliance Admin"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          )}

          {baseRole === "DOCTOR" && (
            <Input
              label="Registration Number (optional)"
              placeholder="MED-2025-00914"
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
            />
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={submitting}>
              Provision Account
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ManageAccountModal({
  account,
  isSelf,
  roles,
  permissionsCatalog,
  requestJson,
  handleApiError,
  onClose,
  onSaved,
}: {
  account: AdminPlatformAccount;
  isSelf: boolean;
  roles: PlatformRoleEntry[];
  permissionsCatalog: AdminRolesResponse["permissionsCatalog"];
  requestJson: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  handleApiError: (err: unknown) => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selectedSlug, setSelectedSlug] = useState(
    account.roleSlug ?? account.role.toLowerCase(),
  );
  const [status, setStatus] = useState<AccountStatus>(account.status);
  const [revoked, setRevoked] = useState<string[]>(account.revokedPermissions);
  const [submitting, setSubmitting] = useState(false);

  const chosenRole = roles.find((r) => r.slug === selectedSlug);
  const baseRole: SystemRole = chosenRole?.baseRole ?? account.role;

  function toggleRevoked(key: string) {
    setRevoked((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await requestJson(
        `/admin/accounts/${encodeURIComponent(account.wallet)}`,
        jsonRequest("PATCH", {
          role: baseRole,
          roleSlug: chosenRole?.isSystem ? null : selectedSlug,
          status,
          revokedPermissions: revoked,
        }),
      );
      toast.success("Account role and platform permissions updated.");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground">
              Manage Role &amp; Platform Permissions
            </h3>
            <p className="mt-0.5 font-mono text-xs text-muted-foreground">{account.wallet}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          {isSelf && (
            <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
              <ShieldAlert className="h-4 w-4 shrink-0 text-warning" />
              Self-lockout protection active: you cannot suspend or demote your own admin wallet.
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-foreground">Platform Role</label>
              <select
                disabled={isSelf}
                value={selectedSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
                className="h-9 w-full rounded-[5px] border border-input bg-background px-2.5 text-xs font-medium text-foreground disabled:opacity-60"
              >
                {roles.map((r) => (
                  <option key={r.slug} value={r.slug}>
                    {r.name} ({r.baseRole})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-semibold text-foreground">Account Status</label>
              <select
                disabled={isSelf}
                value={status}
                onChange={(e) => setStatus(e.target.value as AccountStatus)}
                className="h-9 w-full rounded-[5px] border border-input bg-background px-2.5 text-xs font-medium text-foreground disabled:opacity-60"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="PENDING">PENDING</option>
                <option value="SUSPENDED">SUSPENDED (Revoked)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div>
              <p className="text-xs font-semibold text-foreground">
                Revoked Platform Permissions ({revoked.length})
              </p>
              <p className="text-[11px] text-muted-foreground">
                Checked items are explicitly revoked for this account. Revoking Portal Sign-In
                suspends the account and kills active sessions.
              </p>
            </div>

            <div className="space-y-1.5 rounded-lg border border-border bg-muted/25 p-2.5">
              {permissionsCatalog.map((perm) => {
                const isRevoked = revoked.includes(perm.key);
                const roleHas = chosenRole?.permissions.includes(perm.key) ?? false;
                const locked = isSelf && (perm.key === "portal:access" || perm.key === "admin:manage_roles");
                return (
                  <label
                    key={perm.key}
                    className={cn(
                      "flex cursor-pointer items-start justify-between gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors",
                      isRevoked
                        ? "border-destructive/40 bg-destructive/10"
                        : "border-transparent hover:bg-muted/50",
                      locked && "cursor-not-allowed opacity-60",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={isRevoked}
                        onChange={() => toggleRevoked(perm.key)}
                        className="mt-0.5"
                      />
                      <div>
                        <p className="font-semibold text-foreground">{perm.label}</p>
                        <p className="text-[11px] text-muted-foreground">{perm.description}</p>
                      </div>
                    </div>
                    <Badge variant={isRevoked ? "destructive" : roleHas ? "success" : "outline"} className="shrink-0 text-[10px]">
                      {isRevoked ? "Revoked" : roleHas ? "Granted" : "Not in role"}
                    </Badge>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={submitting}>
              Save Access Changes
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

function RoleEditorModal({
  initial,
  permissionsCatalog,
  requestJson,
  handleApiError,
  onClose,
  onSaved,
}: {
  initial: PlatformRoleEntry | null;
  permissionsCatalog: AdminRolesResponse["permissionsCatalog"];
  requestJson: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  handleApiError: (err: unknown) => string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = initial !== null;
  const [name, setName] = useState(initial?.name ?? "");
  const [baseRole, setBaseRole] = useState<SystemRole>(initial?.baseRole ?? "ADMIN");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [selectedPerms, setSelectedPerms] = useState<string[]>(
    initial?.permissions ?? ["portal:access"],
  );
  const [submitting, setSubmitting] = useState(false);

  function togglePerm(key: string) {
    setSelectedPerms((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (isEdit && initial) {
        await requestJson(
          `/admin/roles/${encodeURIComponent(initial.slug)}`,
          jsonRequest("PATCH", {
            name: name.trim(),
            description: description.trim(),
            permissions: selectedPerms,
          }),
        );
        toast.success(`Updated role "${name.trim()}".`);
      } else {
        await requestJson(
          "/admin/roles",
          jsonRequest("POST", {
            name: name.trim(),
            baseRole,
            description: description.trim(),
            permissions: selectedPerms,
          }),
        );
        toast.success(`Created custom role "${name.trim()}".`);
      }
      onSaved();
      onClose();
    } catch (err) {
      toast.error(handleApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
          <div>
            <h3 className="text-base font-bold text-foreground">
              {isEdit ? `Edit Role: ${initial?.name}` : "Create Custom Platform Role"}
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Define scoped EHR portal permissions (never includes patient PHI decryption).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3.5">
          <Input
            label="Role Name"
            placeholder="e.g. Clinic Coordinator or Escrow Auditor"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-foreground">Base System Role</label>
            <select
              disabled={isEdit}
              value={baseRole}
              onChange={(e) => setBaseRole(e.target.value as SystemRole)}
              className="h-9 w-full rounded-[5px] border border-input bg-background px-3 text-xs font-medium text-foreground disabled:opacity-60"
            >
              <option value="ADMIN">ADMIN (Governance workspace)</option>
              <option value="DOCTOR">DOCTOR (Clinical workstation)</option>
              <option value="PATIENT">PATIENT (Patient portal)</option>
            </select>
          </div>

          <Input
            label="Description"
            maxLength={240}
            placeholder="Short summary of what this role is allowed to do"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">
              Included Platform Permissions ({selectedPerms.length})
            </p>
            <div className="space-y-1.5 rounded-lg border border-border bg-muted/25 p-2.5">
              {permissionsCatalog.map((perm) => {
                const checked = selectedPerms.includes(perm.key);
                return (
                  <label
                    key={perm.key}
                    className={cn(
                      "flex cursor-pointer items-start justify-between gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors",
                      checked ? "border-primary/40 bg-primary/5" : "border-transparent hover:bg-muted/50",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePerm(perm.key)}
                        className="mt-0.5"
                      />
                      <div>
                        <p className="font-semibold text-foreground">{perm.label}</p>
                        <p className="text-[11px] text-muted-foreground">{perm.description}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {perm.scope}
                    </Badge>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={submitting}>
              {isEdit ? "Save Role" : "Create Role"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
