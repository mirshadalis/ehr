import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_PROXY_BODY_BYTES = 12 * 1024 * 1024; // 12 MiB cap (supports up to 10 MiB encrypted records + multipart overhead)
const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function resolveUpstreamOrigin(): string {
  const configured = process.env.EHR_API_UPSTREAM?.trim();
  const defaultLocal = `http://127.0.0.1:${(process.env.API_PORT ?? "3001").trim()}`;
  const raw =
    configured ||
    (process.env.VERCEL === "1" ? "https://ehr-api-staging.vercel.app" : defaultLocal);

  const parsed = new URL(raw);
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      (process.env.VERCEL !== "1" && parsed.hostname === "api"));
  if (parsed.protocol !== "https:" && !isLocalHttp) {
    throw new Error("EHR_API_UPSTREAM must use HTTPS");
  }
  return parsed.origin + parsed.pathname.replace(/\/$/, "");
}

function hasControlOrBackslash(segment: string): boolean {
  for (let i = 0; i < segment.length; i += 1) {
    const code = segment.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

function isValidPathSegments(segments: string[]): boolean {
  if (segments.length === 0 || segments.length > 20) return false;
  return segments.every(
    (seg) =>
      seg.length > 0 &&
      seg.length <= 256 &&
      seg !== "." &&
      seg !== ".." &&
      !hasControlOrBackslash(seg),
  );
}

function isSafeRedirectLocation(location: string): boolean {
  if (location.startsWith("/") && !location.startsWith("//")) return true;
  try {
    const parsed = new URL(location);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (!isValidPathSegments(path)) {
    return Response.json(
      { error: "Invalid API path" },
      { status: 400, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
    );
  }

  let upstreamOrigin: string;
  try {
    upstreamOrigin = resolveUpstreamOrigin();
  } catch {
    return Response.json(
      { error: "Upstream API configuration invalid" },
      { status: 500, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
    );
  }

  const method = request.method.toUpperCase();
  const requestOrigin = request.headers.get("origin");
  const secFetchSite = request.headers.get("sec-fetch-site");

  // Enforce strict same-origin CSRF protection on state-changing requests
  if (STATE_CHANGING_METHODS.has(method)) {
    if (requestOrigin && requestOrigin !== request.nextUrl.origin) {
      return Response.json(
        { error: "Cross-origin write rejected" },
        {
          status: 403,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
        },
      );
    }
    if (secFetchSite === "cross-site") {
      return Response.json(
        { error: "Cross-site request rejected" },
        {
          status: 403,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
        },
      );
    }
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_BODY_BYTES) {
      return Response.json(
        { error: "Request payload too large" },
        {
          status: 413,
          headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
        },
      );
    }
  }

  const targetPath = path.map((segment) => encodeURIComponent(segment)).join("/");
  const targetUrl = `${upstreamOrigin}/${targetPath}${request.nextUrl.search}`;

  const forwardHeaders = new Headers();
  const passthrough = [
    "accept",
    "accept-language",
    "content-type",
    "cookie",
    "origin",
    "referer",
    "user-agent",
  ];

  for (const name of passthrough) {
    const value = request.headers.get(name);
    if (value) forwardHeaders.set(name, value);
  }

  // Only backfill Origin for safe methods or verified same-origin browser requests (never forge for cross-site writes)
  if (
    !forwardHeaders.has("origin") &&
    (!STATE_CHANGING_METHODS.has(method) || secFetchSite === "same-origin")
  ) {
    forwardHeaders.set("origin", request.nextUrl.origin);
  }

  const hasBody = !["GET", "HEAD"].includes(method);
  const body = hasBody ? await request.arrayBuffer() : undefined;
  if (body && body.byteLength > MAX_PROXY_BODY_BYTES) {
    return Response.json(
      { error: "Request payload too large" },
      {
        status: 413,
        headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
      },
    );
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(targetUrl, {
      method,
      headers: forwardHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return Response.json(
      { error: "Upstream API unreachable" },
      {
        status: 502,
        headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
      },
    );
  }

  const responseHeaders = new Headers();
  const contentType = upstreamResponse.headers.get("content-type");
  if (contentType) responseHeaders.set("content-type", contentType);
  const location = upstreamResponse.headers.get("location");
  if (location && isSafeRedirectLocation(location)) {
    responseHeaders.set("location", location);
  }
  responseHeaders.set("cache-control", "no-store, no-cache, must-revalidate");
  responseHeaders.set("x-content-type-options", "nosniff");

  const setCookies =
    typeof upstreamResponse.headers.getSetCookie === "function"
      ? upstreamResponse.headers.getSetCookie()
      : [];
  if (setCookies.length > 0) {
    for (const cookie of setCookies) {
      responseHeaders.append("set-cookie", cookie);
    }
  } else {
    const singleCookie = upstreamResponse.headers.get("set-cookie");
    if (singleCookie) responseHeaders.append("set-cookie", singleCookie);
  }

  const responseBody = method === "HEAD" ? null : await upstreamResponse.arrayBuffer();

  return new Response(responseBody, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}

export async function OPTIONS(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  return proxyRequest(request, context);
}
