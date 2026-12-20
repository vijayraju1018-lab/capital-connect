import { describe, expect, it } from 'vitest';
import {
  investorPreferencesUpdateSchema,
  investorProfileUpdateSchema,
} from '../../../src/modules/investor/investor-foundation.module';

/**
 * Ported & unified from Vijay's vijay-backend (cf20354) investor-validation.test.ts
 * against the canonical Express investor profile and preferences schemas.
 */
describe('Investor Profile & Preferences Validation (Unified Srinu + Vijay Contract)', () => {
  it('accepts valid investor profile payloads', () => {
    const res = investorProfileUpdateSchema.safeParse({
      displayName: 'Ava Patel',
      investorType: 'INSTITUTIONAL',
      city: 'Visakhapatnam',
      state: 'Andhra Pradesh',
      phone: '+91-9876543210',
    });
    expect(res.success).toBe(true);
  });

  it('rejects blank, too-short, or oversized display names', () => {
    expect(investorProfileUpdateSchema.safeParse({ displayName: 'A' }).success).toBe(false);
    expect(investorProfileUpdateSchema.safeParse({ displayName: '   ' }).success).toBe(false);
    expect(
      investorProfileUpdateSchema.safeParse({ displayName: `A${'b'.repeat(130)}` }).success,
    ).toBe(false);
  });

  it('rejects unsupported investor types and risk appetites', () => {
    expect(
      investorProfileUpdateSchema.safeParse({
        displayName: 'Ava Patel',
        investorType: 'OTHER',
      }).success,
    ).toBe(false);

    expect(
      investorPreferencesUpdateSchema.safeParse({
        riskAppetite: 'EXTREME',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid investment ticket range bounds (negative min, zero max, min > max)', () => {
    const invalidRanges = [
      { minTicketPaise: -1, maxTicketPaise: 100000 },
      { minTicketPaise: 0, maxTicketPaise: 0 },
      { minTicketPaise: 20000000, maxTicketPaise: 10000000 },
    ];

    for (const range of invalidRanges) {
      expect(investorPreferencesUpdateSchema.safeParse(range).success).toBe(false);
    }

    expect(
      investorPreferencesUpdateSchema.safeParse({
        minTicketPaise: 10000000,
        maxTicketPaise: 50000000,
        riskAppetite: 'MODERATE',
        preferredSectors: ['Mechanical Manufacturing', 'Industrial Automation'],
      }).success,
    ).toBe(true);
  });
});
