import { describe, expect, it } from 'vitest';
import {
  generateSecureToken,
  hashPassword,
  redactSensitive,
  sanitizeNoSqlValue,
  sha256Hex,
  verifyPassword,
} from '../../src/shared/security';

describe('Security Primitives (Argon2id, Token Hashing, Sanitization, Redaction)', () => {
  it('hashes and verifies passwords with Argon2id PHC encoding', async () => {
    const plain = 'LbiSecure#2026!';
    const hash = await hashPassword(plain);

    expect(hash.startsWith('$argon2id$v=19$')).toBe(true);
    expect(hash).not.toContain(plain);
    expect(await verifyPassword(plain, hash)).toBe(true);
    expect(await verifyPassword('WrongPass#2026!', hash)).toBe(false);
    expect(await verifyPassword(plain, 'invalid-hash')).toBe(false);
  });

  it('produces unique random tokens and deterministic SHA-256 digests', () => {
    const t1 = generateSecureToken(32);
    const t2 = generateSecureToken(32);
    expect(t1).not.toBe(t2);
    expect(sha256Hex(t1)).toHaveLength(64);
    expect(sha256Hex(t1)).toBe(sha256Hex(t1));
  });

  it('strips MongoDB operator keys ($) and dotted keys from nested objects', () => {
    const dirty = {
      email: { $ne: null },
      nested: { 'user.role': 'SUPER_ADMIN', safe: 'ok' },
      items: [{ $gt: 0, keep: 1 }],
    };
    const clean = sanitizeNoSqlValue(dirty);
    expect(clean).toEqual({
      email: {},
      nested: { safe: 'ok' },
      items: [{ keep: 1 }],
    });
  });

  it('redacts sensitive fields from log/audit metadata', () => {
    const safe = redactSensitive({
      password: 'secret',
      refreshToken: 'tok_123',
      nested: { apiKey: 'key_abc', role: 'INVESTOR' },
      action: 'login',
    });
    expect(safe).toEqual({
      password: '[REDACTED]',
      refreshToken: '[REDACTED]',
      nested: { apiKey: '[REDACTED]', role: 'INVESTOR' },
      action: 'login',
    });
  });
});
