import { ProjectService, TelemetryService } from '@evalloom/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, type DatabaseHandle } from './client.js';
import { runMigrations } from './migrate.js';
import { PgAgentRepository } from './repositories/pg-agent-repository.js';
import { PgApiKeyRepository } from './repositories/pg-api-key-repository.js';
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
});
