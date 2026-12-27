const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '/api/v1';
let csrf = '';
export const setCsrf = (t: string) => { csrf = t; };

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code; }
}

async function raw(method: string, path: string, body?: unknown) {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method, credentials: 'include',
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(method !== 'GET' && { 'X-CSRF-Token': csrf }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'offline', 'Cannot reach the server.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    const err = new ApiError(res.status, json?.error?.code ?? 'server_error', json?.error?.message ?? `Request failed (${res.status}).`);
    if (res.status === 401 && err.code === 'unauthenticated' && !path.startsWith('/auth/')) window.dispatchEvent(new Event('tcc:expired'));
    throw err;
  }
  return json;
}

export const api = {
  get: async <T>(path: string) => (await raw('GET', path)).data as T,
  page: async <T>(path: string) => (await raw('GET', path)) as { data: T; meta: { page: number; per_page: number; total: number } },
  post: async <T = unknown>(path: string, body: unknown = {}) => (await raw('POST', path, body)).data as T,
  put: async <T = unknown>(path: string, body: unknown) => (await raw('PUT', path, body)).data as T,
  del: async (path: string) => { await raw('DELETE', path, { confirm: true }); },
  url: (path: string) => BASE + path,
};

/** Download through fetch so errors show in the page instead of replacing it. */
export async function download(path: string) {
  const res = await fetch(BASE + path, { credentials: 'include' });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'Export failed.');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await res.blob());
  a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'export';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
