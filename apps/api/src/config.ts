import { z } from 'zod';

const BooleanLikeSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .default(false)
  .transform((value) => value === true || value === 'true' || value === '1');

export const ApiConfigSchema = z.object({
  nodeEnv: z.enum(['development', 'test', 'production']).default('development'),
  host: z.string().trim().min(1).default('0.0.0.0'),
  port: z.coerce.number().int().min(0).max(65535).default(3100),
  databaseUrl: z.string().trim().min(1).optional(),
  redisUrl: z.string().trim().min(1).optional(),
  corsOrigins: z.string().default('http://localhost:4200,http://127.0.0.1:4200'),
  rateLimitMax: z.coerce.number().int().min(1).default(300),
  rateLimitTimeWindowMs: z.coerce.number().int().min(1000).default(60_000),
  logLevel: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  runMigrationsOnStart: BooleanLikeSchema,
  bodyLimitBytes: z.coerce
    .number()
    .int()
    .min(1024)
    .default(2 * 1024 * 1024),
});

export type ApiConfig = z.infer<typeof ApiConfigSchema>;

export function loadApiConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  return ApiConfigSchema.parse({
    nodeEnv: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    corsOrigins: env.CORS_ORIGINS,
    rateLimitMax: env.RATE_LIMIT_MAX,
    rateLimitTimeWindowMs: env.RATE_LIMIT_TIME_WINDOW_MS,
    logLevel: env.LOG_LEVEL,
    runMigrationsOnStart: env.RUN_MIGRATIONS_ON_START,
    bodyLimitBytes: env.BODY_LIMIT_BYTES,
  });
}

export function parseCorsOrigins(raw: string): boolean | string[] {
  const trimmed = raw.trim();
  if (trimmed === '*' || trimmed === '') {
    return trimmed === '*';
  }
  return trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
