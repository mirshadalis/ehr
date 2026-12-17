import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  DEMO_COOKIE,
  SESSION_COOKIE,
  canAccess,
  homeFor,
  isDemoRole,
  matchPortalRoute,
} from "@/lib/ehr/route-access";

// Optimistic server-side gate: no session → /login, demo role on a forbidden route → its home.
// Real-session role checks happen client-side in PortalGuard after GET /me.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!matchPortalRoute(pathname)) return NextResponse.next();

  const demoRole = request.cookies.get(DEMO_COOKIE)?.value;
  const hasSession = request.cookies.has(SESSION_COOKIE);

  if (isDemoRole(demoRole)) {
    if (!canAccess(demoRole, pathname)) {
      return NextResponse.redirect(new URL(homeFor(demoRole), request.url));
    }
    return NextResponse.next();
  }

  if (!hasSession) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/patient/:path*",
    "/records/:path*",
    "/access/:path*",
    "/vitals/:path*",
    "/doctors/:path*",
    "/appointments/:path*",
    "/doctor/:path*",
    "/admin/:path*",
    "/roles/:path*",
    "/status/:path*",
    "/profile/:path*",
    "/logs/:path*",
  ],
};
