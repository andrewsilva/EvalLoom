import { AgentService, EvaluationService, ProjectService, TelemetryService } from '@evalloom/core';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import {
  InMemoryAgentRepository,
  InMemoryApiKeyRepository,
  InMemoryEvaluationRepository,
  InMemoryProjectRepository,
  InMemoryTelemetryRepository,
} from './test-support/in-memory-repositories.js';

async function buildEvaluationApiApp(): Promise<FastifyInstance> {
  const projects = new InMemoryProjectRepository();
  const apiKeys = new InMemoryApiKeyRepository();
  const agents = new InMemoryAgentRepository();
  const telemetry = new InMemoryTelemetryRepository(agents);
  const evaluations = new InMemoryEvaluationRepository();

  return createApp({
    dependencies: {
      projectService: new ProjectService({ projects, apiKeys }),
      agentService: new AgentService({ projects, agents }),
      telemetryService: new TelemetryService({ agents, telemetry }),
      evaluationService: new EvaluationService({ projects, telemetry, evaluations }),
      healthCheck: async () => true,
    },
    config: {
      nodeEnv: 'test',
      logLevel: 'silent',
    },
    enableSwagger: true,
    enableRateLimit: false,
  });
}

describe('EvalLoom Evaluation Engine HTTP API — Functional Suite', () => {
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('supports trace-to-dataset promotion, JSONL import, baseline runs, and regression comparison', async () => {
    const app = await buildEvaluationApiApp();
    apps.push(app);

    // 1. Create project + API key and ingest a real trace
    const project = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Eval Pipeline', slug: 'eval-pipeline' },
      })
    ).json<{ id: string }>();

    const key = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${project.id}/api-keys`,
        payload: { name: 'eval-key' },
      })
    ).json<{ rawKey: string }>();

    await app.inject({
      method: 'POST',
      url: '/v1/ingest/batch',
      headers: { authorization: `Bearer ${key.rawKey}` },
      payload: {
        spans: [
          {
            externalTraceId: 'prod-trace-1',
            externalSpanId: 'root-1',
            parentSpanId: null,
            name: 'triage.run',
            kind: 'agent',
            startedAt: '2026-12-08T10:00:00.000Z',
            endedAt: '2026-12-08T10:00:00.500Z',
            input: { ticket: 'Invoice problem' },
            output: { category: 'billing', priority: 'high' },
          },
          {
            externalTraceId: 'prod-trace-1',
            externalSpanId: 'tool-1',
            parentSpanId: 'root-1',
            name: 'crm.lookup_customer',
            kind: 'tool',
            startedAt: '2026-12-08T10:00:00.050Z',
            endedAt: '2026-12-08T10:00:00.200Z',
          },
        ],
      },
    });

    const traces = (
      await app.inject({ method: 'GET', url: `/v1/projects/${project.id}/traces` })
    ).json<{ items: Array<{ id: string }> }>();
    const traceId = traces.items[0]!.id;

    // 2. Create dataset, promote trace, and import additional item via JSONL
    const datasetRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/datasets`,
      payload: { name: 'triage-golden', version: '1.0.0', tags: ['ci'] },
    });
    expect(datasetRes.statusCode).toBe(201);
    const dataset = datasetRes.json<{ id: string }>();

    const promotedRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/datasets/${dataset.id}/from-traces`,
      payload: { traceIds: [traceId], scenario: 'captured-billing' },
    });
    expect(promotedRes.statusCode).toBe(201);
    const promoted = promotedRes.json<{
      items: Array<{ id: string; expectedToolCalls: string[]; sourceTraceId: string }>;
    }>();
    expect(promoted.items).toHaveLength(1);
    expect(promoted.items[0]?.expectedToolCalls).toEqual(['crm.lookup_customer']);
    expect(promoted.items[0]?.sourceTraceId).toBe(traceId);

    const jsonlRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/datasets/${dataset.id}/items/import`,
      payload: {
        jsonl: JSON.stringify({
          input: { ticket: 'Server 500 error' },
          expectedOutput: { category: 'technical', priority: 'high' },
          expectedToolCalls: ['crm.lookup_customer'],
          scenario: 'outage',
        }),
      },
    });
    expect(jsonlRes.statusCode).toBe(201);
    const imported = jsonlRes.json<{ items: Array<{ id: string }> }>();
    const item1Id = promoted.items[0]!.id;
    const item2Id = imported.items[0]!.id;

    // 3. Run baseline evaluation (100% pass rate)
    const evaluators = [
      { type: 'exact_match', name: 'category-exact', fieldPath: 'category' },
      {
        type: 'tool_call_accuracy',
        name: 'tool-check',
        ordered: false,
        requireZeroToolErrors: true,
      },
      { type: 'latency_threshold', name: 'latency-sla', maxDurationMs: 600 },
    ];

    const baselineRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/evaluations/runs`,
      payload: {
        datasetId: dataset.id,
        name: 'baseline-v1',
        provider: 'openai',
        model: 'gpt-4o-mini',
        markAsBaseline: true,
        evaluators,
        observations: [
          {
            datasetItemId: item1Id,
            actualOutput: { category: 'billing', priority: 'high' },
            toolCalls: [{ name: 'crm.lookup_customer', status: 'ok' }],
            durationMs: 400,
            estimatedCostUsd: 0.0004,
          },
          {
            datasetItemId: item2Id,
            actualOutput: { category: 'technical', priority: 'high' },
            toolCalls: [{ name: 'crm.lookup_customer', status: 'ok' }],
            durationMs: 450,
            estimatedCostUsd: 0.0005,
          },
        ],
      },
    });
    expect(baselineRes.statusCode).toBe(201);
    const baseline = baselineRes.json<{ id: string; passRate: number; isBaseline: boolean }>();
    expect(baseline.passRate).toBe(1);
    expect(baseline.isBaseline).toBe(true);

    // 4. Run regressed candidate (wrong category + missed tool + slower)
    const candidateRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/evaluations/runs`,
      payload: {
        datasetId: dataset.id,
        name: 'candidate-prompt-v2',
        provider: 'ollama',
        model: 'llama3.2',
        evaluators,
        observations: [
          {
            datasetItemId: item1Id,
            actualOutput: { category: 'billing', priority: 'high' },
            toolCalls: [{ name: 'crm.lookup_customer', status: 'ok' }],
            durationMs: 350,
            estimatedCostUsd: 0,
          },
          {
            datasetItemId: item2Id,
            actualOutput: { category: 'general', priority: 'low' },
            toolCalls: [],
            durationMs: 900,
            estimatedCostUsd: 0,
          },
        ],
      },
    });
    expect(candidateRes.statusCode).toBe(201);
    const candidate = candidateRes.json<{ id: string; passRate: number }>();
    expect(candidate.passRate).toBeLessThan(1);

    // 5. Compare candidate vs baseline -> regression detected!
    const compareRes = await app.inject({
      method: 'GET',
      url: `/v1/projects/${project.id}/evaluations/compare?baselineRunId=${baseline.id}&candidateRunId=${candidate.id}`,
    });
    expect(compareRes.statusCode).toBe(200);
    const comparison = compareRes.json<{
      passed: boolean;
      regressionDetected: boolean;
      checks: Array<{ metric: string; passed: boolean }>;
      byEvaluator: Array<{ evaluatorName: string; delta: number }>;
    }>();

    expect(comparison.passed).toBe(false);
    expect(comparison.regressionDetected).toBe(true);
    expect(comparison.checks.find((c) => c.metric === 'pass_rate')?.passed).toBe(false);
    expect(comparison.checks.find((c) => c.metric === 'cost')?.passed).toBe(true);
    expect(comparison.byEvaluator.length).toBe(3);

    // 6. Promoting candidate to baseline flips flags cleanly
    const promoteBaselineRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/evaluations/runs/${candidate.id}/baseline`,
    });
    expect(promoteBaselineRes.statusCode).toBe(200);
    expect(promoteBaselineRes.json()).toMatchObject({ id: candidate.id, isBaseline: true });

    // 7. OpenAPI spec includes new dataset and evaluation paths
    const specRes = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(specRes.statusCode).toBe(200);
    const spec = specRes.json<{ paths: Record<string, unknown> }>();
    expect(spec.paths).toHaveProperty('/v1/projects/{projectId}/datasets');
    expect(spec.paths).toHaveProperty('/v1/projects/{projectId}/evaluations/runs');
    expect(spec.paths).toHaveProperty('/v1/projects/{projectId}/evaluations/compare');
  });
});
