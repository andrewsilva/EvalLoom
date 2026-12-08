import {
  IngestBatchRequestSchema,
  IngestBatchResponseSchema,
  ListTracesQuerySchema,
  ListTracesResponseSchema,
  MetricsOverviewQuerySchema,
  MetricsOverviewSchema,
  ReplayTraceInputSchema,
  TraceReplayResultSchema,
} from '@evalloom/contracts';
import {
  buildSpanTree,
  type ProjectService,
  type ReplayService,
  type TelemetryService,
} from '@evalloom/core';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { getAuthContextOrThrow } from '../plugins/auth.js';
import {
  ErrorResponseSchema,
  ProjectIdParamsSchema,
  ProjectTraceParamsSchema,
  TraceDetailWithTreeSchema,
  TraceIdParamsSchema,
} from '../schemas/http.js';

export function registerTelemetryRoutes(
  app: FastifyInstance,
  deps: {
    projectService: ProjectService;
    telemetryService: TelemetryService;
    replayService?: ReplayService;
    requireApiKey: preHandlerHookHandler;
  }
): void {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const { projectService, telemetryService, replayService, requireApiKey } = deps;

  typedApp.post(
    '/v1/ingest/batch',
    {
      preHandler: [requireApiKey],
      schema: {
        tags: ['Ingestion'],
        summary: 'Ingest a batch of OpenTelemetry-aligned GenAI spans',
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        body: IngestBatchRequestSchema,
        response: {
          202: IngestBatchResponseSchema,
          400: ErrorResponseSchema,
          401: ErrorResponseSchema,
          413: ErrorResponseSchema,
          429: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { project } = getAuthContextOrThrow(request);
      const result = await telemetryService.ingestBatch(project, request.body);
      return reply.status(202).send(result);
    }
  );

  // API-key authenticated query routes (SDK / CLI / programmatic clients)
  typedApp.get(
    '/v1/traces',
    {
      preHandler: [requireApiKey],
      schema: {
        tags: ['Traces'],
        summary: 'List traces for the authenticated project',
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        querystring: ListTracesQuerySchema,
        response: {
          200: ListTracesResponseSchema,
          400: ErrorResponseSchema,
          401: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const { project } = getAuthContextOrThrow(request);
      return telemetryService.listTraces(project.id, request.query);
    }
  );

  typedApp.get(
    '/v1/traces/:traceId',
    {
      preHandler: [requireApiKey],
      schema: {
        tags: ['Traces'],
        summary: 'Get trace details and hierarchical span tree for the authenticated project',
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        params: TraceIdParamsSchema,
        response: {
          200: TraceDetailWithTreeSchema,
          400: ErrorResponseSchema,
          401: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const { project } = getAuthContextOrThrow(request);
      const detail = await telemetryService.getTraceDetail(project.id, request.params.traceId);
      return {
        ...detail,
        spanTree: buildSpanTree(detail.spans),
      };
    }
  );

  typedApp.get(
    '/v1/metrics/overview',
    {
      preHandler: [requireApiKey],
      schema: {
        tags: ['Metrics'],
        summary: 'Get operational metrics overview for the authenticated project',
        security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
        querystring: MetricsOverviewQuerySchema,
        response: {
          200: MetricsOverviewSchema,
          400: ErrorResponseSchema,
          401: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const { project } = getAuthContextOrThrow(request);
      return telemetryService.getMetricsOverview(project.id, request.query);
    }
  );

  // Project-scoped query routes (operational dashboard in MVP v0.1)
  typedApp.get(
    '/v1/projects/:projectId/traces',
    {
      schema: {
        tags: ['Traces'],
        summary: 'List traces for a project',
        params: ProjectIdParamsSchema,
        querystring: ListTracesQuerySchema,
        response: {
          200: ListTracesResponseSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      await projectService.getProjectOrThrow(request.params.projectId);
      return telemetryService.listTraces(request.params.projectId, request.query);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/traces/:traceId',
    {
      schema: {
        tags: ['Traces'],
        summary: 'Get trace details and hierarchical span tree for a project',
        params: ProjectTraceParamsSchema,
        response: {
          200: TraceDetailWithTreeSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      await projectService.getProjectOrThrow(request.params.projectId);
      const detail = await telemetryService.getTraceDetail(
        request.params.projectId,
        request.params.traceId
      );
      return {
        ...detail,
        spanTree: buildSpanTree(detail.spans),
      };
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/metrics/overview',
    {
      schema: {
        tags: ['Metrics'],
        summary: 'Get operational metrics overview for a project',
        params: ProjectIdParamsSchema,
        querystring: MetricsOverviewQuerySchema,
        response: {
          200: MetricsOverviewSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      await projectService.getProjectOrThrow(request.params.projectId);
      return telemetryService.getMetricsOverview(request.params.projectId, request.query);
    }
  );

  if (replayService) {
    typedApp.post(
      '/v1/projects/:projectId/traces/:traceId/replay',
      {
        schema: {
          tags: ['Replay'],
          summary:
            'Deterministically replay a trace on another provider/model with all tool side effects simulated from recorded fixtures',
          params: ProjectTraceParamsSchema,
          body: ReplayTraceInputSchema,
          response: {
            200: TraceReplayResultSchema,
            400: ErrorResponseSchema,
            404: ErrorResponseSchema,
          },
        },
      },
      async (request) => {
        return replayService.replayTrace(
          request.params.projectId,
          request.params.traceId,
          request.body
        );
      }
    );
  }
}
