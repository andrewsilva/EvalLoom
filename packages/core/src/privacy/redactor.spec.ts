import { describe, expect, it } from 'vitest';
import { sanitizePayload, sanitizeSpanError } from './redactor.js';

describe('Payload redactor', () => {
  it('strips payload completely in metadata_only mode', () => {
    const result = sanitizePayload(
      { prompt: 'Hello world', userEmail: 'alice@example.com' },
      { captureMode: 'metadata_only' }
    );

    expect(result).toBeNull();
  });

  it('redacts sensitive keys, bearer tokens, API keys, and emails in redacted mode', () => {
    const result = sanitizePayload(
      {
        headers: {
          Authorization: 'Bearer secret.jwt.token123',
          'x-api-key': 'raw-header-secret',
        },
        prompt:
          'Contact alice@example.com using sk-proj-abcdefghijklmnopqrstuv1234 and evl_live_secret1234567890',
        nested: [{ password: 'my-password', safe: 'ok' }],
      },
      { captureMode: 'redacted' }
    );

    expect(result).toEqual({
      headers: {
        Authorization: '[REDACTED]',
        'x-api-key': '[REDACTED]',
      },
      prompt: 'Contact [REDACTED] using [REDACTED] and [REDACTED]',
      nested: [{ password: '[REDACTED]', safe: 'ok' }],
    });
  });

  it('still redacts credentials even in full capture mode', () => {
    const result = sanitizePayload(
      {
        prompt: 'Email alice@example.com with key sk-ant-secretvalue123456789012345',
      },
      { captureMode: 'full' }
    );

    expect(result).toEqual({
      prompt: 'Email alice@example.com with key [REDACTED]',
    });
  });

  it('truncates oversized payloads safely', () => {
    const oversized = { text: 'a'.repeat(5000) };
    const result = sanitizePayload(oversized, {
      captureMode: 'full',
      maxPayloadBytes: 512,
    });

    expect(result).toMatchObject({
      truncated: true,
    });
  });

  it('omits stack traces in metadata_only mode and redacts tokens in error messages', () => {
    const err = sanitizeSpanError(
      {
        name: 'HttpError',
        message: 'Failed with Bearer token_abcdef123456',
        stack: 'Error at line 1',
      },
      'metadata_only'
    );

    expect(err).toEqual({
      name: 'HttpError',
      message: 'Failed with [REDACTED]',
    });
  });
});
