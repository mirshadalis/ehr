export type SystemRole = "PATIENT" | "DOCTOR" | "ADMIN";
export type AccountStatus = "ACTIVE" | "PENDING" | "SUSPENDED";

export type PlatformPermissionInfo = {
  key: string;
  label: string;
  scope: string;
  description: string;
};

export type PlatformRoleEntry = {
  slug: string;
  name: string;
  baseRole: SystemRole;
  description: string | null;
  permissions: string[];
  isSystem: boolean;
  assignedCount: number;
};

export type AdminRolesResponse = {
  permissionsCatalog: PlatformPermissionInfo[];
  roles: PlatformRoleEntry[];
};

export type AdminPlatformAccount = {
  wallet: string;
  role: SystemRole;
  roleSlug: string | null;
  name: string | null;
  registrationNumber: string | null;
  status: AccountStatus;
  revokedPermissions: string[];
  activeSessions: number;
  createdAt: string;
  revokedSessions?: number;
};

export const DEMO_PLATFORM_PERMISSIONS: PlatformPermissionInfo[] = [
  {
    key: "portal:access",
    label: "Portal Sign-In",
    scope: "General",
    description: "Authenticate and open assigned EHR portal workspace",
  },
  {
    key: "appointments:book",
    label: "Book Appointments",
    scope: "Patient",
    description: "Browse verified clinicians and reserve escrow slots",
  },
  {
    key: "appointments:manage_slots",
    label: "Manage Slots & Fees",
    scope: "Doctor",
    description: "Publish/withdraw 30-minute slots and set consultation fees",
  },
  {
    key: "records:upload",
    label: "Upload Vault Records",
    scope: "Clinical",
    description: "Encrypt and upload records to IPFS/Base Sepolia",
  },
  {
    key: "records:share",
    label: "Manage Access Grants",
    scope: "Patient",
    description: "Grant and revoke on-chain X25519 doctor access",
  },
  {
    key: "vitals:track",
    label: "Clinical Vitals",
    scope: "Clinical",
    description: "Log and review clinical vital sign readings",
  },
  {
    key: "admin:verify_doctors",
    label: "Verify Clinicians",
    scope: "Governance",
    description: "Approve or suspend doctor applications on registry",
  },
  {
    key: "admin:resolve_disputes",
    label: "Resolve Disputes",
    scope: "Governance",
    description: "Release or refund frozen consultation escrow disputes",
  },
  {
    key: "admin:manage_roles",
    label: "Manage Roles & Access",
    scope: "Governance",
    description: "Create platform roles and suspend/restore platform accounts",
  },
];
