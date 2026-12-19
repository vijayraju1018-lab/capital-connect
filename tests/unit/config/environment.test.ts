import { describe, expect, it } from 'vitest';
import { parseEnvironment } from '../../../src/config/env';

function productionEnvironment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'production',
    MONGODB_URI:
      'mongodb+srv://lbi-user:placeholder@cluster.example.mongodb.net/?retryWrites=true&w=majority',
    MONGODB_DB_NAME: 'lbi_prod',
    CORS_ORIGINS: 'https://business.example.com',
    ...overrides,
  };
}

describe('environment configuration', () => {
  it('uses isolated development defaults without requiring deployment credentials', () => {
    const config = parseEnvironment({});

    expect(config.NODE_ENV).toBe('development');
    expect(config.MONGODB_DB_NAME).toBe('lbi_dev');
    expect(config.corsOrigins).toEqual([
      'http://localhost:3000',
      'http://localhost:5173',
    ]);
  });

  it.each(['lbi_dev', 'lbi_demo', 'lbi_test'])(
    'rejects production database name %s',
    (databaseName) => {
      expect(() =>
        parseEnvironment(productionEnvironment({ MONGODB_DB_NAME: databaseName }))
      ).toThrow('MONGODB_DB_NAME must be "lbi_prod" in production');
    }
  );

  it('requires an explicit HTTPS CORS origin in production', () => {
    expect(() =>
      parseEnvironment(productionEnvironment({ CORS_ORIGINS: ' ' }))
    ).toThrow('CORS_ORIGINS must contain at least one approved HTTPS origin in production');
  });

  it.each([
    'http://business.example.com',
    'https://localhost:5173',
    'https://business.example.com/path',
    '*',
  ])('rejects unsafe production CORS origin %s', (origin) => {
    expect(() =>
      parseEnvironment(productionEnvironment({ CORS_ORIGINS: origin }))
    ).toThrow('Production CORS origins must be exact HTTPS origins and cannot be localhost');
  });

  it('requires a MongoDB URI in production', () => {
    expect(() =>
      parseEnvironment(productionEnvironment({ MONGODB_URI: undefined }))
    ).toThrow('MONGODB_URI is required when NODE_ENV is "production"');
  });
});
