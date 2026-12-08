import {
  AsyncJobStateSchema,
  CreateEvaluationRunInputSchema,
  CreateExperimentInputSchema,
} from '@evalloom/contracts';
import { NotFoundError, type ProjectService } from '@evalloom/core';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AsyncJobQueue } from '../queue/job-queue.js';
import {
  ErrorResponseSchema,
  ProjectIdParamsSchema,
  ProjectJobParamsSchema,
} from '../schemas/http.js';

export function registerJobRoutes(
  app: FastifyInstance,
  deps: {
    projectService: ProjectService;
    jobQueue: AsyncJobQueue;
  }
): void {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const { projectService, jobQueue } = deps;

  typedApp.post(
    '/v1/projects/:projectId/experiments/async',
    {
      schema: {
        tags: ['Async Jobs'],
        summary: 'Enqueue an experiment for asynchronous execution on @evalloom/worker (BullMQ)',
        params: ProjectIdParamsSchema,
        body: CreateExperimentInputSchema,
        response: {
          202: AsyncJobStateSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await projectService.getProjectOrThrow(request.params.projectId);
      const state = await jobQueue.enqueue({
        type: 'run_experiment',
        projectId: request.params.projectId,
        input: request.body,
      });
      return reply.status(202).send(state);
    }
  );

  typedApp.post(
    '/v1/projects/:projectId/evaluations/runs/async',
    {
      schema: {
        tags: ['Async Jobs'],
        summary:
          'Enqueue an evaluation run for asynchronous execution on @evalloom/worker (BullMQ)',
        params: ProjectIdParamsSchema,
        body: CreateEvaluationRunInputSchema,
        response: {
          202: AsyncJobStateSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await projectService.getProjectOrThrow(request.params.projectId);
      const state = await jobQueue.enqueue({
        type: 'run_evaluation',
        projectId: request.params.projectId,
        input: request.body,
      });
      return reply.status(202).send(state);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/jobs/:jobId',
    {
      schema: {
        tags: ['Async Jobs'],
        summary: 'Check the status and result ID of an asynchronous job',
        params: ProjectJobParamsSchema,
        response: {
          200: AsyncJobStateSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      await projectService.getProjectOrThrow(request.params.projectId);
      const state = await jobQueue.getJobState(request.params.projectId, request.params.jobId);
      if (!state) {
        throw new NotFoundError(`Job "${request.params.jobId}" not found`);
      }
      return state;
    }
  );
}
