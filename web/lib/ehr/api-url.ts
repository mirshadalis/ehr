const base = process.env.NEXT_PUBLIC_API_ORIGIN ?? "/api";

export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return base.startsWith("/")
    ? base.replace(/\/$/, "") + normalized
    : new URL(normalized, base).href;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message, { cause: status });
    this.name = "ApiError";
    this.status = status;
  }
}

export function describeApiStatus(status: number, context?: string): string {
  switch (status) {
    case 401:
      return "Your session has expired or is not authenticated. Please sign in again.";
    case 403:
      return context
        ? `${context} (403 — check your role, active permissions, or origin configuration).`
        : "Access denied (403). Verify your account role, active access grants, or origin configuration.";
    case 404:
      return context
        ? `${context} (404 — record or resource is missing, inaccessible, or not yet confirmed).`
        : "Resource not found (404). It may be missing, unconfirmed, or no longer accessible.";
    case 409:
      return context
        ? `${context} (409 — conflict with existing state or awaiting chain finality).`
        : "Conflict (409). This item may already exist, have an active grant, or still be awaiting finality.";
    default:
      return context ? `${context} (${status}).` : `Request failed (${status}).`;
  }
}

export async function apiJson<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(path), {
    ...init,
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    let detail: string | undefined;
    try {
      const data = (await response.json()) as { message?: string; error?: string };
      detail = typeof data.message === "string" ? data.message : data.error;
    } catch {
      // Ignore non-JSON error payloads
    }
    throw new ApiError(detail || describeApiStatus(response.status), response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function jsonRequest(method: string, body: object): RequestInit {
  return {
    method,
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  };
}
