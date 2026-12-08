import { AgentService, ProjectService, TelemetryService } from '@evalloom/core';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type CreateAppOptions } from './app.js';
import { loadApiConfig } from './config.js';
import {
  InMemoryAgentRepository,
  InMemoryApiKeyRepository,
  InMemoryProjectRepository,
  InMemoryTelemetryRepository,
} from './test-support/in-memory-repositories.js';

interface TestHarness {
  app: FastifyInstance;
  setHealthy: (healthy: boolean) => void;
}

async function buildTestHarness(options?: {
  rateLimitMax?: number;
  enableSwagger?: boolean;
}): Promise<TestHarness> {
  const projects = new InMemoryProjectRepository();
  const apiKeys = new InMemoryApiKeyRepository();
  const agents = new InMemoryAgentRepository();
  const telemetry = new InMemoryTelemetryRepository(agents);

  let healthy = true;

  const appOptions: CreateAppOptions = {
    dependencies: {
      projectService: new ProjectService({ projects, apiKeys }),
      agentService: new AgentService({ projects, agents }),
      telemetryService: new TelemetryService({ agents, telemetry }),
      healthCheck: async () => healthy,
    },
    config: {
      nodeEnv: 'test',
      logLevel: 'silent',
      rateLimitMax: options?.rateLimitMax ?? 500,
      rateLimitTimeWindowMs: 60_000,
    },
    enableSwagger: options?.enableSwagger ?? true,
    enableRateLimit: true,
  };

  const app = await createApp(appOptions);
  return {
    app,
    setHealthy: (value: boolean) => {
      healthy = value;
    },
  };
}

