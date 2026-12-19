export interface BackendHealthPayload {
  status: 'ok';
  service: string;
  phase: string;
  environment: string;
  targetDatabase: string;
  databaseConnection: string;
  uptimeSeconds: number;
  timestamp: string;
  requestId?: string;
}

const apiBase = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export async function fetchBackendHealth(signal?: AbortSignal): Promise<BackendHealthPayload> {
  const endpoint = apiBase ? `${apiBase}/api/v1/health` : '/api/v1/health';
  const response = await fetch(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Backend health check returned HTTP ${response.status}`);
  }

  return (await response.json()) as BackendHealthPayload;
}
