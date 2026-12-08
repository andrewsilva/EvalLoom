import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EVALLOOM_JOBS_QUEUE,
  type AsyncJobPayload,
  type AsyncJobResult,
} from '@evalloom/contracts';
import { EvaluationService, ExperimentService } from '@evalloom/core';
import {
  createDatabase,
  PgEvaluationRepository,
  PgExperimentRepository,
  PgProjectRepository,
  PgTelemetryRepository,
  runMigrations,
} from '@evalloom/persistence';
import { createDefaultProviderRegistry } from '@evalloom/providers';
import { Worker } from 'bullmq';
import { loadWorkerConfig } from './config.js';
import { parseRedisConnection } from './connection.js';
import { createJobProcessor } from './processor.js';

function loadRootEnvFile(): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(currentDir, '..', '..', '..', '.env'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return;
    }
  }
}

async function main(): Promise<void> {
  loadRootEnvFile();
  const config = loadWorkerConfig();
  const dbHandle = createDatabase(config.databaseUrl);

  if (config.runMigrationsOnStart) {
    await runMigrations(dbHandle.pool);
  }

  const projects = new PgProjectRepository(dbHandle.db);
  const telemetry = new PgTelemetryRepository(dbHandle.db);
  const evaluations = new PgEvaluationRepository(dbHandle.db);
  const experiments = new PgExperimentRepository(dbHandle.db);
  const llm = createDefaultProviderRegistry();

  const evaluationService = new EvaluationService({ projects, telemetry, evaluations, llm });
  const experimentService = new ExperimentService({
    projects,
    evaluations: evaluationService,
    experiments,
    llm,
  });

  const processPayload = createJobProcessor({
    evaluationService,
    experimentService,
  });

  const worker = new Worker<AsyncJobPayload, AsyncJobResult>(
    EVALLOOM_JOBS_QUEUE,
    async (job) => processPayload(job.data),
    {
      connection: parseRedisConnection(config.redisUrl),
      concurrency: config.concurrency,
    }
  );

  worker.on('completed', (job, result) => {
    console.log(`[EvalLoom Worker] Job ${job.id} (${job.data.type}) completed: ${result.summary}`);
  });

  worker.on('failed', (job, err) => {
    console.error(
      `[EvalLoom Worker] Job ${job?.id ?? 'unknown'} failed (attempt ${job?.attemptsMade ?? 0}): ${err.message}`
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`[EvalLoom Worker] Received ${signal}, shutting down gracefully...`);
    try {
      await worker.close();
      await dbHandle.close();
      process.exit(0);
    } catch (err) {
      console.error('[EvalLoom Worker] Shutdown error:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  console.log(
    `[EvalLoom Worker] Listening on queue "${EVALLOOM_JOBS_QUEUE}" (concurrency=${config.concurrency})`
  );
}

main().catch((err: unknown) => {
  console.error('[EvalLoom Worker] Fatal startup error:', err);
  process.exit(1);
});