describe('EvalLoom HTTP API — Functional Suite', () => {
  const appsToClose: FastifyInstance[] = [];

  afterEach(async () => {
    while (appsToClose.length > 0) {
      const app = appsToClose.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('serves health, readiness transitions, and valid OpenAPI 3.1 documentation', async () => {
    const { app, setHealthy } = await buildTestHarness();
    appsToClose.push(app);

    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toMatchObject({
      status: 'ok',
      service: 'evalloom-api',
      version: '0.1.0',
    });

    const readyRes = await app.inject({ method: 'GET', url: '/ready' });
    expect(readyRes.statusCode).toBe(200);
    expect(readyRes.json()).toMatchObject({ status: 'ready', database: 'up' });

    setHealthy(false);
    const unreadyRes = await app.inject({ method: 'GET', url: '/ready' });
    expect(unreadyRes.statusCode).toBe(503);
    expect(unreadyRes.json()).toMatchObject({ status: 'unavailable', database: 'down' });

    const openApiRes = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(openApiRes.statusCode).toBe(200);
    const spec = openApiRes.json<{
      openapi: string;
      info: { title: string };
      paths: Record<string, unknown>;
      components: { securitySchemes: Record<string, unknown> };
    }>();
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.title).toBe('EvalLoom API');
    expect(spec.paths).toHaveProperty('/v1/ingest/batch');
    expect(spec.paths).toHaveProperty('/v1/projects');
    expect(spec.paths).toHaveProperty('/v1/traces');
    expect(spec.paths).toHaveProperty('/v1/metrics/overview');
    expect(spec.components.securitySchemes).toHaveProperty('bearerAuth');
    expect(spec.components.securitySchemes).toHaveProperty('apiKeyHeader');
  });

  it('runs the full vertical observability flow: project, API key, agent, redacted ingestion, span tree, and metrics', async () => {
    const { app } = await buildTestHarness();
    appsToClose.push(app);

    // 1. Create project
    const projectRes = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      payload: {
        name: 'Support Triage',
        slug: 'support-triage',
        description: 'Production customer support agent',
        captureMode: 'redacted',
      },
    });
    expect(projectRes.statusCode).toBe(201);
    const project = projectRes.json<{ id: string; slug: string; captureMode: string }>();
    expect(project.slug).toBe('support-triage');
    expect(project.captureMode).toBe('redacted');

    // Duplicate slug -> 409 Conflict
    const dupRes = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      payload: { name: 'Other', slug: 'support-triage' },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json()).toMatchObject({ error: { code: 'CONFLICT' } });

    // 2. Create API key (rawKey returned once; never exposed when listing)
    const keyRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/api-keys`,
      payload: { name: 'sdk-prod' },
    });
    expect(keyRes.statusCode).toBe(201);
    const createdKey = keyRes.json<{ id: string; rawKey: string; keyPrefix: string }>();
    expect(createdKey.rawKey.startsWith('evl_')).toBe(true);

    const listKeysRes = await app.inject({
      method: 'GET',
      url: `/v1/projects/${project.id}/api-keys`,
    });
    expect(listKeysRes.statusCode).toBe(200);
    const keyList = listKeysRes.json<{ items: Array<Record<string, unknown>> }>();
    expect(keyList.items).toHaveLength(1);
    expect(keyList.items[0]).not.toHaveProperty('rawKey');
    expect(keyList.items[0]).not.toHaveProperty('keyHash');

    // 3. Register agent using API key
    const agentRes = await app.inject({
      method: 'POST',
      url: '/v1/agents',
      headers: { authorization: `Bearer ${createdKey.rawKey}` },
      payload: {
        name: 'triage-agent',
        version: '1.0.0',
        framework: 'langgraph',
        defaultModel: 'gpt-4o-mini',
        environment: 'production',
        tags: ['support', 'tier-1'],
      },
    });
    expect(agentRes.statusCode).toBe(201);
    const agent = agentRes.json<{ id: string; name: string }>();

    // 4. Ingest out-of-order spans (child before root) containing PII/secrets + cloud & local models
    const batchPayload = {
      spans: [
        {
          externalTraceId: 'trace-001',
          externalSpanId: 'span-llm-cloud',
          parentSpanId: 'span-root',
          agentName: 'triage-agent',
          agentVersion: '1.0.0',
          name: 'openai.chat.completions',
          kind: 'llm',
          status: 'ok',
          provider: 'openai',
          model: 'gpt-4o-mini',
          startedAt: '2026-12-07T10:00:00.100Z',
          endedAt: '2026-12-07T10:00:00.600Z',
          usage: { inputTokens: 1000, outputTokens: 250, cachedInputTokens: 0 },
          input: {
            prompt: 'Contact alice@example.com using token sk-proj-1234567890abcdefghijklmnop',
            apiKey: 'super-secret-value',
          },
          output: { reply: 'Ticket routed to billing' },
        },
        {
          externalTraceId: 'trace-001',
          externalSpanId: 'span-tool-crm',
          parentSpanId: 'span-root',
          agentName: 'triage-agent',
          agentVersion: '1.0.0',
          name: 'crm.lookup_customer',
          kind: 'tool',
          status: 'error',
          startedAt: '2026-12-07T10:00:00.650Z',
          endedAt: '2026-12-07T10:00:00.900Z',
          sideEffectHint: 'read_only',
          error: {
            name: 'TimeoutError',
            message: 'CRM timed out for alice@example.com',
            retryable: true,
          },
        },
        {
          externalTraceId: 'trace-001',
          externalSpanId: 'span-llm-local',
          parentSpanId: 'span-root',
          agentName: 'triage-agent',
          agentVersion: '1.0.0',
          name: 'ollama.generate',
          kind: 'llm',
          status: 'ok',
          provider: 'ollama',
          model: 'llama3.2',
          startedAt: '2026-12-07T10:00:00.910Z',
          endedAt: '2026-12-07T10:00:01.000Z',
          usage: { inputTokens: 400, outputTokens: 100, cachedInputTokens: 0 },
        },
        {
          externalTraceId: 'trace-001',
          externalSpanId: 'span-root',
          parentSpanId: null,
          agentName: 'triage-agent',
          agentVersion: '1.0.0',
          name: 'triage.run',
          kind: 'agent',
          status: 'ok',
          startedAt: '2026-12-07T10:00:00.000Z',
          endedAt: '2026-12-07T10:00:01.100Z',
          traceMetadata: { ticketId: 'TCK-42' },
        },
      ],
    };

    const ingestRes = await app.inject({
      method: 'POST',
      url: '/v1/ingest/batch',
      headers: { authorization: `Bearer ${createdKey.rawKey}` },
      payload: batchPayload,
    });
    expect(ingestRes.statusCode).toBe(202);
    expect(ingestRes.json()).toEqual({ accepted: 4, rejected: 0, errors: [] });

    // Re-ingest exact same batch to verify idempotency (no double-counting)
    const duplicateIngestRes = await app.inject({
      method: 'POST',
      url: '/v1/ingest/batch',
      headers: { 'x-api-key': createdKey.rawKey },
      payload: batchPayload,
    });
    expect(duplicateIngestRes.statusCode).toBe(202);

    // 5. List traces via API key and via project route
    const listTracesRes = await app.inject({
      method: 'GET',
      url: '/v1/traces?status=error&limit=10&offset=0',
      headers: { authorization: `Bearer ${createdKey.rawKey}` },
    });
    expect(listTracesRes.statusCode).toBe(200);
    const traceList = listTracesRes.json<{
      items: Array<{
        id: string;
        name: string;
        status: string;
        spanCount: number;
        totalInputTokens: number;
        totalOutputTokens: number;
        estimatedCostUsd: number;
        agentId: string;
      }>;
      total: number;
    }>();
    expect(traceList.total).toBe(1);
    expect(traceList.items[0]).toMatchObject({
      name: 'triage.run',
      status: 'error',
      spanCount: 4,
      totalInputTokens: 1400,
      totalOutputTokens: 350,
      agentId: agent.id,
    });
    expect(traceList.items[0]?.estimatedCostUsd).toBeGreaterThan(0);

    const traceId = traceList.items[0]!.id;

    // 6. Inspect trace detail: hierarchical spanTree + edge/server privacy redaction + local $0 pricing
    const detailRes = await app.inject({
      method: 'GET',
      url: `/v1/projects/${project.id}/traces/${traceId}`,
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json<{
      spans: Array<{
        externalSpanId: string;
        provider: string | null;
        estimatedCostUsd: number;
        inputPayload: Record<string, unknown> | null;
        errorDetails: { message: string } | null;
      }>;
      spanTree: Array<{
        externalSpanId: string;
        children: Array<{ externalSpanId: string }>;
      }>;
    }>();

    // Hierarchical tree rebuilt deterministically despite out-of-order ingestion
    expect(detail.spanTree).toHaveLength(1);
    expect(detail.spanTree[0]?.externalSpanId).toBe('span-root');
    expect(detail.spanTree[0]?.children.map((c) => c.externalSpanId)).toEqual([
      'span-llm-cloud',
      'span-tool-crm',
      'span-llm-local',
    ]);

    // Verify PII & secrets were redacted by @evalloom/core
    const cloudSpan = detail.spans.find((s) => s.externalSpanId === 'span-llm-cloud');
    expect(cloudSpan?.inputPayload).toBeTruthy();
    expect(cloudSpan?.inputPayload?.apiKey).toBe('[REDACTED]');
    expect(String(cloudSpan?.inputPayload?.prompt)).not.toContain('alice@example.com');
    expect(String(cloudSpan?.inputPayload?.prompt)).not.toContain('sk-proj-');

    const toolSpan = detail.spans.find((s) => s.externalSpanId === 'span-tool-crm');
    expect(toolSpan?.errorDetails?.message).not.toContain('alice@example.com');

    // Verify local Ollama model has zero cost
    const localSpan = detail.spans.find((s) => s.externalSpanId === 'span-llm-local');
    expect(localSpan?.estimatedCostUsd).toBe(0);

    // 7. Metrics overview reflects real aggregated spans, models, agents, and tool failure rate
    const metricsRes = await app.inject({
      method: 'GET',
      url: `/v1/projects/${project.id}/metrics/overview`,
    });
    expect(metricsRes.statusCode).toBe(200);
    const metrics = metricsRes.json<{
      totalTraces: number;
      errorTraces: number;
      toolSpanCount: number;
      toolSuccessRate: number;
      p50DurationMs: number;
      byModel: Array<{ provider: string; model: string; estimatedCostUsd: number }>;
      byAgent: Array<{ agentName: string; traceCount: number }>;
    }>();

    expect(metrics.totalTraces).toBe(1);
    expect(metrics.errorTraces).toBe(1);
    expect(metrics.toolSpanCount).toBe(1);
    expect(metrics.toolSuccessRate).toBe(0);
    expect(metrics.p50DurationMs).toBe(1100);
    expect(metrics.byModel).toHaveLength(2);
    expect(metrics.byModel.find((m) => m.provider === 'ollama')?.estimatedCostUsd).toBe(0);
    expect(metrics.byAgent).toEqual([
      expect.objectContaining({ agentName: 'triage-agent', traceCount: 1 }),
    ]);
  });

  it('enforces API key authentication, revocation, cross-project isolation, and metadata_only privacy', async () => {
    const { app } = await buildTestHarness();
    appsToClose.push(app);

    // Reject missing or invalid credentials
    const noAuthRes = await app.inject({ method: 'GET', url: '/v1/traces' });
    expect(noAuthRes.statusCode).toBe(401);

    const badAuthRes = await app.inject({
      method: 'GET',
      url: '/v1/traces',
      headers: { authorization: 'Bearer evl_invalid_key_0000000000000000' },
    });
    expect(badAuthRes.statusCode).toBe(401);

    // Create two isolated projects (Project A uses metadata_only)
    const projA = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Project A', slug: 'project-a', captureMode: 'metadata_only' },
      })
    ).json<{ id: string }>();

    const projB = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Project B', slug: 'project-b', captureMode: 'redacted' },
      })
    ).json<{ id: string }>();

    const keyA = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${projA.id}/api-keys`,
        payload: { name: 'key-a' },
      })
    ).json<{ id: string; rawKey: string }>();

    const keyB = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${projB.id}/api-keys`,
        payload: { name: 'key-b' },
      })
    ).json<{ id: string; rawKey: string }>();

    // Ingest into Project A with sensitive payloads
    const ingestA = await app.inject({
      method: 'POST',
      url: '/v1/ingest/batch',
      headers: { authorization: `Bearer ${keyA.rawKey}` },
      payload: {
        spans: [
          {
            externalTraceId: 'isolated-trace-a',
            externalSpanId: 'span-a-1',
            name: 'secret-op',
            kind: 'llm',
            startedAt: '2026-12-07T11:00:00.000Z',
            endedAt: '2026-12-07T11:00:00.200Z',
            input: { prompt: 'Never persist this in metadata_only mode' },
            output: { completion: 'Also never persist this' },
          },
        ],
      },
    });
    expect(ingestA.statusCode).toBe(202);

    const tracesA = (
      await app.inject({
        method: 'GET',
        url: '/v1/traces',
        headers: { authorization: `Bearer ${keyA.rawKey}` },
      })
    ).json<{ items: Array<{ id: string }> }>();
    expect(tracesA.items).toHaveLength(1);
    const traceAId = tracesA.items[0]!.id;

    // Verify metadata_only stripped payloads completely
    const detailA = (
      await app.inject({
        method: 'GET',
        url: `/v1/traces/${traceAId}`,
        headers: { authorization: `Bearer ${keyA.rawKey}` },
      })
    ).json<{ spans: Array<{ inputPayload: unknown; outputPayload: unknown }> }>();
    expect(detailA.spans[0]?.inputPayload).toBeNull();
    expect(detailA.spans[0]?.outputPayload).toBeNull();

    // Project B must NOT see Project A's traces
    const tracesB = (
      await app.inject({
        method: 'GET',
        url: '/v1/traces',
        headers: { authorization: `Bearer ${keyB.rawKey}` },
      })
    ).json<{ items: unknown[]; total: number }>();
    expect(tracesB.total).toBe(0);

    const crossProjectLookup = await app.inject({
      method: 'GET',
      url: `/v1/traces/${traceAId}`,
      headers: { authorization: `Bearer ${keyB.rawKey}` },
    });
    expect(crossProjectLookup.statusCode).toBe(404);

    // Revoking keyA immediately blocks further requests
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/v1/projects/${projA.id}/api-keys/${keyA.id}`,
    });
    expect(revokeRes.statusCode).toBe(204);

    const afterRevokeRes = await app.inject({
      method: 'GET',
      url: '/v1/traces',
      headers: { authorization: `Bearer ${keyA.rawKey}` },
    });
    expect(afterRevokeRes.statusCode).toBe(401);
  });

  it('returns structured 400 validation errors, 404 for unknown routes, and 429 on rate limit', async () => {
    const { app } = await buildTestHarness({ rateLimitMax: 10, enableSwagger: false });
    appsToClose.push(app);

    // Invalid project slug & short name -> 400 VALIDATION_ERROR with details
    const invalidProject = await app.inject({
      method: 'POST',
      url: '/v1/projects',
      payload: { name: 'A', slug: 'INVALID SLUG!' },
    });
    expect(invalidProject.statusCode).toBe(400);
    const validationBody = invalidProject.json<{
      error: { code: string; details?: Array<{ path: string; message: string }> };
    }>();
    expect(validationBody.error.code).toBe('VALIDATION_ERROR');
    expect(validationBody.error.details?.length).toBeGreaterThan(0);

    // Invalid UUID param -> 400
    const invalidUuid = await app.inject({
      method: 'GET',
      url: '/v1/projects/not-a-uuid',
    });
    expect(invalidUuid.statusCode).toBe(400);

    // Invalid batch span (endedAt < startedAt) -> 400 VALIDATION_ERROR
    const proj = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Validation Check', slug: 'validation-check' },
      })
    ).json<{ id: string }>();
    const key = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${proj.id}/api-keys`,
        payload: { name: 'check-key' },
      })
    ).json<{ rawKey: string }>();

    const badTimestamps = await app.inject({
      method: 'POST',
      url: '/v1/ingest/batch',
      headers: { authorization: `Bearer ${key.rawKey}` },
      payload: {
        spans: [
          {
            externalTraceId: 't-bad',
            externalSpanId: 's-bad',
            name: 'broken-clock',
            startedAt: '2026-12-07T12:00:05.000Z',
            endedAt: '2026-12-07T12:00:01.000Z',
          },
        ],
      },
    });
    expect(badTimestamps.statusCode).toBe(400);
    expect(badTimestamps.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    // Unknown route -> 404
    const notFound = await app.inject({
      method: 'GET',
      url: '/v1/does-not-exist',
    });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });

    // Dedicated low-threshold instance to verify 429 rate limiting deterministically
    const { app: rateLimitedApp } = await buildTestHarness({
      rateLimitMax: 2,
      enableSwagger: false,
    });
    appsToClose.push(rateLimitedApp);

    expect((await rateLimitedApp.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    expect((await rateLimitedApp.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);

    const limited = await rateLimitedApp.inject({ method: 'GET', url: '/health' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: { code: 'RATE_LIMIT_EXCEEDED' } });
  });

  it('accepts already-parsed loadApiConfig() output in createApp without schema errors', async () => {
    const parsedConfig = loadApiConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      RUN_MIGRATIONS_ON_START: 'false',
    });

    const projects = new InMemoryProjectRepository();
    const apiKeys = new InMemoryApiKeyRepository();
    const agents = new InMemoryAgentRepository();
    const telemetry = new InMemoryTelemetryRepository(agents);

    const app = await createApp({
      dependencies: {
        projectService: new ProjectService({ projects, apiKeys }),
        agentService: new AgentService({ projects, agents }),
        telemetryService: new TelemetryService({ agents, telemetry }),
        healthCheck: async () => true,
      },
      config: parsedConfig,
      enableSwagger: false,
      enableRateLimit: false,
    });
    appsToClose.push(app);

    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
  });
});
