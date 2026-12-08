import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const KEY_PREFIX_HEADER = 'evl_live_';

export interface GeneratedApiKeyMaterial {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
}

export function generateApiKeyMaterial(): GeneratedApiKeyMaterial {
  const secretPart = randomBytes(24).toString('base64url');
  const rawKey = `${KEY_PREFIX_HEADER}${secretPart}`;
  const keyPrefix = rawKey.slice(0, KEY_PREFIX_HEADER.length + 6);
  const keyHash = hashApiKey(rawKey);

  return { rawKey, keyPrefix, keyHash };
}

export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex');
}

export function verifyApiKeyHash(rawKey: string, expectedHash: string): boolean {
  const actualHash = hashApiKey(rawKey);
  const actualBuffer = Buffer.from(actualHash, 'hex');
  const expectedBuffer = Buffer.from(expectedHash, 'hex');

  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(actualBuffer, expectedBuffer);
}
