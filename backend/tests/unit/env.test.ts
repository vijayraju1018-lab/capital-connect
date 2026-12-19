import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env';

describe('Environment & Database Isolation Guard', () => {
  it('accepts valid isolated mappings for dev, test, and demo', () => {
    expect(parseEnv({ LBI_ENV: 'dev', MONGODB_DB_NAME: 'lbi_dev' }).MONGODB_DB_NAME).toBe(
      'lbi_dev',
    );
    expect(parseEnv({ LBI_ENV: 'test', MONGODB_DB_NAME: 'lbi_test' }).MONGODB_DB_NAME).toBe(
      'lbi_test',
    );
    expect(parseEnv({ LBI_ENV: 'demo', MONGODB_DB_NAME: 'lbi_demo' }).MONGODB_DB_NAME).toBe(
      'lbi_demo',
    );
  });

  it('infers lbi_test when NODE_ENV=test and LBI_ENV is omitted', () => {
    const cfg = parseEnv({ NODE_ENV: 'test' });
    expect(cfg.LBI_ENV).toBe('test');
    expect(cfg.MONGODB_DB_NAME).toBe('lbi_test');
  });

  it('rejects cross-environment database contamination (test -> lbi_dev)', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'test',
        LBI_ENV: 'test',
        MONGODB_DB_NAME: 'lbi_dev',
      }),
    ).toThrow(/Database isolation violation/i);
  });

  it('rejects synthetic demo database in dev environment (dev -> lbi_demo)', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        LBI_ENV: 'dev',
        MONGODB_DB_NAME: 'lbi_demo',
      }),
    ).toThrow(/Database isolation violation/i);
  });
});
