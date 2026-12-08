import {
  AgentService,
  EvaluationService,
  ExperimentService,
  ProjectService,
  TelemetryService,
} from '@evalloom/core';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { InMemoryJobQueue } from './queue/job-queue.js';
import {
  InMemoryAgentRepository,
  InMemoryApiKeyRepository,
  InMemoryEvaluationRepository,
  InMemoryExperimentRepository,
  InMemoryProjectRepository,
  InMemoryTelemetryRepository,
} from './test-support/in-memory-repositories.js';

describe('EvalLoom Async Jobs HTTP API — Functional Suite', () => {
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const app = apps.pop();
      if (app) {
        await app.close();
      }
    }
  });

  it('enqueues an async experiment (202), executes it in background, and enforces project isolation on job polling', async () => {
    const projects = new InMemoryProjectRepository();
    const apiKeys = new InMemoryApiKeyRepository();
    const agents = new InMemoryAgentRepository();
    const telemetry = new InMemoryTelemetryRepository(agents);
    const evaluations = new InMemoryEvaluationRepository();
    const experiments = new InMemoryExperimentRepository(evaluations);

    const evaluationService = new EvaluationService({ projects, telemetry, evaluations });
    const experimentService = new ExperimentService({
      projects,
      evaluations: evaluationService,
      experiments,
      llm: {
        getCatalog: () => [],
        async complete(req) {
          return {
            provider: req.provider,
            model: req.model,
            content: JSON.stringify({ category: 'billing' }),
            toolCalls: [],
            usage: { inputTokens: 60, outputTokens: 15, cachedInputTokens: 0 },
            latencyMs: 50,
            finishReason: 'stop',
          };
        },
      },
    });
    const jobQueue = new InMemoryJobQueue({ evaluationService, experimentService });

    const app = await createApp({
      dependencies: {
        projectService: new ProjectService({ projects, apiKeys }),
        agentService: new AgentService({ projects, agents }),
        telemetryService: new TelemetryService({ agents, telemetry }),
        evaluationService,
        experimentService,
        jobQueue,
        healthCheck: async () => true,
      },
      config: { nodeEnv: 'test', logLevel: 'silent' },
      enableSwagger: true,
      enableRateLimit: false,
    });
    apps.push(app);

    const projA = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Async A', slug: 'async-a' },
      })
    ).json<{ id: string }>();

    const projB = (
      await app.inject({
        method: 'POST',
        url: '/v1/projects',
        payload: { name: 'Async B', slug: 'async-b' },
      })
    ).json<{ id: string }>();

    const dataset = (
      await app.inject({
        method: 'POST',
        url: `/v1/projects/${projA.id}/datasets`,
        payload: { name: 'async-bench', version: '1.0.0' },
      })
    ).json<{ id: string }>();

    await app.inject({
      method: 'POST',
      url: `/v1/projects/${projA.id}/datasets/${dataset.id}/items/import`,
      payload: {
        items: [{ input: { q: 'invoice' }, expectedOutput: { category: 'billing' } }],
      },
    });

    const enqueueRes = await app.inject({
      method: 'POST',
      url: `/v1/projects/${projA.id}/experiments/async`,
      payload: {
        name: 'Queued Local Experiment',
        datasetId: dataset.id,
        evaluators: [{ type: 'exact_match', fieldPath: 'category' }],
        variants: [{ name: 'ollama-fast', provider: 'ollama', model: 'llama3.2' }],
      },
    });
    expect(enqueueRes.statusCode).toBe(202);
    const queued = enqueueRes.json<{ jobId: string; status: string }>();
    expect(queued.status).toBe('queued');

    // Poll until background job finishes
    let finalState: { status: string; resultId: string | null } = {
      status: 'queued',
      resultId: null,
    };
    for (let i = 0; i < 20; i += 1) {
      const pollRes = await app.inject({
        method: 'GET',
        url: `/v1/projects/${projA.id}/jobs/${queued.jobId}`,
      });
      expect(pollRes.statusCode).toBe(200);
      finalState = pollRes.json<{ status: string; resultId: string | null }>();
      if (finalState.status === 'completed' || finalState.status === 'failed') {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 15));
    }

    expect(finalState.status).toBe('completed');
    expect(finalState.resultId).toBeTruthy();

    // Cross-project isolation: Project B must get 404 for Project A's job
    const crossProject = await app.inject({
      method: 'GET',
      url: `/v1/projects/${projB.id}/jobs/${queued.jobId}`,
    });
    expect(crossProject.statusCode).toBe(404);

    // Persisted experiment detail is reachable via returned resultId
    const expDetail = await app.inject({
      method: 'GET',
      url: `/v1/projects/${projA.id}/experiments/${finalState.resultId}`,
    });
    expect(expDetail.statusCode).toBe(200);
    expect(expDetail.json<{ name: string }>().name).toBe('Queued Local Experiment');
  });
});
