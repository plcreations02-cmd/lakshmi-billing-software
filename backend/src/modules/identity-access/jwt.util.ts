import { createHmac, timingSafeEqual } from 'node:crypto';

export interface AccessTokenPayload {
  userId: string;
  email: string;
  businessId: string;
  roleId: string;
  roleName: string;
  iat?: number;
  exp?: number;
}

interface JwtHeader {
  alg: string;
  typ?: string;
}

function encodeBase64Url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function decodeBase64UrlJson<T>(segment: string): T {
  const json = Buffer.from(segment, 'base64url').toString('utf8');
  return JSON.parse(json) as T;
}

export function signAccessToken(
  payload: Omit<AccessTokenPayload, 'iat' | 'exp'>,
  secret: string,
  expiresInSeconds: number,
): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const headerSegment = encodeBase64Url(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  );
  const payloadSegment = encodeBase64Url(
    JSON.stringify({
      ...payload,
      iat: nowSeconds,
      exp: nowSeconds + expiresInSeconds,
    }),
  );

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signatureSegment = createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signatureSegment}`;
}

export function verifyAccessToken(
  token: string,
  secret: string,
): AccessTokenPayload {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }

  const [headerSegment, payloadSegment, signatureSegment] = parts;
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    throw new Error('Malformed JWT');
  }

  let header: JwtHeader;
  try {
    header = decodeBase64UrlJson<JwtHeader>(headerSegment);
  } catch {
    throw new Error('Invalid JWT header');
  }

  if (header.alg !== 'HS256') {
    throw new Error('Unsupported JWT algorithm');
  }

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const expectedSignature = createHmac('sha256', secret)
    .update(signingInput)
    .digest();
  const actualSignature = Buffer.from(signatureSegment, 'base64url');

  if (
    expectedSignature.length !== actualSignature.length ||
    !timingSafeEqual(expectedSignature, actualSignature)
  ) {
    throw new Error('Invalid JWT signature');
  }

  let payload: AccessTokenPayload;
  try {
    payload = decodeBase64UrlJson<AccessTokenPayload>(payloadSegment);
  } catch {
    throw new Error('Invalid JWT payload');
  }

  if (typeof payload.exp !== 'number') {
    throw new Error('JWT missing expiration');
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (nowSeconds >= payload.exp) {
    throw new Error('JWT expired');
  }

  return payload;
}
