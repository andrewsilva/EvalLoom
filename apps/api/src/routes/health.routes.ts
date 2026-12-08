import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { HealthResponseSchema, ReadinessResponseSchema } from '../schemas/http.js';

export interface HealthRoutesOptions {
  version: string;
  healthCheck: () => Promise<boolean>;
}

export function registerHealthRoutes(app: FastifyInstance, options: HealthRoutesOptions): void {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/health',
    {
      schema: {
        tags: ['Health'],
        summary: 'Liveness probe',
        response: {
          200: HealthResponseSchema,
        },
      },
    },
    async () => ({
      status: 'ok' as const,
      service: 'evalloom-api' as const,
      version: options.version,
      timestamp: new Date().toISOString(),
    })
  );

  typedApp.get(
    '/ready',
    {
      schema: {
        tags: ['Health'],
        summary: 'Readiness probe checking database connectivity',
        response: {
          200: ReadinessResponseSchema,
          503: ReadinessResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const databaseUp = await options.healthCheck();
      const timestamp = new Date().toISOString();

      if (!databaseUp) {
        return reply.status(503).send({
          status: 'unavailable',
          database: 'down',
          timestamp,
        });
      }

      return reply.status(200).send({
        status: 'ready',
        database: 'up',
        timestamp,
      });
    }
  );
}
