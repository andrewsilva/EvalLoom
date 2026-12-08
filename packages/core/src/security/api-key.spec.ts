import { describe, expect, it } from 'vitest';
import { generateApiKeyMaterial, hashApiKey, verifyApiKeyHash } from './api-key.js';

describe('API key security', () => {
  it('generates prefixed keys with deterministic SHA-256 hash', () => {
    const key = generateApiKeyMaterial();

    expect(key.rawKey.startsWith('evl_live_')).toBe(true);
    expect(key.keyPrefix.startsWith('evl_live_')).toBe(true);
    expect(key.keyHash).toBe(hashApiKey(key.rawKey));
    expect(key.keyHash).toHaveLength(64);
    expect(verifyApiKeyHash(key.rawKey, key.keyHash)).toBe(true);
    expect(verifyApiKeyHash(`${key.rawKey}_tampered`, key.keyHash)).toBe(false);
  });
});
