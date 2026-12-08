import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  AgentService,
  EvaluationService,
  ExperimentService,
  ProjectService,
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
  InMemoryExperimentRepository,
  InMemoryProjectRepository,
  InMemoryTelemetryRepository,
} from './test-support/in-memory-repositories.js';

describe('EvalLoom Experiment Runner & Provider Catalog HTTP API — Functional Suite', () => {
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

  it('executes a real cloud-vs-local multi-variant experiment through @evalloom/providers and persists linked evaluation runs', async () => {
    // Real loopback HTTP server responding to both OpenAI /v1/chat/completions and Ollama /api/chat
    const providerServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json');

        if (req.url?.endsWith('/chat/completions')) {
          res.end(
            JSON.stringify({
              model: body.model,
              choices: [
                {
                  finish_reason: 'stop',
                  message: { content: '{"category":"billing","priority":"high"}' },
                },
              ],
              usage: { prompt_tokens: 150, completion_tokens: 30 },
            })
          );
          return;
        }

        if (req.url?.endsWith('/api/chat')) {
          res.end(
            JSON.stringify({
              model: body.model,
              done_reason: 'stop',
              message: { content: '{"category":"billing","priority":"high"}' },
              prompt_eval_count: 140,
              eval_count: 25,
            })
          );
          return;
        }

        res.statusCode = 404;
        res.end('{}');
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
    const experiments = new InMemoryExperimentRepository(evaluations);

    const evaluationService = new EvaluationService({ projects, telemetry, evaluations });
    const registry = createDefaultProviderRegistry({
      OPENAI_API_KEY: 'sk-test-key',
      OPENAI_BASE_URL: `${baseUrl}/v1`,
      OLLAMA_BASE_URL: baseUrl,
    });

    const app = await createApp({
      dependencies: {
        projectService: new ProjectService({ projects, apiKeys }),
        agentService: new AgentService({ projects, agents }),
        telemetryService: new TelemetryService({ agents, telemetry }),
        evaluationService,
        experimentService: new ExperimentService({
          projects,
          evaluations: evaluationService,
          experiments,
          llm: registry,
        }),
        healthCheck: async () => true,
      },
      config: { nodeEnv: 'test', logLevel: 'silent' },
      enableSwagger: true,
      enableRateLimit: false,
    });
    apps.push(app);

    // 1. Check /v1/providers catalog never leaks secrets
    const providersRes = await app.inject({ method: 'GET', url: '/v1/providers' });
    expect(providersRes.statusCode).toBe(200);
    expect(providersRes.body).not.toContain('sk-test-key');
    const providers = providersRes.json<{
      items: Array<{ provider: string; configured: boolean; isLocal: boolean }>;
    }>();
    expect(providers.items.find((p) => p.provider === 'openai')?.configured).toBe(true);
    expect(providers.items.find((p) => p.provider === 'ollama')?.isLocal).toBe(true);

    // 2. Create project + dataset with 1 item
    const project = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Exp Lab', slug: 'exp-lab' },
      })
    ).json<{ id: string }>();

    const dataset = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${project.id}/datasets`,
        payload: { name: 'billing-bench', version: '1.0.0' },
      })
    ).json<{ id: string }>();

    await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/datasets/${dataset.id}/items/import`,
      payload: {
        items: [
          {
            input: { ticket: 'Duplicate invoice' },
            expectedOutput: { category: 'billing', priority: 'high' },
          },
        ],
      },
    });

    // 3. Execute multi-variant experiment comparing OpenAI vs Local Ollama
    const expRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${project.id}/experiments`,
      payload: {
        name: 'Cloud vs Local Billing',
        datasetId: dataset.id,
        evaluators: [
          { type: 'exact_match', name: 'category-match', fieldPath: 'category' },
          {
            type: 'json_schema',
            name: 'valid-json',
            requiredFields: ['category', 'priority'],
            fieldTypes: { category: 'string', priority: 'string' },
          },
        ],
        variants: [
          { name: 'cloud-openai', provider: 'openai', model: 'gpt-4o-mini' },
          { name: 'local-ollama', provider: 'ollama', model: 'llama3.2' },
        ],
      },
    });
    expect(expRes.statusCode).toBe(201);
    const detail = expRes.json<{
      id: string;
      highlights: { lowestCostVariant: string; bestQualityVariant: string };
      variants: Array<{
        variantName: string;
        passRate: number;
        totalEstimatedCostUsd: number;
        evaluationRunId: string;
      }>;
    }>();

    expect(detail.variants).toHaveLength(2);
    expect(detail.variants[0]?.passRate).toBe(1);
    expect(detail.variants[0]?.totalEstimatedCostUsd).toBeGreaterThan(0);
    expect(detail.variants[1]?.passRate).toBe(1);
    expect(detail.variants[1]?.totalEstimatedCostUsd).toBe(0);
    expect(detail.highlights.lowestCostVariant).toBe('local-ollama');

    // Linked evaluation runs were automatically created
    const runsRes = await app.inject({
      method: 'GET',
      url: `/v1/projects/${project.id}/evaluations/runs`,
    });
    expect(runsRes.json<{ items: unknown[] }>().items).toHaveLength(2);

    // Fetch experiment detail & list
    const listRes = await app.inject({
      method: 'GET',
      url: `/v1/projects/${project.id}/experiments`,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json<{ items: unknown[] }>().items).toHaveLength(1);
  });
});
