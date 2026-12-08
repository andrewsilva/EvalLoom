import {
  CompareRunsQuerySchema,
  CreateDatasetInputSchema,
  CreateEvaluationRunInputSchema,
  DatasetSchema,
  EvaluationRunDetailSchema,
  EvaluationRunSummarySchema,
  ImportDatasetItemsInputSchema,
  PromoteTracesToDatasetInputSchema,
  RegressionComparisonSchema,
} from '@evalloom/contracts';
import type { EvaluationService } from '@evalloom/core';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  DatasetItemListResponseSchema,
  DatasetListResponseSchema,
  ErrorResponseSchema,
  EvaluationRunListResponseSchema,
  ListRunsQuerySchema,
  ProjectDatasetParamsSchema,
  ProjectIdParamsSchema,
  ProjectRunParamsSchema,
} from '../schemas/http.js';

export function registerEvaluationRoutes(
  app: FastifyInstance,
  evaluationService: EvaluationService
): void {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  // Datasets
  typedApp.post(
    '/v1/projects/:projectId/datasets',
    {
      schema: {
        tags: ['Datasets'],
        summary: 'Create a versioned evaluation dataset',
        params: ProjectIdParamsSchema,
        body: CreateDatasetInputSchema,
        response: {
          201: DatasetSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
          409: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const dataset = await evaluationService.createDataset(request.params.projectId, request.body);
      return reply.status(201).send(dataset);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/datasets',
    {
      schema: {
        tags: ['Datasets'],
        summary: 'List evaluation datasets for a project',
        params: ProjectIdParamsSchema,
        response: {
          200: DatasetListResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const items = await evaluationService.listDatasets(request.params.projectId);
      return { items };
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/datasets/:datasetId/items',
    {
      schema: {
        tags: ['Datasets'],
        summary: 'List test cases in a dataset',
        params: ProjectDatasetParamsSchema,
        response: {
          200: DatasetItemListResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const items = await evaluationService.listDatasetItems(
        request.params.projectId,
        request.params.datasetId
      );
      return { items };
    }
  );

  typedApp.post(
    '/v1/projects/:projectId/datasets/:datasetId/items/import',
    {
      schema: {
        tags: ['Datasets'],
        summary: 'Import dataset items from JSON array or JSONL string',
        params: ProjectDatasetParamsSchema,
        body: ImportDatasetItemsInputSchema,
        response: {
          201: DatasetItemListResponseSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const items = await evaluationService.importDatasetItems(
        request.params.projectId,
        request.params.datasetId,
        request.body
      );
      return reply.status(201).send({ items });
    }
  );

  typedApp.post(
    '/v1/projects/:projectId/datasets/:datasetId/from-traces',
    {
      schema: {
        tags: ['Datasets'],
        summary: 'Promote captured production traces into reusable dataset regression items',
        params: ProjectDatasetParamsSchema,
        body: PromoteTracesToDatasetInputSchema,
        response: {
          201: DatasetItemListResponseSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const items = await evaluationService.promoteTracesToDataset(
        request.params.projectId,
        request.params.datasetId,
        request.body
      );
      return reply.status(201).send({ items });
    }
  );

  // Evaluation Runs & Baselines
  typedApp.post(
    '/v1/projects/:projectId/evaluations/runs',
    {
      schema: {
        tags: ['Evaluations'],
        summary: 'Execute deterministic evaluators against dataset observations',
        params: ProjectIdParamsSchema,
        body: CreateEvaluationRunInputSchema,
        response: {
          201: EvaluationRunDetailSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const run = await evaluationService.runEvaluation(request.params.projectId, request.body);
      return reply.status(201).send(run);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/evaluations/runs',
    {
      schema: {
        tags: ['Evaluations'],
        summary: 'List evaluation runs for a project',
        params: ProjectIdParamsSchema,
        querystring: ListRunsQuerySchema,
        response: {
          200: EvaluationRunListResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      const items = await evaluationService.listRuns(
        request.params.projectId,
        request.query.datasetId
      );
      return { items };
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/evaluations/runs/:runId',
    {
      schema: {
        tags: ['Evaluations'],
        summary: 'Get evaluation run details and per-item evaluator results',
        params: ProjectRunParamsSchema,
        response: {
          200: EvaluationRunDetailSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      return evaluationService.getRunDetail(request.params.projectId, request.params.runId);
    }
  );

  typedApp.post(
    '/v1/projects/:projectId/evaluations/runs/:runId/baseline',
    {
      schema: {
        tags: ['Evaluations'],
        summary: 'Mark an evaluation run as the baseline for its dataset',
        params: ProjectRunParamsSchema,
        response: {
          200: EvaluationRunSummarySchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      return evaluationService.markBaseline(request.params.projectId, request.params.runId);
    }
  );

  typedApp.get(
    '/v1/projects/:projectId/evaluations/compare',
    {
      schema: {
        tags: ['Evaluations'],
        summary: 'Compare a candidate evaluation run against a baseline for regression detection',
        params: ProjectIdParamsSchema,
        querystring: CompareRunsQuerySchema,
        response: {
          200: RegressionComparisonSchema,
          400: ErrorResponseSchema,
          404: ErrorResponseSchema,
        },
      },
    },
    async (request) => {
      return evaluationService.compareRuns(request.params.projectId, request.query);
    }
  );
}
