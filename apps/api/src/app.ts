import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import { ApiConfigSchema, parseCorsOrigins, type ApiConfig } from './config.js';
import type { AppDependencies } from './container.js';
import { createApiKeyAuthPreHandler } from './plugins/auth.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerAgentRoutes } from './routes/agents.routes.js';
import { registerEvaluationRoutes } from './routes/evaluations.routes.js';
import { registerExperimentRoutes } from './routes/experiments.routes.js';
import { registerHealthRoutes } from './routes/health.routes.js';
import { registerJobRoutes } from './routes/jobs.routes.js';
import { registerProjectRoutes } from './routes/projects.routes.js';
import { registerTelemetryRoutes } from './routes/telemetry.routes.js';

export const API_VERSION = '0.1.0';

export interface CreateAppOptions {
  dependencies: AppDependencies;
  config?: Partial<ApiConfig>;
  enableSwagger?: boolean;
  enableRateLimit?: boolean;
}

export async function createApp(options: CreateAppOptions): Promise<FastifyInstance> {
  const config = ApiConfigSchema.parse({
    ...options.config,
  });

  const app = Fastify({
    bodyLimit: config.bodyLimitBytes,
    logger:
      config.logLevel === 'silent'
        ? false
        : {
            level: config.logLevel,
            redact: ['req.headers.authorization', 'req.headers["x-api-key"]', 'req.headers.cookie'],
          },
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: parseCorsOrigins(config.corsOrigins),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  if (options.enableRateLimit !== false) {
    await app.register(rateLimit, {
      max: config.rateLimitMax,
      timeWindow: config.rateLimitTimeWindowMs,
    });
  }

  if (options.enableSwagger !== false) {
    await app.register(swagger, {
      openapi: {
        openapi: '3.1.0',
        info: {
          title: 'EvalLoom API',
          description:
            'Open-source evaluation, observability, and experimentation API for AI agents.',
          version: API_VERSION,
        },
        components: {
          securitySchemes: {
            bearerAuth: {
              type: 'http',
              scheme: 'bearer',
              bearerFormat: 'API Key',
            },
            apiKeyHeader: {
              type: 'apiKey',
              in: 'header',
              name: 'x-api-key',
            },
          },
        },
      },
      transform: jsonSchemaTransform,
    });

    await app.register(swaggerUi, {
      routePrefix: '/docs',
      uiConfig: {
        docExpansion: 'list',
        deepLinking: false,
      },
    });
  }

  registerErrorHandler(app);

  const requireApiKey = createApiKeyAuthPreHandler(options.dependencies.projectService);

  registerHealthRoutes(app, {
    version: API_VERSION,
    healthCheck: options.dependencies.healthCheck,
  });
  registerProjectRoutes(app, options.dependencies.projectService);
  registerAgentRoutes(app, options.dependencies.agentService, requireApiKey);
  registerTelemetryRoutes(app, {
    projectService: options.dependencies.projectService,
    telemetryService: options.dependencies.telemetryService,
    replayService: options.dependencies.replayService,
    requireApiKey,
  });
  if (options.dependencies.evaluationService) {
    registerEvaluationRoutes(app, options.dependencies.evaluationService);
  }
  if (options.dependencies.experimentService) {
    registerExperimentRoutes(app, options.dependencies.experimentService);
  }
  if (options.dependencies.jobQueue) {
    registerJobRoutes(app, {
      projectService: options.dependencies.projectService,
      jobQueue: options.dependencies.jobQueue,
    });
  }

  if (options.dependencies.close) {
    const closeDeps = options.dependencies.close;
    app.addHook('onClose', async () => {
      await closeDeps();
    });
  }

  return app;
}
