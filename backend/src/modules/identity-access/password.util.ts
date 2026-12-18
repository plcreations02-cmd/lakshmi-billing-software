import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SALT_BYTES = 16;
const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const saltHex = randomBytes(SALT_BYTES).toString('hex');
  const derivedKey = (await scryptAsync(
    password,
    saltHex,
    KEY_LENGTH,
  )) as Buffer;
  return `${saltHex}:${derivedKey.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) {
    return false;
  }

  const [saltHex, hashHex] = parts;
  if (!saltHex || !hashHex || hashHex.length % 2 !== 0) {
    return false;
  }

  const expectedBuffer = Buffer.from(hashHex, 'hex');
  if (expectedBuffer.length === 0) {
    return false;
  }

  const derivedKey = (await scryptAsync(
    password,
    saltHex,
    expectedBuffer.length,
  )) as Buffer;

  if (derivedKey.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(derivedKey, expectedBuffer);
}
