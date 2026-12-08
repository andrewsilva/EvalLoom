import { AgentSchema, RegisterAgentInputSchema } from '@evalloom/contracts';
import type { AgentService } from '@evalloom/core';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getAuthContextOrThrow } from '../plugins/auth.js';
import {
  AgentListResponseSchema,
  ErrorResponseSchema,
  ProjectIdParamsSchema,
} from '../schemas/http.js';

export function registerAgentRoutes(
  app: FastifyInstance,
  agentService: AgentService,
  requireApiKey: preHandlerHookHandler
): void {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.post(
    '/v1/projects/:projectId/agents',
    {
      schema: {
        tags: ['Agents'],
        summary: 'Register or update an agent inside a project',
        params: ProjectIdParamsSchema,
        body: RegisterAgentInputSchema,
        response: {
          201: AgentSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const agent = await agentService.registerAgent(request.params.projectId, request.body);
      return reply.status(201).send(agent);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/agents',
    {
      schema: {
        tags: ['Agents'],
        summary: 'List registered agents for a project',
        params: ProjectIdParamsSchema,
        response: {
          200: AgentListResponseSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const items = await agentService.listAgents(request.params.projectId);
      return { items };
    }
  );

  typedApp.post(
    '/v1/agents',
    {
      preHandler: [requireApiKey],
      schema: {
        tags: ['Agents'],
        summary: 'Register or update an agent using a project API key',
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        body: RegisterAgentInputSchema,
        response: {
          201: AgentSchema,
          400: ErrorResponseSchema,
          401: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { project } = getAuthContextOrThrow(request);
      const agent = await agentService.registerAgent(project.id, request.body);
      return reply.status(201).send(agent);
    }
  );

  typedApp.get(
    '/v1/agents',
    {
      preHandler: [requireApiKey],
      schema: {
        tags: ['Agents'],
        summary: 'List registered agents for the authenticated project',
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        response: {
          200: AgentListResponseSchema,
          401: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const { project } = getAuthContextOrThrow(request);
      const items = await agentService.listAgents(project.id);
      return { items };
    }
  );
}
