// Shared by proxy.ts (server) and PortalGuard (client). Keep this file free of browser-only code.

export type PortalRole = "PATIENT" | "DOCTOR" | "ADMIN" | "PENDING";

export const SESSION_COOKIE = "ehr_session";
export const DEMO_COOKIE = "ehr_demo_role";

// Which roles may open each portal route (sub-paths inherit the parent rule)
export const ROUTE_ACCESS: Record<string, PortalRole[]> = {
  "/dashboard": ["PATIENT", "DOCTOR", "PENDING"],
  "/records": ["PATIENT"],
  "/access": ["PATIENT"],
  "/vitals": ["PATIENT"],
  "/doctors": ["PATIENT"],
  "/appointments": ["PATIENT", "DOCTOR", "ADMIN"],
  "/doctor": ["DOCTOR"],
  "/patient": ["DOCTOR"],
  "/admin": ["ADMIN"],
  "/roles": ["ADMIN"],
  "/status": ["ADMIN"],
  "/profile": ["PATIENT", "DOCTOR", "ADMIN", "PENDING"],
  "/logs": ["PATIENT", "DOCTOR", "ADMIN", "PENDING"],
};

export function matchPortalRoute(pathname: string): string | null {
  for (const route of Object.keys(ROUTE_ACCESS)) {
    if (pathname === route || pathname.startsWith(route + "/")) return route;
  }
  return null;
}

export function canAccess(role: PortalRole, pathname: string): boolean {
  const route = matchPortalRoute(pathname);
  if (!route) return true;
  return ROUTE_ACCESS[route].includes(role);
}

export function homeFor(role: PortalRole): string {
  return role === "ADMIN" ? "/admin" : "/dashboard";
}

export function isDemoRole(
  value: string | undefined | null,
): value is "PATIENT" | "DOCTOR" | "ADMIN" {
  return value === "PATIENT" || value === "DOCTOR" || value === "ADMIN";
}
