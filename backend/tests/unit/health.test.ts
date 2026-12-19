import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { parseEnv } from '../../src/config/env';

describe('Backend Health Endpoints', () => {
  const testConfig = parseEnv({
    NODE_ENV: 'test',
    LBI_ENV: 'test',
    MONGODB_DB_NAME: 'lbi_test',
    PORT: '5001',
    CORS_ORIGIN: 'http://localhost:3000',
  });
  const app = createApp({ config: testConfig });

  it('GET /health returns ok payload with target database and security headers', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.body).toMatchObject({
      status: 'ok',
      service: 'lbi-backend',
      phase: 'phase-2-domain-data-isolation',
      environment: 'test',
      targetDatabase: 'lbi_test',
    });
    expect(typeof res.body.timestamp).toBe('string');
    expect(typeof res.body.uptimeSeconds).toBe('number');
  });

  it('GET /api/v1/health preserves incoming x-request-id', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('x-request-id', 'phase1-health-check-1');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('phase1-health-check-1');
    expect(res.body.requestId).toBe('phase1-health-check-1');
  });

  it('returns consistent 404 error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/not-implemented-yet');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      status: 'error',
      code: 'NOT_FOUND',
    });
    expect(res.body.requestId).toBeTruthy();
  });
});
