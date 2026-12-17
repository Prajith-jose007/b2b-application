import type { ApiError } from '@rental/types';
export class RequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export function createClient(baseUrl = '/api/v1', token?: () => string | null) {
  async function send<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    if (options.body && !(typeof FormData !== 'undefined' && options.body instanceof FormData))
      headers.set('Content-Type', 'application/json');
    const bearer = token?.();
    if (bearer) headers.set('Authorization', `Bearer ${bearer}`);
    const res = await fetch(`${baseUrl}${path}`, { ...options, credentials: 'include', headers });
    if (res.status === 204) return undefined as T;
    const body = await res.json();
    if (!res.ok) {
      const p = body as ApiError;
      throw new RequestError(
        res.status,
        p.code || 'REQUEST_FAILED',
        p.detail || p.title || 'Request failed',
      );
    }
    return body as T;
  }
  return Object.assign(
    async function request<T>(path: string, options: RequestInit = {}) {
      const result = await send<{ data: T }>(path, options);
      return result?.data as T;
    },
    {
      page: async <T>(path: string, options: RequestInit = {}) =>
        send<{ data: T[]; page: { nextCursor: string | null; hasMore: boolean } }>(path, options),
    },
  );
}
export const money = (minor: number, currency = 'USD') =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
