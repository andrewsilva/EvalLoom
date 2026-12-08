import { z } from 'zod';

export const WorkerConfigSchema = z.object({
  databaseUrl: z.string().trim().min(1),
  redisUrl: z.string().trim().min(1).default('redis://localhost:6379'),
  concurrency: z.coerce.number().int().min(1).max(64).default(4),
  runMigrationsOnStart: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .default(false)
    .transform((v) => v === true || v === 'true' || v === '1'),
});

export type WorkerConfig = z.infer<typeof WorkerConfigSchema>;

export function loadWorkerConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  return WorkerConfigSchema.parse({
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    concurrency: env.WORKER_CONCURRENCY,
    runMigrationsOnStart: env.RUN_MIGRATIONS_ON_START,
  });
}
