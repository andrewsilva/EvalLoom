import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  AgentService,
  EvaluationService,
  ProjectService,
  ReplayService,
  TelemetryService,
} from '@evalloom/core';
import { createDefaultProviderRegistry } from '@evalloom/providers';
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

describe('EvalLoom Deterministic Replay & LLM-as-a-Judge HTTP API — Functional Suite', () => {
  const apps: FastifyInstance[] = [];
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        await app.close();
      }
    }
    while (servers.length > 0) {
      const server = servers.pop();
      if (server) {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve()))
        );
      }
    }
  });

  it('replays a captured trace safely on local Ollama with mutating tool side effects blocked and supports llm_judge', async () => {
    const providerServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const body = raw ? (JSON.parse(raw) as { messages?: Array<{ content: string }> }) : {};
        const promptText = (body.messages ?? []).map((m) => m.content).join(' ');

        res.statusCode = 200;
        res.setHeader('content-type', 'application/json');

        if (promptText.includes('impartial AI evaluation judge')) {
          res.end(
            JSON.stringify({
              model: 'llama3.2',
              done_reason: 'stop',
              message: {
                content: JSON.stringify({
                  score: 0.95,
                  passed: true,
                  reason: 'Correctly identified billing issue and prioritized high',
                }),
              },
              prompt_eval_count: 110,
              eval_count: 25,
            })
          );
          return;
        }

        res.end(
          JSON.stringify({
            model: 'llama3.2',
            done_reason: 'stop',
            message: {
              content: JSON.stringify({ category: 'billing', priority: 'high' }),
            },
            prompt_eval_count: 150,
            eval_count: 30,
          })
        );
      });
    });

    await new Promise<void>((resolve) => providerServer.listen(0, '127.0.0.1', () => resolve()));
    servers.push(providerServer);
    const port = (providerServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const projects = new InMemoryProjectRepository();
    const apiKeys = new InMemoryApiKeyRepository();
    const agents = new InMemoryAgentRepository();
    const telemetry = new InMemoryTelemetryRepository(agents);
    const evaluations = new InMemoryEvaluationRepository();

    const llm = createDefaultProviderRegistry({ OLLAMA_BASE_URL: baseUrl });

    const app = await createApp({
      dependencies: {
        projectService: new ProjectService({ projects, apiKeys }),
        agentService: new AgentService({ projects, agents }),
        telemetryService: new TelemetryService({ agents, telemetry }),
        evaluationService: new EvaluationService({ projects, telemetry, evaluations, llm }),
        replayService: new ReplayService({ projects, telemetry, llm }),
        healthCheck: async () => true,
      },
      config: { nodeEnv: 'test', logLevel: 'silent' },
      enableSwagger: true,
      enableRateLimit: false,
    });
    apps.push(app);

    // 1. Create project, API key, and ingest a cloud OpenAI trace with a mutating tool
    const project = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Replay Lab', slug: 'replay-lab' },
      })
    ).json<{ id: string }>();

    const key = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${project.id}/api-keys`,
        payload: { name: 'replay-key' },
      })
    ).json<{ rawKey: string }>();

    await app.inject({
      method: 'POST',
      url: '/v1/ingest/batch',
      headers: { authorization: `Bearer ${key.rawKey}` },
      payload: {
        spans: [
          {
            externalTraceId: 'trace-replay-1',
            externalSpanId: 'root-1',
            parentSpanId: null,
            name: 'triage.run',
            kind: 'agent',
            startedAt: '2026-12-08T10:00:00.000Z',
            endedAt: '2026-12-08T10:00:01.000Z',
          },
          {
            externalTraceId: 'trace-replay-1',
            externalSpanId: 'llm-1',
            parentSpanId: 'root-1',
            name: 'openai.classify',
            kind: 'llm',
            provider: 'openai',
            model: 'gpt-4o-mini',
            startedAt: '2026-12-08T10:00:00.100Z',
            endedAt: '2026-12-08T10:00:00.700Z',
            usage: { inputTokens: 800, outputTokens: 200, cachedInputTokens: 0 },
            input: { subject: 'Duplicate invoice' },
            output: { category: 'billing', priority: 'medium' },
          },
          {
            externalTraceId: 'trace-replay-1',
            externalSpanId: 'tool-mutating',
            parentSpanId: 'root-1',
            name: 'stripe.issue_credit',
            kind: 'tool',
            sideEffectHint: 'mutating',
            startedAt: '2026-12-08T10:00:00.750Z',
            endedAt: '2026-12-08T10:00:00.950Z',
            input: { amountUsd: 49 },
            output: { creditId: 'cred_123' },
          },
        ],
      },
    });

    const traces = (
      await app.inject({ method: 'GET', url: `/v1/projects/${project.id}/traces` })
    ).json<{ items: Array<{ id: string }> }>();
    const traceId = traces.items[0]!.id;

    // 2. Replay the OpenAI trace on local Ollama -> mutating tool must be simulated & cost reduced to $0
    const replayRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/traces/${traceId}/replay`,
      payload: {
        provider: 'ollama',
        model: 'llama3.2',
      },
    });
    expect(replayRes.statusCode).toBe(200);
    const replay = replayRes.json<{
      sideEffectsBlocked: number;
      replayCostUsd: number;
      costDeltaUsd: number;
      simulatedTools: Array<{ toolName: string; sideEffectHint: string }>;
      llmSteps: Array<{ outputChanged: boolean; replayProvider: string }>;
    }>();

    expect(replay.sideEffectsBlocked).toBe(1);
    expect(replay.simulatedTools[0]).toMatchObject({
      toolName: 'stripe.issue_credit',
      sideEffectHint: 'mutating',
    });
    expect(replay.replayCostUsd).toBe(0);
    expect(replay.costDeltaUsd).toBeLessThan(0);
    expect(replay.llmSteps[0]?.replayProvider).toBe('ollama');
    expect(replay.llmSteps[0]?.outputChanged).toBe(true);

    // 3. Also verify llm_judge evaluator through /v1/projects/:id/evaluations/runs
    const dataset = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${project.id}/datasets`,
        payload: { name: 'judge-suite', version: '1.0.0' },
      })
    ).json<{ id: string }>();

    const items = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${project.id}/datasets/${dataset.id}/items/import`,
        payload: {
          items: [
            {
              input: { subject: 'Duplicate invoice' },
              expectedOutput: { category: 'billing', priority: 'high' },
            },
          ],
        },
      })
    ).json<{ items: Array<{ id: string }> }>();

    const runRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/evaluations/runs`,
      payload: {
        datasetId: dataset.id,
        name: 'llm-judge-check',
        evaluators: [
          {
            type: 'llm_judge',
            name: 'local-judge',
            provider: 'ollama',
            model: 'llama3.2',
            rubric: 'Verify billing classification accuracy and priority.',
            passThreshold: 0.8,
          },
        ],
        observations: [
          {
            datasetItemId: items.items[0]!.id,
            actualOutput: { category: 'billing', priority: 'high' },
            durationMs: 250,
            estimatedCostUsd: 0,
          },
        ],
      },
    });
    expect(runRes.statusCode).toBe(201);
    const run = runRes.json<{
      passRate: number;
      avgScore: number;
      results: Array<{ evaluatorType: string; passed: boolean; score: number }>;
    }>();
    expect(run.passRate).toBe(1);
    expect(run.avgScore).toBe(0.95);
    expect(run.results[0]?.evaluatorType).toBe('llm_judge');
  });
});
