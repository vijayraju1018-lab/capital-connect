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

  const raw = (await response.json()) as
    | BackendHealthPayload
    | {
        success?: boolean;
        data?: {
          status?: 'ok';
          service?: string;
          phase?: string;
          environment?: string;
          uptimeSeconds?: number;
          timestamp?: string;
          database?: { dbName?: string; status?: string; state?: string };
        };
        requestId?: string;
      };

  if ('data' in raw && raw.data) {
    return {
      status: raw.data.status ?? 'ok',
      service: raw.data.service ?? 'lbi-backend',
      phase: raw.data.phase ?? 'Consolidated Unified Backend',
      environment: raw.data.environment ?? 'development',
      targetDatabase: raw.data.database?.dbName ?? 'lbi_dev',
      databaseConnection: raw.data.database?.status ?? raw.data.database?.state ?? 'unknown',
      uptimeSeconds: raw.data.uptimeSeconds ?? 0,
      timestamp: raw.data.timestamp ?? new Date().toISOString(),
      requestId: raw.requestId,
    };
  }

  return raw as BackendHealthPayload;
}
