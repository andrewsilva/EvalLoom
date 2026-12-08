import {
  GEN_AI_ATTRIBUTES,
  type Agent,
  type Project,
  type RegisterAgentInput,
} from '@evalloom/contracts';
import { describe, expect, it, vi } from 'vitest';
import type {
  AgentRepository,
  NormalizedSpanForStorage,
  TelemetryRepository,
} from '../ports/repositories.js';
import { TelemetryService } from './telemetry-use-cases.js';

describe('TelemetryService.ingestBatch', () => {
  it('normalizes spans, auto-registers agents, computes cost, enriches gen_ai attributes, and redacts secrets', async () => {
    const project: Project = {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Demo Project',
      slug: 'demo-project',
      description: null,
      captureMode: 'redacted',
      createdAt: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
    };

    const upsertAgent = vi.fn(
      async (projectId: string, input: RegisterAgentInput): Promise<Agent> => ({
        id: '22222222-2222-2222-2222-222222222222',
        projectId,
        name: input.name,
        version: input.version,
        description: null,
        framework: input.framework,
        defaultModel: input.defaultModel ?? null,
        environment: input.environment,
        tags: input.tags,
        metadata: input.metadata,
        createdAt: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
      })
    );

    let capturedSpans: ReadonlyArray<NormalizedSpanForStorage> = [];
    const ingestSpans = vi.fn(async (spans: ReadonlyArray<NormalizedSpanForStorage>) => {
      capturedSpans = spans;
      return spans.length;
    });

    const agentsRepo: AgentRepository = {
      upsert: upsertAgent,
      findById: vi.fn(),
      findByNameAndVersion: vi.fn(),
      listByProject: vi.fn(),
    };

    const telemetryRepo: TelemetryRepository = {
      ingestSpans,
      listTraces: vi.fn(),
      getTraceDetail: vi.fn(),
      getMetricsOverview: vi.fn(),
    };

    const service = new TelemetryService({ agents: agentsRepo, telemetry: telemetryRepo });

    const response = await service.ingestBatch(project, {
      spans: [
        {
          externalTraceId: 'tr-1',
          externalSpanId: 'sp-1',
          agentName: 'triage-bot',
          agentVersion: '1.0.0',
          name: 'llm.chat',
          kind: 'llm',
          status: 'ok',
          provider: 'openai',
          model: 'gpt-4o-mini',
          startedAt: '2026-12-07T12:00:00.000Z',
          endedAt: '2026-12-07T12:00:00.500Z',
          retryCount: 0,
          usage: { inputTokens: 1000, outputTokens: 500, cachedInputTokens: 0 },
          attributes: {},
          input: { apiKey: 'secret-123', prompt: 'Hello alice@example.com' },
          output: { reply: 'Hi there!' },
        },
      ],
    });

    expect(response).toEqual({ accepted: 1, rejected: 0, errors: [] });
    expect(upsertAgent).toHaveBeenCalledTimes(1);
    expect(capturedSpans).toHaveLength(1);
    expect(capturedSpans[0]?.durationMs).toBe(500);
    expect(capturedSpans[0]?.estimatedCostUsd).toBeGreaterThan(0);
    expect(capturedSpans[0]?.attributes[GEN_AI_ATTRIBUTES.SYSTEM]).toBe('openai');
    expect(capturedSpans[0]?.inputPayload).toEqual({
      apiKey: '[REDACTED]',
      prompt: 'Hello [REDACTED]',
    });
  });
});
