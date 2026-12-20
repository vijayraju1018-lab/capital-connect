import { ApiRequestError, type ApiErrorBody } from '../types/auth';

function getApiBase(): string {
  const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim();

  if (!configuredBase) {
    if (import.meta.env.PROD) {
      throw new Error('VITE_API_BASE_URL must be configured for production deployments.');
    }
    return 'http://localhost:5000/api/v1';
  }

  if (import.meta.env.PROD) {
    let apiUrl: URL;
    try {
      apiUrl = new URL(configuredBase);
    } catch {
      throw new Error('VITE_API_BASE_URL must be an absolute HTTPS URL in production.');
    }

    const hostname = apiUrl.hostname.toLowerCase();
    if (
      apiUrl.protocol !== 'https:' ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '[::1]' ||
      hostname.endsWith('.localhost')
    ) {
      throw new Error('VITE_API_BASE_URL must point to an HTTPS backend in production.');
    }
  }

  return configuredBase.replace(/\/+$/, '');
}

export function buildApiUrl(path: string): string {
  const base = getApiBase();
  if (!/^https?:\/\//i.test(base) && base.startsWith('/')) {
    if (base === '/api/v1' && path.startsWith('/api/v1')) return path;
  }
  if (base.endsWith('/api/v1') && path.startsWith('/api/v1')) {
    return `${base}${path.slice('/api/v1'.length)}`;
  }
  if (base.endsWith('/api/v1') && path.startsWith('/')) return `${base}${path}`;
  if (base.startsWith('http') && path.startsWith('/api/v1')) return `${base}${path}`;
  return `${base}${path}`;
}

interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  accessToken?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
  retries?: number;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const retries = options.retries ?? (options.method === 'POST' ? 0 : 1);
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
    const externalSignal = options.signal;
    const abortFromExternal = () => controller.abort();
    externalSignal?.addEventListener('abort', abortFromExternal, { once: true });

    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (options.body !== undefined) headers['Content-Type'] = 'application/json';
      if (options.accessToken) headers.Authorization = `Bearer ${options.accessToken}`;

      const response = await fetch(buildApiUrl(path), {
        method: options.method ?? 'GET',
        headers,
        credentials: 'include',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        data?: T;
      } & Partial<ApiErrorBody>;

      if (!response.ok) throw new ApiRequestError(response.status, payload);
      return payload.data as T;
    } catch (error) {
      lastError = error;
      if (attempt < retries && !(error instanceof ApiRequestError)) continue;
      throw error;
    } finally {
      window.clearTimeout(timeout);
      externalSignal?.removeEventListener('abort', abortFromExternal);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('API request failed');
}
