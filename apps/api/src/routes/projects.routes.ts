import {
  CreateApiKeyInputSchema,
  CreatedApiKeySchema,
  CreateProjectInputSchema,
  ProjectSchema,
} from '@evalloom/contracts';
import type { ProjectService } from '@evalloom/core';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ApiKeyIdParamsSchema,
  ApiKeyListResponseSchema,
  ErrorResponseSchema,
  ProjectIdParamsSchema,
  ProjectListResponseSchema,
} from '../schemas/http.js';

export function registerProjectRoutes(app: FastifyInstance, projectService: ProjectService): void {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.post(
    '/v1/projects',
    {
      schema: {
        tags: ['Projects'],
        summary: 'Create a project',
        body: CreateProjectInputSchema,
        response: {
          201: ProjectSchema,
          400: ErrorResponseSchema,
          409: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const project = await projectService.createProject(request.body);
      return reply.status(201).send(project);
    }
  );

  typedApp.get(
    '/v1/projects',
    {
      schema: {
        tags: ['Projects'],
        summary: 'List all projects',
        response: {
          200: ProjectListResponseSchema,
        },
      },
    },
    async () => {
      const items = await projectService.listProjects();
      return { items };
    }
  );

  typedApp.get(
    '/v1/projects/:projectId',
    {
      schema: {
        tags: ['Projects'],
        summary: 'Get a project by ID',
        params: ProjectIdParamsSchema,
        response: {
          200: ProjectSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      return projectService.getProjectOrThrow(request.params.projectId);
    }
  );

  typedApp.post(
    '/v1/projects/:projectId/api-keys',
    {
      schema: {
        tags: ['API Keys'],
        summary: 'Create a project-scoped API key (rawKey returned once)',
        params: ProjectIdParamsSchema,
        body: CreateApiKeyInputSchema,
        response: {
          201: CreatedApiKeySchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const created = await projectService.createApiKey(request.params.projectId, request.body);
      return reply.status(201).send(created);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/api-keys',
    {
      schema: {
        tags: ['API Keys'],
        summary: 'List API keys for a project (without raw secrets)',
        params: ProjectIdParamsSchema,
        response: {
          200: ApiKeyListResponseSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const items = await projectService.listApiKeys(request.params.projectId);
      return { items };
    }
  );

  typedApp.delete(
    '/v1/projects/:projectId/api-keys/:keyId',
    {
      schema: {
        tags: ['API Keys'],
        summary: 'Revoke a project API key',
        params: ApiKeyIdParamsSchema,
        response: {
          204: z.undefined(),
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await projectService.revokeApiKey(request.params.projectId, request.params.keyId);
      return reply.status(204).send();
    }
  );
}
