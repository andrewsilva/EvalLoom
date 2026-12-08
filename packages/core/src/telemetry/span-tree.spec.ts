import type { SpanRecord } from '@evalloom/contracts';
import { describe, expect, it } from 'vitest';
import { buildSpanTree } from './span-tree.js';

function makeSpan(overrides: Partial<SpanRecord>): SpanRecord {
  return {
    id: '00000000-0000-0000-0000-000000000001',
    traceId: '00000000-0000-0000-0000-000000000100',
    projectId: '00000000-0000-0000-0000-000000000200',
    externalSpanId: 'span-1',
    parentSpanId: null,
    name: 'agent.run',
    kind: 'agent',
    status: 'ok',
    provider: null,
    model: null,
    startedAt: '2026-12-07T12:00:00.000Z',
    endedAt: '2026-12-07T12:00:01.000Z',
    durationMs: 1000,
    retryCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    estimatedCostUsd: 0,
    pricingVersion: null,
    sideEffectHint: null,
    attributes: {},
    inputPayload: null,
    outputPayload: null,
    errorDetails: null,
    ...overrides,
  };
}

describe('buildSpanTree', () => {
  it('builds a nested hierarchy even when child spans arrive before parents', () => {
    const child = makeSpan({
      externalSpanId: 'span-tool',
      parentSpanId: 'span-root',
      name: 'tool.lookup_order',
      kind: 'tool',
      startedAt: '2026-12-07T12:00:00.200Z',
    });
    const root = makeSpan({
      externalSpanId: 'span-root',
      parentSpanId: null,
      name: 'agent.run',
      startedAt: '2026-12-07T12:00:00.000Z',
    });

    const tree = buildSpanTree([child, root]);

    expect(tree).toHaveLength(1);
    expect(tree[0]?.externalSpanId).toBe('span-root');
    expect(tree[0]?.children).toHaveLength(1);
    expect(tree[0]?.children[0]?.externalSpanId).toBe('span-tool');
  });

  it('guards against cyclic parentSpanId references without throwing', () => {
    const a = makeSpan({ externalSpanId: 'a', parentSpanId: 'b' });
    const b = makeSpan({ externalSpanId: 'b', parentSpanId: 'a' });

    const tree = buildSpanTree([a, b]);
    expect(tree.length).toBeGreaterThan(0);
  });
});
