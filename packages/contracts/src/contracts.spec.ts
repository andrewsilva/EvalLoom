import { describe, expect, it } from 'vitest';
import {
  CreateProjectInputSchema,
  GEN_AI_ATTRIBUTES,
  IngestBatchRequestSchema,
  RegisterAgentInputSchema,
} from './index.js';

describe('@evalloom/contracts', () => {
  it('validates a project creation payload with defaults', () => {
    const parsed = CreateProjectInputSchema.parse({
      name: 'Customer Support Agents',
      slug: 'customer-support',
    });

    expect(parsed.captureMode).toBe('redacted');
    expect(parsed.slug).toBe('customer-support');
  });

  it('rejects invalid project slugs', () => {
    const result = CreateProjectInputSchema.safeParse({
      name: 'Invalid Slug Project',
      slug: 'Invalid_Slug!',
    });

    expect(result.success).toBe(false);
  });

  it('validates a telemetry ingestion batch with gen_ai attributes', () => {
    const parsed = IngestBatchRequestSchema.parse({
      spans: [
        {
          externalTraceId: 'trace-001',
          externalSpanId: 'span-001',
          name: 'agent.run',
          kind: 'agent',
          status: 'ok',
          provider: 'openai',
          model: 'gpt-4o-mini',
          startedAt: '2026-12-07T12:00:00.000Z',
          endedAt: '2026-12-07T12:00:01.250Z',
          usage: {
            inputTokens: 420,
            outputTokens: 128,
            cachedInputTokens: 0,
          },
          attributes: {
            [GEN_AI_ATTRIBUTES.SYSTEM]: 'openai',
            [GEN_AI_ATTRIBUTES.REQUEST_MODEL]: 'gpt-4o-mini',
          },
        },
      ],
    });

    expect(parsed.spans).toHaveLength(1);
    expect(parsed.spans[0]?.retryCount).toBe(0);
  });

  it('rejects spans where endedAt is earlier than startedAt', () => {
    const result = IngestBatchRequestSchema.safeParse({
      spans: [
        {
          externalTraceId: 'trace-001',
          externalSpanId: 'span-002',
          name: 'llm.call',
          startedAt: '2026-12-07T12:00:05.000Z',
          endedAt: '2026-12-07T12:00:01.000Z',
        },
      ],
    });

    expect(result.success).toBe(false);
  });

  it('applies defaults when registering an agent', () => {
    const parsed = RegisterAgentInputSchema.parse({
      name: 'order-triage-agent',
    });

    expect(parsed.version).toBe('0.1.0');
    expect(parsed.framework).toBe('custom');
    expect(parsed.environment).toBe('development');
    expect(parsed.tags).toEqual([]);
  });
});
