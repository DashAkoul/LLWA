import { describe, expect, it } from 'vitest';
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from '../password';

describe('password hashing', () => {
  it('hashes a password with pbkdf2 format and never stores the raw password', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(hash.startsWith('pbkdf2$')).toBe(true);
    expect(hash).not.toContain('correct horse battery');
    const parts = hash.split('$');
    expect(parts).toHaveLength(4);
    expect(Number(parts[1])).toBeGreaterThanOrEqual(1000);
  });

  it('produces a different hash for the same password each time (random salt)', async () => {
    const a = await hashPassword('same-password');
    const b = await hashPassword('same-password');
    expect(a).not.toBe(b);
    expect(await verifyPassword('same-password', a)).toBe(true);
    expect(await verifyPassword('same-password', b)).toBe(true);
  });

  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await hashPassword('s3cret-pass');
    expect(await verifyPassword('s3cret-pass', hash)).toBe(true);
    expect(await verifyPassword('s3cret-pas', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('rejects empty, malformed, and foreign hashes without throwing', async () => {
    expect(await verifyPassword('x', null)).toBe(false);
    expect(await verifyPassword('x', '')).toBe(false);
    expect(await verifyPassword('x', 'plain-text')).toBe(false);
    expect(await verifyPassword('x', 'pbkdf2$abc$!!!$!!!')).toBe(false);
    expect(await verifyPassword('x', 'pbkdf2$100000$AAAA$AAAA')).toBe(false);
  });

  it('the dummy hash used for unknown emails is a valid-format hash that never matches', async () => {
    expect(DUMMY_PASSWORD_HASH.split('$')).toHaveLength(4);
    expect(await verifyPassword('anything', DUMMY_PASSWORD_HASH)).toBe(false);
  });
});
