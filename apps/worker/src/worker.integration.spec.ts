import type { AsyncJobPayload, AsyncJobResult } from '@evalloom/contracts';
import { EvaluationService, ExperimentService, ProjectService } from '@evalloom/core';
import {
  createDatabase,
  PgApiKeyRepository,
  PgEvaluationRepository,
  PgExperimentRepository,
  PgProjectRepository,
  PgTelemetryRepository,
  runMigrations,
  type DatabaseHandle,
} from '@evalloom/persistence';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseRedisConnection } from './connection.js';
import { createJobProcessor } from './processor.js';

const DATABASE_URL = process.env['DATABASE_URL'];
const REDIS_URL = process.env['REDIS_URL'];
const describeIntegration = DATABASE_URL && REDIS_URL ? describe : describe.skip;

describeIntegration('BullMQ + Valkey 8 + PostgreSQL 18 live worker integration', () => {
  let dbHandle: DatabaseHandle;

  beforeAll(async () => {
    dbHandle = createDatabase(DATABASE_URL!);
    await runMigrations(dbHandle.pool);
  });

  afterAll(async () => {
    await dbHandle.close();
  });

  it('enqueues a job into Valkey 8, processes it in BullMQ worker, and persists results in PostgreSQL 18', async () => {
    const projects = new PgProjectRepository(dbHandle.db);
    const apiKeys = new PgApiKeyRepository(dbHandle.db);
    const telemetry = new PgTelemetryRepository(dbHandle.db);
    const evaluations = new PgEvaluationRepository(dbHandle.db);
    const experiments = new PgExperimentRepository(dbHandle.db);

    const projectService = new ProjectService({ projects, apiKeys });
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
            usage: { inputTokens: 90, outputTokens: 20, cachedInputTokens: 0 },
            latencyMs: 110,
            finishReason: 'stop',
          };
        },
      },
    });

    const suffix = Date.now().toString(36);
    const project = await projectService.createProject({
      name: `Worker PG Valkey ${suffix}`,
      slug: `worker-pg-valkey-${suffix}`,
      captureMode: 'redacted',
    });

    const dataset = await evaluationService.createDataset(project.id, {
      name: `valkey-ds-${suffix}`,
      version: '1.0.0',
      tags: ['integration'],
      metadata: {},
    });

    const items = await evaluationService.importDatasetItems(project.id, dataset.id, {
      items: [
        {
          input: { ticket: 'Duplicate invoice' },
          expectedOutput: { category: 'billing' },
          expectedToolCalls: [],
          tags: [],
          metadata: {},
        },
      ],
    });

    const queueName = `evalloom-int-${suffix}`;
    const connection = parseRedisConnection(REDIS_URL!);

    const queue = new Queue<AsyncJobPayload, AsyncJobResult>(queueName, { connection });
    const queueEvents = new QueueEvents(queueName, { connection });
    const processJob = createJobProcessor({ evaluationService, experimentService });
    const worker = new Worker<AsyncJobPayload, AsyncJobResult>(
      queueName,
      async (job) => processJob(job.data),
      { connection, concurrency: 1 }
    );

    try {
      await queueEvents.waitUntilReady();
      await worker.waitUntilReady();

      const job = await queue.add('run_evaluation', {
        type: 'run_evaluation',
        projectId: project.id,
        input: {
          datasetId: dataset.id,
          name: `valkey-run-${suffix}`,
          evaluators: [
            {
              type: 'exact_match',
              name: 'cat',
              fieldPath: 'category',
              caseSensitive: false,
              trim: true,
            },
          ],
          observations: [
            {
              datasetItemId: items[0]!.id,
              actualOutput: { category: 'billing' },
              toolCalls: [],
              durationMs: 180,
              estimatedCostUsd: 0,
            },
          ],
          markAsBaseline: true,
          metadata: { via: 'valkey-integration-test' },
        },
      });

      const result = await job.waitUntilFinished(queueEvents, 15_000);
      expect(result.resultId).toBeTruthy();
      expect(result.summary).toContain('100.0% pass rate');

      // Read back from PostgreSQL 18 to confirm real durable persistence
      const persisted = await evaluationService.getRunDetail(project.id, result.resultId);
      expect(persisted.name).toBe(`valkey-run-${suffix}`);
      expect(persisted.isBaseline).toBe(true);
      expect(persisted.results).toHaveLength(1);
      expect(persisted.results[0]?.passed).toBe(true);
    } finally {
      await worker.close();
      await queueEvents.close();
      await queue.obliterate({ force: true }).catch(() => undefined);
      await queue.close();
    }
  });
});
