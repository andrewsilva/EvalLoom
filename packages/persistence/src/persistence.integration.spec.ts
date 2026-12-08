import {
  EvaluationService,
  ExperimentService,
  ProjectService,
  TelemetryService,
} from '@evalloom/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type DatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import { PgAgentRepository } from './repositories/pg-agent-repository.js';
import { PgApiKeyRepository } from './repositories/pg-api-key-repository.js';
import { PgEvaluationRepository } from './repositories/pg-evaluation-repository.js';
import { PgExperimentRepository } from './repositories/pg-experiment-repository.js';
import { PgProjectRepository } from './repositories/pg-project-repository.js';
import { PgTelemetryRepository } from './repositories/pg-telemetry-repository.js';

const DATABASE_URL = process.env['DATABASE_URL'];
const describeIntegration = DATABASE_URL ? describe : describe.skip;

describeIntegration('PostgreSQL persistence integration', () => {
  let handle: DatabaseHandle;

  beforeAll(async () => {
    handle = createDatabase(DATABASE_URL!);
    await runMigrations(handle.pool);
  });

  afterAll(async () => {
    await handle.close();
  });

  it('enforces project isolation, API key authentication, idempotent ingestion, and metrics aggregation', async () => {
    const projectRepo = new PgProjectRepository(handle.db);
    const apiKeyRepo = new PgApiKeyRepository(handle.db);
    const agentRepo = new PgAgentRepository(handle.db);
    const telemetryRepo = new PgTelemetryRepository(handle.db);

    const projectService = new ProjectService({ projects: projectRepo, apiKeys: apiKeyRepo });
    const telemetryService = new TelemetryService({ agents: agentRepo, telemetry: telemetryRepo });

    const suffix = Date.now().toString(36);
    const projectA = await projectService.createProject({
      name: `Project A ${suffix}`,
      slug: `project-a-${suffix}`,
      captureMode: 'redacted',
    });
    const projectB = await projectService.createProject({
      name: `Project B ${suffix}`,
      slug: `project-b-${suffix}`,
      captureMode: 'metadata_only',
    });

    const keyA = await projectService.createApiKey(projectA.id, { name: 'ingest-key' });
    const authCtx = await projectService.authenticateApiKey(keyA.rawKey);
    expect(authCtx.project.id).toBe(projectA.id);

    const batch = {
      spans: [
        {
          externalTraceId: `trace-${suffix}-1`,
          externalSpanId: 'span-root',
          agentName: 'support-agent',
          agentVersion: '1.0.0',
          name: 'agent.run',
          kind: 'agent' as const,
          status: 'ok' as const,
          startedAt: '2026-12-07T12:00:00.000Z',
          endedAt: '2026-12-07T12:00:01.000Z',
          retryCount: 0,
          attributes: {},
        },
        {
          externalTraceId: `trace-${suffix}-1`,
          externalSpanId: 'span-llm',
          parentSpanId: 'span-root',
          name: 'llm.generate',
          kind: 'llm' as const,
          status: 'ok' as const,
          provider: 'openai',
          model: 'gpt-4o-mini',
          startedAt: '2026-12-07T12:00:00.100Z',
          endedAt: '2026-12-07T12:00:00.600Z',
          retryCount: 0,
          usage: { inputTokens: 1000, outputTokens: 250, cachedInputTokens: 0 },
          attributes: {},
          input: { apiKey: 'should-redact', prompt: 'Hello' },
        },
        {
          externalTraceId: `trace-${suffix}-1`,
          externalSpanId: 'span-tool',
          parentSpanId: 'span-root',
          name: 'tool.lookup_order',
          kind: 'tool' as const,
          status: 'ok' as const,
          startedAt: '2026-12-07T12:00:00.650Z',
          endedAt: '2026-12-07T12:00:00.900Z',
          retryCount: 0,
          attributes: {},
        },
      ],
    };

    // Ingest twice to verify idempotency.
    await telemetryService.ingestBatch(projectA, batch);
    await telemetryService.ingestBatch(projectA, batch);

    const tracesA = await telemetryService.listTraces(projectA.id, { limit: 10, offset: 0 });
    expect(tracesA.total).toBe(1);
    expect(tracesA.items[0]?.spanCount).toBe(3);
    expect(tracesA.items[0]?.totalInputTokens).toBe(1000);

    // Project B must not see Project A's trace.
    const tracesB = await telemetryService.listTraces(projectB.id, { limit: 10, offset: 0 });
    expect(tracesB.total).toBe(0);

    const traceId = tracesA.items[0]!.id;
    const detail = await telemetryService.getTraceDetail(projectA.id, traceId);
    expect(detail.spans).toHaveLength(3);
    const llmSpan = detail.spans.find((s) => s.externalSpanId === 'span-llm');
    expect(llmSpan?.inputPayload).toEqual({ apiKey: '[REDACTED]', prompt: 'Hello' });

    const metrics = await telemetryService.getMetricsOverview(projectA.id, {});
    expect(metrics.totalTraces).toBe(1);
    expect(metrics.successRate).toBe(1);
    expect(metrics.toolSpanCount).toBe(1);
    expect(metrics.toolSuccessRate).toBe(1);
    expect(metrics.byModel).toHaveLength(1);
  });

  it('persists datasets, evaluation runs, atomic baselines, and experiments across migrations 0001 and 0002', async () => {
    const projectRepo = new PgProjectRepository(handle.db);
    const apiKeyRepo = new PgApiKeyRepository(handle.db);
    const telemetryRepo = new PgTelemetryRepository(handle.db);
    const evaluationRepo = new PgEvaluationRepository(handle.db);
    const experimentRepo = new PgExperimentRepository(handle.db);

    const projectService = new ProjectService({ projects: projectRepo, apiKeys: apiKeyRepo });
    const evaluationService = new EvaluationService({
      projects: projectRepo,
      telemetry: telemetryRepo,
      evaluations: evaluationRepo,
    });
    const experimentService = new ExperimentService({
      projects: projectRepo,
      evaluations: evaluationService,
      experiments: experimentRepo,
      llm: {
        getCatalog: () => [],
        async complete(req) {
          return {
            provider: req.provider,
            model: req.model,
            content: JSON.stringify({ category: 'billing', priority: 'high' }),
            toolCalls: [],
            usage: { inputTokens: 120, outputTokens: 24, cachedInputTokens: 0 },
            latencyMs: req.provider === 'ollama' ? 200 : 500,
            finishReason: 'stop',
          };
        },
      },
    });

    const suffix = `${Date.now().toString(36)}-eval`;
    const project = await projectService.createProject({
      name: `Eval PG ${suffix}`,
      slug: `eval-pg-${suffix}`,
      captureMode: 'redacted',
    });

    const dataset = await evaluationService.createDataset(project.id, {
      name: 'pg-golden',
      version: '1.0.0',
      tags: ['ci'],
      metadata: {},
    });

    const items = await evaluationService.importDatasetItems(project.id, dataset.id, {
      jsonl: JSON.stringify({
        input: { subject: 'Duplicate invoice' },
        expectedOutput: { category: 'billing', priority: 'high' },
      }),
    });
    expect(items).toHaveLength(1);

    const exp = await experimentService.runExperiment(project.id, {
      name: 'PG Cloud vs Local',
      datasetId: dataset.id,
      markFirstAsBaseline: true,
      evaluators: [
        { type: 'exact_match', name: 'cat', fieldPath: 'category', caseSensitive: false, trim: true },
      ],
      variants: [
        {
          name: 'openai-v1',
          provider: 'openai',
          model: 'gpt-4o-mini',
          systemPrompt: 'Classify in JSON',
          promptTemplate: '{{input}}',
          temperature: 0.1,
          maxTokens: 128,
        },
        {
          name: 'ollama-v1',
          provider: 'ollama',
          model: 'llama3.2',
          systemPrompt: 'Classify in JSON',
          promptTemplate: '{{input}}',
          temperature: 0.1,
          maxTokens: 128,
        },
      ],
      metadata: {},
    });

    expect(exp.variants).toHaveLength(2);
    expect(exp.highlights.lowestCostVariant).toBe('ollama-v1');

    const runs = await evaluationService.listRuns(project.id, dataset.id);
    expect(runs).toHaveLength(2);
    const baseline = runs.find((r) => r.isBaseline);
    const candidate = runs.find((r) => !r.isBaseline);
    expect(baseline).toBeDefined();
    expect(candidate).toBeDefined();

    const cmp = await evaluationService.compareRuns(project.id, {
      baselineRunId: baseline!.id,
      candidateRunId: candidate!.id,
      maxPassRateDrop: 0.02,
      maxLatencyIncreasePct: 0.25,
      maxCostIncreasePct: 0.25,
    });
    expect(cmp.passed).toBe(true);

    // Atomic baseline switch
    await evaluationService.markBaseline(project.id, candidate!.id);
    const updatedRuns = await evaluationService.listRuns(project.id, dataset.id);
    expect(updatedRuns.filter((r) => r.isBaseline)).toHaveLength(1);
    expect(updatedRuns.find((r) => r.id === candidate!.id)?.isBaseline).toBe(true);
  });
});
