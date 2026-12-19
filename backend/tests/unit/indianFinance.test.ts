import { describe, expect, it } from 'vitest';
import { assertSafeDatabaseTarget } from '../../src/config/database';
import { parseEnv } from '../../src/config/env';
import {
  getFinancialYearBounds,
  getIndianFinancialYear,
  maskIdentifier,
  rupeesToPaise,
} from '../../src/shared/indianFinance';

describe('Indian Financial Year, Minor Units & Database URI Isolation Guard', () => {
  it('computes April–March Indian Financial Year boundaries accurately', () => {
    expect(getIndianFinancialYear(new Date('2026-03-31T12:00:00Z'))).toBe('FY2025-26');
    expect(getIndianFinancialYear(new Date('2026-04-01T00:00:00Z'))).toBe('FY2026-27');

    const bounds = getFinancialYearBounds('FY2025-26');
    expect(bounds.start.toISOString()).toBe('2025-04-01T00:00:00.000Z');
    expect(bounds.end.toISOString()).toBe('2026-03-31T23:59:59.999Z');

    expect(() => getFinancialYearBounds('FY2025-27')).toThrow(/Inconsistent/i);
  });

  it('converts rupees to safe integer paise and masks sensitive registration IDs', () => {
    expect(rupeesToPaise(86.5)).toBe(8650);
    expect(rupeesToPaise(1000000)).toBe(100000000);
    expect(maskIdentifier('37ABCDE1234F1Z5')).toBe('37XXXXXXXXXF1Z5');
    expect(maskIdentifier('ABCDE1234F')).toBe('ABXXXX234F');
  });

  it('blocks test or demo processes from accidentally connecting to lbi_dev via MONGODB_URI', () => {
    const testEnv = parseEnv({ NODE_ENV: 'test', LBI_ENV: 'test', MONGODB_DB_NAME: 'lbi_test' });
    const demoEnv = parseEnv({
      NODE_ENV: 'development',
      LBI_ENV: 'demo',
      MONGODB_DB_NAME: 'lbi_demo',
    });

    expect(() =>
      assertSafeDatabaseTarget(testEnv, 'mongodb+srv://user:pass@cluster.mongodb.net/lbi_dev'),
    ).toThrow(/Database URI isolation guard blocked connection/i);

    expect(() =>
      assertSafeDatabaseTarget(demoEnv, 'mongodb+srv://user:pass@cluster.mongodb.net/lbi_dev'),
    ).toThrow(/Database URI isolation guard blocked connection/i);

    expect(() =>
      assertSafeDatabaseTarget(testEnv, 'mongodb+srv://user:pass@cluster.mongodb.net/lbi_test'),
    ).not.toThrow();
  });
});
