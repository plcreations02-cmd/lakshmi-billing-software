import { hashPassword, verifyPassword } from './password.util';

describe('password.util', () => {
  it('hashes password in <saltHex>:<hashHex> format and verifies it', async () => {
    const hash = await hashPassword('StrongPass123!');
    const parts = hash.split(':');

    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(parts[1]).toMatch(/^[0-9a-f]{128}$/);

    await expect(verifyPassword('StrongPass123!', hash)).resolves.toBe(true);
    await expect(verifyPassword('WrongPass123!', hash)).resolves.toBe(false);
  });

  it('generates unique salts for identical passwords', async () => {
    const hashA = await hashPassword('SamePassword!');
    const hashB = await hashPassword('SamePassword!');

    expect(hashA).not.toBe(hashB);
  });

  it('returns false for malformed stored hashes', async () => {
    await expect(verifyPassword('StrongPass123!', 'not-a-valid-hash')).resolves.toBe(false);
    await expect(verifyPassword('StrongPass123!', ':abcd')).resolves.toBe(false);
    await expect(verifyPassword('StrongPass123!', 'abcd:')).resolves.toBe(false);
  });
});
