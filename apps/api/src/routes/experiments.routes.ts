import { CreateExperimentInputSchema, ExperimentDetailSchema } from '@evalloom/contracts';
import type { ExperimentService } from '@evalloom/core';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ErrorResponseSchema,
  ExperimentListResponseSchema,
  ProjectExperimentParamsSchema,
  ProjectIdParamsSchema,
  ProviderCatalogResponseSchema,
} from '../schemas/http.js';

export function registerExperimentRoutes(
  app: FastifyInstance,
  experimentService: ExperimentService
): void {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/v1/providers',
    {
      schema: {
        tags: ['Providers'],
        summary:
          'List supported LLM providers and runtime configuration status (no secrets exposed)',
        response: {
          200: ProviderCatalogResponseSchema,
        },
      },
    },
    async () => {
      return { items: experimentService.listProviders() };
    }
  );

  typedApp.post(
    '/v1/projects/:projectId/experiments',
    {
      schema: {
        tags: ['Experiments'],
        summary: 'Run a multi-variant cloud/local LLM experiment against a dataset',
        params: ProjectIdParamsSchema,
        body: CreateExperimentInputSchema,
        response: {
          201: ExperimentDetailSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const detail = await experimentService.runExperiment(request.params.projectId, request.body);
      return reply.status(201).send(detail);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/experiments',
    {
      schema: {
        tags: ['Experiments'],
        summary: 'List experiments for a project',
        params: ProjectIdParamsSchema,
        response: {
          200: ExperimentListResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const items = await experimentService.listExperiments(request.params.projectId);
      return { items };
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/experiments/:experimentId',
    {
      schema: {
        tags: ['Experiments'],
        summary: 'Get side-by-side variant comparison details for an experiment',
        params: ProjectExperimentParamsSchema,
        response: {
          200: ExperimentDetailSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      return experimentService.getExperimentDetail(
        request.params.projectId,
        request.params.experimentId
      );
    }
  );
}
