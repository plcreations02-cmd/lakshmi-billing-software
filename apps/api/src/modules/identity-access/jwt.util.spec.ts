import { signAccessToken, verifyAccessToken } from './jwt.util';

describe('jwt.util', () => {
  const secret = 'test-jwt-secret-key-at-least-32-chars';
  const payload = {
    userId: 'user-1',
    email: 'owner@example.com',
    businessId: 'biz-1',
    roleId: 'role-1',
    roleName: 'OWNER',
  };

  it('signs and verifies a valid HS256 token', () => {
    const token = signAccessToken(payload, secret, 3600);
    const decoded = verifyAccessToken(token, secret);

    expect(decoded).toEqual(
      expect.objectContaining({
        ...payload,
        iat: expect.any(Number),
        exp: expect.any(Number),
      }),
    );
    expect((decoded.exp ?? 0) - (decoded.iat ?? 0)).toBe(3600);
  });

  it('rejects a tampered token', () => {
    const token = signAccessToken(payload, secret, 3600);
    const [header, body, sig] = token.split('.');
    const tamperedBody = Buffer.from(
      JSON.stringify({ ...payload, roleName: 'ADMIN', exp: 9999999999 }),
    ).toString('base64url');
    const tamperedToken = `${header}.${tamperedBody}.${sig}`;

    expect(() => verifyAccessToken(tamperedToken, secret)).toThrow(
      'Invalid JWT signature',
    );
  });

  it('rejects a token signed with a different secret', () => {
    const token = signAccessToken(payload, secret, 3600);

    expect(() => verifyAccessToken(token, 'wrong-secret-key-1234567890')).toThrow(
      'Invalid JWT signature',
    );
  });

  it('rejects an expired token', () => {
    const token = signAccessToken(payload, secret, -10);

    expect(() => verifyAccessToken(token, secret)).toThrow('JWT expired');
  });
});
