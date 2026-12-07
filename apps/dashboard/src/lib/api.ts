declare global {
  interface Window {
    __SENTINEL_CONFIG__?: { apiUrl?: string };
  }
}

const TOKEN_KEY = 'sentinel.apiToken';
const ACTOR_KEY = 'sentinel.actor';

export const settings = {
  get token() {
    return localStorage.getItem(TOKEN_KEY) ?? '';
  },
  set token(v: string) {
    v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY);
  },
  get actor() {
    return localStorage.getItem(ACTOR_KEY) ?? 'operator';
  },
  set actor(v: string) {
    localStorage.setItem(ACTOR_KEY, v || 'operator');
  },
};

const base = () => (window.__SENTINEL_CONFIG__?.apiUrl ?? '').replace(/\/$/, '') + '/api/v1';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (settings.token) headers.authorization = `Bearer ${settings.token}`;
  if (init.json !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base() + path, {
    ...init,
    headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      message = Array.isArray(body.message) ? body.message.join(', ') : (body.message ?? message);
    } catch {
      /* not JSON */
    }
    throw new ApiError(message, res.status);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
