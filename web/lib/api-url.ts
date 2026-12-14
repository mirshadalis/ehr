const base = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://127.0.0.1:3001';

export function apiUrl(path: string) {
  return base.startsWith('/') ? base.replace(/\/$/, '') + path : new URL(path, base).href;
}
